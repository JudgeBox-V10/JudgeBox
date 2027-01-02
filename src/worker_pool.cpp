#include "worker_pool.hpp"
#include "compiler.hpp"
#include "executor.hpp"
#include "config.hpp"
#include "job.hpp"
#include "verdict.hpp"
#include "watchdog.hpp"
#include "workspace.hpp"
#include "io_handler.hpp"

#include <algorithm>
#include <cerrno>
#include <csignal>
#include <cstring>
#include <cstdlib>
#include <climits>
#include <dirent.h>
#include <fcntl.h>
#include <fstream>
#include <poll.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

namespace judgebox {
namespace {
void closeFd(int& fd) {
    if (fd >= 0) { int old=fd;fd=-1;::close(old); }
}
void closeWorkerFds(WorkerInfo& w) { closeFd(w.jobWriteFd);closeFd(w.resultReadFd); }
bool fail(std::string& error,const char* context,int code=errno) {
    error=std::string(context)+": "+std::strerror(code);return false;
}
struct Pipe {
    int fd[2]{-1,-1};
    ~Pipe(){closeFd(fd[0]);closeFd(fd[1]);}
    bool open(std::string& error) {
        if(::pipe2(fd,O_CLOEXEC|O_NONBLOCK)<0) return fail(error,"worker pipe");
        for(int& f:fd) if(f<3) {
            int replacement=::fcntl(f,F_DUPFD_CLOEXEC,3);
            if(replacement<0) return fail(error,"worker pipe descriptor");
            closeFd(f);f=replacement;
        }
        return true;
    }
    int take(int i){int v=fd[i];fd[i]=-1;return v;}
};
bool waitReady(int fd,short event) {
    pollfd p{fd,event,0};
    int n;
    do{n=::poll(&p,1,-1);}while(n<0&&errno==EINTR);
    return n>0 && !(p.revents&POLLNVAL);
}
bool closeInherited(int job,int result,int startup) {
    int keep[]{job,result,startup};std::sort(keep,keep+3);
#ifdef SYS_close_range
    unsigned lower=3;
    bool ok=true;
    for(int f:keep) {
        if(lower<static_cast<unsigned>(f) &&
           ::syscall(SYS_close_range,lower,static_cast<unsigned>(f)-1,0U)<0) ok=false;
        lower=static_cast<unsigned>(f)+1;
    }
    if(::syscall(SYS_close_range,lower,~0U,0U)<0) ok=false;
    if(ok)return true;
#endif
    DIR* dir=::opendir("/proc/self/fd");
    if(!dir)return false;
    const int own=::dirfd(dir);bool success=true;
    for(;;) {
        errno=0;auto* e=::readdir(dir);
        if(!e){if(errno) success=false;break;}
        char* end=nullptr;long fd=std::strtol(e->d_name,&end,10);
        if(*end=='\0'&&fd>=3&&fd<=INT_MAX&&fd!=own&&fd!=job&&fd!=result&&fd!=startup)
            if(::close(static_cast<int>(fd))<0&&errno!=EBADF&&errno!=EINTR)success=false;
    }
    return ::closedir(dir)==0&&success;
}
// Workers are subreapers. Each evaluates only one job, so any remaining
// direct/adopted child belongs to this evaluation. Observe non-consumingly and
// reap each specific PID through TECH-16; never reap another worker's child.
bool finishChildren(std::string& error) {
    auto start=WatchdogClock::now();
    for(;;) {
        siginfo_t info{};
        int rc;
        do {rc=::waitid(P_ALL,0,&info,WEXITED|WNOHANG|WNOWAIT);}while(rc<0&&errno==EINTR);
        if(rc<0) {
            if(errno==ECHILD)return true;
            return fail(error,"inspect evaluation children");
        }
        if(info.si_pid>0) {
            ManagedChild child(info.si_pid);
            auto status=reap_child(child,ReapMode::NonBlocking);
            if(status.status!=ReapStatus::Reaped) return fail(error,"reap evaluation descendant",status.error_number);
        } else {
            // Live adopted descendants: IDs remain reserved until we reap them.
            std::vector<pid_t> children;
            if (!list_direct_children(children,error)) return false;
            for (pid_t pid : children) {
                siginfo_t childInfo{};
                int observed;
                do { observed=::waitid(P_PID,pid,&childInfo,WEXITED|WNOHANG|WNOWAIT); }
                while(observed<0&&errno==EINTR);
                if(observed<0) {
                    if(errno==ECHILD) continue;
                    return fail(error,"inspect evaluation descendant");
                }
                if(pid>1 && ::kill(pid,SIGKILL)<0 && errno!=ESRCH)
                    return fail(error,"terminate evaluation descendant");
            }
            ::poll(nullptr,0,5);
        }
        if(hasTimedOut(start,2000)){error="Evaluation descendants did not terminate.";return false;}
    }
}
void internal(EvaluationResult& r,const std::string& message) {
    r.verdict=Verdict::IE;r.status=JobStatus::FAILED;r.message=message;
}
EvaluationResult evaluate(Job job,int id,const JudgeConfig& config,bool& reusable,
                          const std::function<bool(JobStatus)>& progress) {
    EvaluationResult r;r.jobId=job.id;r.workerId=id;
    const auto start=WatchdogClock::now();
    std::string error;
    bool workspace=false;
    const bool suppliedWorkspace=!job.workspacePath.empty();
    try {
        if(job.status!=JobStatus::QUEUED || !job.workspacePath.empty() || !validateJob(job,config,error)) {
            internal(r,error.empty()?"Invalid job or caller-supplied workspace.":error);
        } else if(!initializeWorkspace(job,config,error)) {
            internal(r,"Workspace setup: "+error);
        } else {
            workspace=true;
            auto jobConfig=config;
            if(job.compileTimeoutMs)jobConfig.compileTimeoutMs=*job.compileTimeoutMs;
            if (!progress(JobStatus::COMPILING)) throw std::runtime_error("Cannot report compilation status.");
            r.compilation=compile(job,jobConfig);
            if (r.compilation.status==CompilationStatus::SUCCESS && !progress(JobStatus::RUNNING))
                throw std::runtime_error("Cannot report execution status.");
            std::vector<TestCase> cases = job.testCases;
            if (cases.empty()) cases.push_back({job.input, job.expectedOutput});
            bool first = true;
            int aggregateRank = 0;
            auto rank = [](Verdict verdict) {
                switch (verdict) {
                    case Verdict::AC: return 0;
                    case Verdict::WA: return 1;
                    case Verdict::RE: return 2;
                    case Verdict::TLE: return 3;
                    case Verdict::CE: return 4;
                    case Verdict::IE: return 5;
                    case Verdict::PENDING: return 6;
                }
                return 6;
            };
            for (std::size_t index = 0; index < cases.size(); ++index) {
                TestCaseResult testResult;
                testResult.index = index;
                Job isolated = job;
                isolated.testCases.clear();
                isolated.input = cases[index].input;
                isolated.expectedOutput = cases[index].expectedOutput;
                if (r.compilation.status == CompilationStatus::SUCCESS) {
                    isolated.status = JobStatus::RUNNING;
                    testResult.execution = execute(isolated, r.compilation, config);
                }
                testResult.verdict = generateVerdict(isolated, r.compilation, testResult.execution);
                if (first) {
                    r.execution = testResult.execution;
                    r.verdict = testResult.verdict;
                    first = false;
                }
                if (rank(testResult.verdict) > aggregateRank) {
                    aggregateRank = rank(testResult.verdict);
                    r.verdict = testResult.verdict;
                }
                // Keep diagnostic previews for every case without multiplying
                // potentially large outputs in the bounded worker/socket frame.
                // Verdict comparison above always uses the full captured output.
                constexpr std::size_t previewBytes = 4096;
                if (testResult.execution.stdoutData.size() > previewBytes) {
                    testResult.execution.stdoutData.resize(previewBytes);
                    testResult.execution.stdoutTruncated = true;
                }
                if (testResult.execution.stderrData.size() > previewBytes) {
                    testResult.execution.stderrData.resize(previewBytes);
                    testResult.execution.stderrTruncated = true;
                }
                // Preserve internal error information for the first failing case.
                if (testResult.verdict == Verdict::IE && r.message.empty())
                    r.message = testResult.execution.errorMessage;
                testResult.execution.errorMessage.clear();
                r.testCaseResults.push_back(std::move(testResult));
            }
            r.status = r.verdict == Verdict::IE ? JobStatus::FAILED : JobStatus::COMPLETED;
            if (r.verdict == Verdict::IE && r.message.empty())
                r.message = !r.compilation.errorMessage.empty() ? r.compilation.errorMessage : "Evaluation failed.";
        }
    } catch(const std::exception& e) {internal(r,std::string("Evaluation exception: ")+e.what());}
    // Also handle partial workspace creation where rollback reported failure.
    workspace=workspace||(!suppliedWorkspace&&!job.workspacePath.empty());
    if(!finishChildren(error)) {
        internal(r,"Evaluation cleanup: "+error);reusable=false;
    } else if(workspace && !removeWorkspace(job,config,WorkspaceProcessState::AllProcessesTerminated,error)) {
        internal(r,"Workspace cleanup: "+error);reusable=false;
    }
    r.totalTimeMs=elapsedMilliseconds(start);
    return r;
}
bool sendProgress(int fd,int workerId,const std::string& id,JobStatus state,const JudgeConfig& config) {
    EvaluationResult status;status.jobId=id;status.workerId=workerId;status.status=state;
    IPCBuffer buffer;buffer.maxFrameBytes=config.maxIpcMessageBytes;
    IPCMessage message{MessageType::STATUS,{}};
    std::string error;
    if(!serializeResult(status,message.payload,error)||!encodeMessage(message,buffer,error))return false;
    for(;;) {
        auto sent=sendMessage(fd,buffer,error);
        if(sent==IPCStatus::SUCCESS)return true;
        if(sent!=IPCStatus::WOULD_BLOCK||!waitReady(fd,POLLOUT))return false;
    }
}
bool sendResult(int fd,EvaluationResult result,const JudgeConfig& config) {
    IPCBuffer buffer;buffer.maxFrameBytes=config.maxIpcMessageBytes;
    IPCMessage message{MessageType::RESULT,{}};
    std::string error;
    if(!serializeResult(result,message.payload,error)||!encodeMessage(message,buffer,error)) {
        // Never silently drop an oversized result or claim a successful verdict.
        EvaluationResult smaller;smaller.jobId=result.jobId;smaller.workerId=result.workerId;
        internal(smaller,"Evaluation result exceeds the configured IPC limit.");
        if(!serializeResult(smaller,message.payload,error)||!encodeMessage(message,buffer,error))return false;
    }
    for(;;) {
        auto status=sendMessage(fd,buffer,error);
        if(status==IPCStatus::SUCCESS)return true;
        if(status!=IPCStatus::WOULD_BLOCK||!waitReady(fd,POLLOUT))return false;
    }
}
[[noreturn]] void workerLoop(int id,int jobFd,int resultFd,int startupFd,const JudgeConfig& config) {
    struct sigaction action{};action.sa_handler=SIG_DFL;sigemptyset(&action.sa_mask);
    sigset_t mask;sigemptyset(&mask);
    bool ready=::setpgid(0,0)==0 &&
               ::sigaction(SIGINT,&action,nullptr)==0 &&
               ::sigaction(SIGTERM,&action,nullptr)==0 &&
               closeInherited(jobFd,resultFd,startupFd) &&
               ::sigaction(SIGCHLD,&action,nullptr)==0 &&
               ::sigprocmask(SIG_SETMASK,&mask,nullptr)==0 &&
               ::prctl(PR_SET_CHILD_SUBREAPER,1)==0;
    // Startup acknowledgement means the worker can safely receive jobs.
    char marker=ready?'R':'E';ssize_t n;
    do{n=::write(startupFd,&marker,1);}while(n<0&&errno==EINTR);
    closeFd(startupFd);
    if(!ready||n!=1)_exit(2);
    IPCBuffer input;input.maxFrameBytes=config.maxIpcMessageBytes;
    std::string error;
    for(;;) {
        IPCMessage frame;
        auto status=receiveMessage(jobFd,input,frame,error);
        if(status==IPCStatus::WOULD_BLOCK) {
            if(!waitReady(jobFd,POLLIN))_exit(3);
            continue;
        }
        if(status==IPCStatus::CLOSED)break;
        if(status!=IPCStatus::SUCCESS)_exit(3);
        if(frame.type==MessageType::SHUTDOWN && frame.payload.empty())break;
        Job job;
        if(frame.type!=MessageType::JOB||!deserializeJob(frame.payload,job,error)||job.id.empty())_exit(3);
        bool reusable=true;
        const auto jobId=job.id;
        auto result=evaluate(std::move(job),id,config,reusable,[&](JobStatus state){
            return sendProgress(resultFd,id,jobId,state,config);
        });
        if(!sendResult(resultFd,std::move(result),config))_exit(4);
        if(!reusable)_exit(5);
    }
    closeFd(jobFd);closeFd(resultFd);_exit(0);
}
}

bool WorkerPool::start(const JudgeConfig& config,std::string& error) {
    error.clear();
    if(!workers.empty()){error="Worker pool already initialized.";return false;}
    if(!validateConfig(config,error))return false;
    struct sigaction childAction{};
    if(::sigaction(SIGCHLD,nullptr,&childAction)<0)return fail(error,"inspect SIGCHLD");
    if(childAction.sa_handler==SIG_IGN||(childAction.sa_flags&SA_NOCLDWAIT)){
        error="Daemon must allow explicit worker reaping.";return false;
    }
    closing=false;
    workers.reserve(config.workerCount);children.reserve(config.workerCount);incoming.reserve(config.workerCount);
    auto startupFailure=[&](const std::string& message){
        std::string cleanup;shutdown(cleanup);
        error=message;if(!cleanup.empty())error+="; "+cleanup;return false;
    };
    for(int i=0;i<config.workerCount;++i) {
        Pipe jobs,results,ready;
        if(!jobs.open(error)||!results.open(error)||!ready.open(error))return startupFailure(error);
        auto record=std::make_unique<ManagedChild>(-1); // allocate before fork
        IPCBuffer buffer;buffer.maxFrameBytes=config.maxIpcMessageBytes;
        auto pid=::fork();
        if(pid<0){fail(error,"fork worker");return startupFailure(error);}
        if(pid==0)workerLoop(i+1,jobs.fd[0],results.fd[1],ready.fd[1],config);
        closeFd(jobs.fd[0]);closeFd(results.fd[1]);closeFd(ready.fd[1]);
        WorkerInfo w;w.id=i+1;w.pid=pid;w.status=WorkerStatus::IDLE;
        w.jobWriteFd=jobs.take(1);w.resultReadFd=results.take(0);
        record->pid=pid;workers.push_back(w);children.push_back(std::move(record));incoming.push_back(std::move(buffer));
        pollfd p{ready.fd[0],POLLIN,0};auto start=WatchdogClock::now();int n;
        do{n=::poll(&p,1,100);}while((n==0||(n<0&&errno==EINTR))&&!hasTimedOut(start,2000));
        char marker=0;
        if(n<=0||::read(ready.fd[0],&marker,1)!=1||marker!='R')
            return startupFailure("Worker initialization acknowledgement failed.");
    }
    return true;
}
WorkerInfo* WorkerPool::findIdleWorker() {
    if(closing)return nullptr;
    for(auto& w:workers)if(w.pid>0&&w.status==WorkerStatus::IDLE&&!w.currentJobId)return &w;
    return nullptr;
}
WorkerInfo* WorkerPool::findWorker(int id) {
    for(auto& w:workers)if(w.id==id)return &w;
    return nullptr;
}
const std::vector<WorkerInfo>& WorkerPool::getWorkers()const{return workers;}

IPCStatus WorkerPool::receiveResult(int id,EvaluationResult& result,std::string& error,
                                      const ProgressHandler& onProgress) {
    error.clear();auto* w=findWorker(id);
    if(!w){error="Unknown worker.";return IPCStatus::ERROR;}
    if(w->resultReadFd<0)return IPCStatus::CLOSED;
    auto index=static_cast<std::size_t>(w-workers.data());
    for (;;) {
        IPCMessage frame;
        auto status=receiveMessage(w->resultReadFd,incoming[index],frame,error);
        if(status==IPCStatus::CLOSED||status==IPCStatus::ERROR)closeFd(w->resultReadFd);
        if(status!=IPCStatus::SUCCESS)return status;
        if(!deserializeResult(frame.payload,result,error)||result.workerId!=w->id||result.jobId.empty()) {
            error="Invalid worker result frame.";closeFd(w->resultReadFd);return IPCStatus::ERROR;
        }
        if(frame.type==MessageType::STATUS && result.verdict==Verdict::PENDING &&
           (result.status==JobStatus::COMPILING||result.status==JobStatus::RUNNING) &&
           w->currentJobId==result.jobId) {
            if(onProgress && !onProgress(result.jobId,result.status,error)) {
                closeFd(w->resultReadFd);return IPCStatus::ERROR;
            }
            continue; // Status frames precede the final result on the same pipe.
        }
        if(frame.type!=MessageType::RESULT||
           (result.status!=JobStatus::COMPLETED&&result.status!=JobStatus::FAILED)||result.verdict==Verdict::PENDING) {
            error="Invalid worker result frame.";closeFd(w->resultReadFd);return IPCStatus::ERROR;
        }
        return IPCStatus::SUCCESS;
    }
}
bool WorkerPool::checkWorkers(std::string& error) {
    error.clear();bool healthy=true;
    for(std::size_t i=0;i<workers.size();++i) {
        auto& w=workers[i];if(w.pid<=0)continue;
        auto result=reap_child(*children[i],ReapMode::NonBlocking);
        if(result.status==ReapStatus::StillRunning)continue;
        if(result.status==ReapStatus::Reaped||result.status==ReapStatus::AlreadyReaped||result.status==ReapStatus::NoChild) {
            w.pid=-1;w.status=WorkerStatus::STOPPED;closeFd(w.jobWriteFd);
            // Retain the result read end: a final result can remain buffered.
            // The daemon resolves the preserved currentJobId.
            error+="Worker "+std::to_string(w.id)+" stopped; ";
        } else error+="Worker reaping failed: "+std::string(std::strerror(result.error_number))+"; ";
        healthy=false;
    }
    return healthy;
}
void WorkerPool::beginShutdown() {
    closing=true;
    for(auto& w:workers)closeFd(w.jobWriteFd);
}
void WorkerPool::retireWorker(int id) {
    if(auto* w=findWorker(id)) { closeWorkerFds(*w); w->status=WorkerStatus::STOPPED; }
}
bool WorkerPool::shutdown(std::string& error){return shutdown(error,30000);}
bool WorkerPool::shutdown(std::string& error,std::uint64_t timeoutMs) {
    error.clear();closing=true;bool channelError=false;
    for(auto& w:workers)closeFd(w.jobWriteFd);
    auto start=WatchdogClock::now();
    for(;;) {
        std::vector<pollfd> fds;
        bool active=false;
        for(auto& w:workers) {
            if(w.pid>0)active=true;
            if(w.resultReadFd>=0)fds.push_back({w.resultReadFd,POLLIN,0});
        }
        if(!active&&fds.empty()) {
            for(auto& w:workers)closeWorkerFds(w);
            workers.clear();children.clear();incoming.clear();
            return !channelError;
        }
        if(hasTimedOut(start,timeoutMs)) {
            error+="Shutdown deadline reached; live workers retained for safe retry.";
            return false;
        }
        auto elapsed=elapsedMilliseconds(start);
        auto remaining=timeoutMs>elapsed?timeoutMs-elapsed:0;
        int n=::poll(fds.data(),fds.size(),static_cast<int>(std::min<std::uint64_t>(remaining,10)));
        if(n<0&&errno!=EINTR)return fail(error,"poll during worker shutdown");
        for(auto& w:workers)if(w.resultReadFd>=0) {
            EvaluationResult r;std::string detail;
            auto status=receiveResult(w.id,r,detail);
            if(status==IPCStatus::SUCCESS)shutdownResults.push_back(std::move(r));
            else if(status==IPCStatus::ERROR){channelError=true;error+=detail+"; ";}
        }
        std::string ignored;checkWorkers(ignored);
    }
}
std::vector<EvaluationResult> WorkerPool::takeShutdownResults() {
    auto results=std::move(shutdownResults);shutdownResults.clear();return results;
}
WorkerPool::~WorkerPool() {
    std::string error;
    if(!shutdown(error)) {
        // Do not SIGKILL a worker while its separate evaluation group is live.
        // Closing result channels allows bounded evaluations to finish/exit.
        for(auto& w:workers)closeWorkerFds(w);
    }
}
}
