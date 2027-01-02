#include "worker_pool.hpp"
#include "dispatcher.hpp"
#include "job.hpp"
#include "watchdog.hpp"
#include <cerrno>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <set>
#include <map>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

using namespace judgebox;
namespace fs=std::filesystem;
static void require(bool condition,const std::string& message) {
    if(!condition){std::cerr<<"FAIL: "<<message<<'\n';std::exit(1);}
}
struct Fixture {
    fs::path path;
    Fixture(){auto p=(fs::temp_directory_path()/"judgebox-worker-XXXXXX").string();require(::mkdtemp(p.data()),"temp directory");path=p;}
    ~Fixture(){std::error_code ec;fs::remove_all(path,ec);}
    fs::path file(const std::string& name,const std::string& data){
        auto p=path/name;std::ofstream out(p);out<<data;require(static_cast<bool>(out),"fixture write");return p;
    }
};
struct Harness {
    JudgeConfig config;
    WorkerPool pool;
    Dispatcher dispatcher;
    JobQueue queue;
    std::map<std::string,EvaluationResult> results;
    std::string error;
    std::map<std::string,std::vector<JobStatus>> progress;
    explicit Harness(JudgeConfig cfg):config(std::move(cfg)),queue(config) {}
    void start(){require(pool.start(config,error),"start pool: "+error);}
    Job job(const fs::path& p,std::string expected,std::string input={}){
        Job j;j.sourcePath=p.string();j.expectedOutput=std::move(expected);j.input=std::move(input);j.limits=config.defaultLimits;
        auto value=createJob(j,config,error);require(value.has_value(),"create job: "+error);return *value;
    }
    void add(const Job& j){require(queue.enqueue(j,error),"enqueue: "+error);}
    void dispatch(){
        for(;;){
            auto status=dispatchNextJob(dispatcher,queue,pool,error,config.maxIpcMessageBytes);
            if(status.status==DispatchStatus::DISPATCHED)continue;
            require(status.status==DispatchStatus::QUEUE_EMPTY||status.status==DispatchStatus::NO_IDLE_WORKER||
                    status.status==DispatchStatus::WOULD_BLOCK,"dispatch: "+error);return;
        }
    }
    void collect(){
        for(const auto& w:pool.getWorkers()){
            EvaluationResult r;auto status=pool.receiveResult(w.id,r,error,[&](const std::string& id,JobStatus stage,std::string&){
                progress[id].push_back(stage);return true;
            });
            if(status==IPCStatus::WOULD_BLOCK)continue;
            require(status==IPCStatus::SUCCESS,"receive worker result: "+error);
            auto* record=pool.findWorker(w.id);
            require(dispatcher.completeJob(queue,*record,r,error),"complete worker: "+error);
            require(results.emplace(r.jobId,r).second,"duplicate result");
        }
        require(pool.checkWorkers(error),"unexpected worker exit: "+error);
    }
    void until(std::size_t count,std::uint64_t timeout=30000){
        auto start=WatchdogClock::now();
        while(results.size()<count){
            dispatch();collect();
            require(!hasTimedOut(start,timeout),"result deadline");
            ::usleep(2000);
        }
    }
};

int main(){
    Fixture fixture;
    const auto slow=fixture.file("slow.cpp","#include <unistd.h>\nint main(){usleep(250000);write(1,\"ok\\n\",3);}");
    const auto quick=fixture.file("quick.cpp","int main(){return 0;}");
    const auto invalid=fixture.file("bad.cpp","int main( {");
    const auto runtime=fixture.file("runtime.cpp","#include <signal.h>\nint main(){raise(SIGSEGV);}");
    const auto looping=fixture.file("loop.cpp","int main(){volatile unsigned x=0;while(true)++x;}");
    const auto big=fixture.file("big.cpp","#include <unistd.h>\nint main(){char a[1000];for(char& c:a)c='x';for(int i=0;i<200;++i)if(write(1,a,sizeof(a))!=sizeof(a))return 1;}");
    struct rlimit core{0,0};require(::setrlimit(RLIMIT_CORE,&core)==0,"disable core dumps");
    JudgeConfig config;config.workspaceRoot=(fixture.path/"workspaces").string();
    config.maxQueueSize=120;

    WorkerPool invalidPool;std::string error;
    auto bad=config;bad.workerCount=0;require(!invalidPool.start(bad,error),"zero workers");
    bad.workerCount=9;require(!invalidPool.start(bad,error),"too many workers");
    bad.workerCount=1;require(invalidPool.start(bad,error),"single worker");
    require(invalidPool.shutdown(error)&&invalidPool.shutdown(error),"single worker/repeated shutdown");
    std::cout<<"PASS: worker count validation, single worker, idle and repeated shutdown\n";

    Harness h(config);h.start();
    std::set<pid_t> pids;std::set<int> ids;
    for(const auto& w:h.pool.getWorkers()){
        require(w.pid>0&&w.status==WorkerStatus::IDLE&&::kill(w.pid,0)==0,"live idle worker");
        pids.insert(w.pid);ids.insert(w.id);
    }
    require(pids.size()==3&&ids.size()==3,"distinct persistent workers");
    require(!h.pool.start(config,error),"double start rejected");

    std::vector<Job> first;
    for(int i=0;i<5;++i){first.push_back(h.job(slow,"ok\n"));h.add(first.back());}
    h.dispatch();
    require(h.queue.size()==2&&!h.pool.findIdleWorker(),"three active, two queued");
    for(const auto& w:h.pool.getWorkers())require(w.status==WorkerStatus::BUSY&&w.currentJobId,"busy assignment");
    h.until(5);
    std::set<int> used;
    for(const auto& j:first){
        const auto& r=h.results.at(j.id);require(r.verdict==Verdict::AC&&r.execution.stdoutData=="ok\n","real accepted result");used.insert(*r.workerId);
    }
    require(used.size()==3,"all workers performed actual evaluation");
    std::cout<<"PASS: persistent three-worker pool, five FIFO jobs, real concurrent evaluation\n";

    auto ce=h.job(invalid,"");auto re=h.job(runtime,"");auto tle=h.job(looping,"");
    tle.limits.wallTimeMs=150;
    auto wa=h.job(quick,"wrong");auto good=h.job(quick,"");
    for(const auto& j:{ce,re,tle,wa,good})h.add(j);
    h.until(10);
    require(h.results.at(ce.id).verdict==Verdict::CE&&h.results.at(ce.id).execution.status==ExecutionStatus::NOT_STARTED,"CE skips execution");
    require(h.results.at(re.id).verdict==Verdict::RE&&h.results.at(re.id).execution.terminationSignal==SIGSEGV,"RE signal retained");
    require(h.results.at(tle.id).verdict==Verdict::TLE&&h.results.at(tle.id).execution.wallTimeExceeded,"TLE recorded");
    require(h.results.at(wa.id).verdict==Verdict::WA&&h.results.at(good.id).verdict==Verdict::AC,"WA and worker reuse");
    for(const auto& w:h.pool.getWorkers())require(pids.count(w.pid)==1,"worker PID unchanged");
    std::cout<<"PASS: CE, RE, TLE, WA, AC and persistent worker reuse\n";

    // A multi-test job compiles once, then runs every case in a fresh child.
    const auto compileCount=fixture.path/"compiler-count.txt";
    const auto compilerWrapper=fixture.file("counting-g++.sh",
        "#!/bin/sh\necho compile >> '" + compileCount.string() + "'\nexec /usr/bin/g++ \"$@\"\n");
    fs::permissions(compilerWrapper,fs::perms::owner_read|fs::perms::owner_write|fs::perms::owner_exec);
    const auto multiSource=fixture.file("multi.cpp",
        "#include <iostream>\n#include <csignal>\nint main(){int n;if(!(std::cin>>n))return 1;if(n==3){for(;;){}}if(n==4){raise(SIGSEGV);}std::cout<<n*2;}\n");
    JudgeConfig multiConfig=config;multiConfig.workerCount=1;
    multiConfig.compilerPath=compilerWrapper.string();
    // Allow normal process startup under loaded CI runners, while the infinite
    // loop still exceeds the wall-clock limit well before the default CPU limit.
    multiConfig.defaultLimits.wallTimeMs=1000;
    Harness multi(multiConfig);multi.start();
    Job multiJob;multiJob.sourcePath=multiSource.string();multiJob.limits=multiConfig.defaultLimits;
    multiJob.testCases={{"1","2"},{"2","5"},{"3","6"},{"4","8"}};
    auto createdMulti=createJob(multiJob,multiConfig,error);
    require(createdMulti.has_value(),"create multi-test job: "+error);
    require(multi.pool.getWorkers().size()==1,"single multi-test worker");
    const int multiWorkerId=multi.pool.getWorkers()[0].id;
    const pid_t multiWorkerPid=multi.pool.getWorkers()[0].pid;
    multi.add(*createdMulti);multi.until(1,30000);
    const auto& multiResult=multi.results.at(createdMulti->id);
    require(multiResult.jobId==createdMulti->id&&multiResult.workerId==multiWorkerId,"multi-test result association");
    require(multiResult.testCaseResults.size()==4,"one result per test case");
    require(multiResult.testCaseResults[0].verdict==Verdict::AC,"first case accepted");
    require(multiResult.testCaseResults[1].verdict==Verdict::WA,"second case wrong answer");
    require(multiResult.testCaseResults[0].execution.stdoutData=="2" &&
            multiResult.testCaseResults[1].execution.stdoutData=="4","each case retains its own measured output");
    require(multiResult.testCaseResults[1].execution.cpuTimeMs.has_value() &&
            multiResult.testCaseResults[1].execution.peakMemoryBytes.value_or(0)>0,"real per-case resource usage");
    require(multi.progress.at(createdMulti->id)==std::vector<JobStatus>{JobStatus::COMPILING,JobStatus::RUNNING},"real ordered worker progress");
    require(multiResult.testCaseResults[2].verdict==Verdict::TLE&&multiResult.testCaseResults[2].execution.wallTimeExceeded,"third case wall-clock timeout");
    require(multiResult.testCaseResults[3].verdict==Verdict::RE,"fourth case runtime error");
    require(multiResult.testCaseResults[3].execution.terminationSignal==SIGSEGV,"fourth case records SIGSEGV");
    require(multiResult.verdict==Verdict::TLE,"aggregate verdict uses most severe test outcome");
    require(multi.pool.getWorkers()[0].pid==multiWorkerPid&&multi.pool.getWorkers()[0].status==WorkerStatus::IDLE,
            "worker remains alive and idle after multi-test SIGSEGV");
    require(fs::is_empty(multiConfig.workspaceRoot),"multi-test workspace cleanup before worker reuse");
    std::ifstream countInput(compileCount);std::string countLine;int compileCountValue=0;
    while(std::getline(countInput,countLine))++compileCountValue;
    require(compileCountValue==1,"multi-test submission compiled exactly once");

    auto followup=multi.job(quick,"");
    multi.add(followup);multi.until(2);
    const auto& followupResult=multi.results.at(followup.id);
    require(followupResult.jobId==followup.id&&followupResult.workerId==multiWorkerId&&followupResult.verdict==Verdict::AC,
            "same worker returns the correctly associated follow-up AC result");
    require(multi.pool.getWorkers().size()==1&&multi.pool.getWorkers()[0].pid==multiWorkerPid&&
            multi.pool.getWorkers()[0].status==WorkerStatus::IDLE,"same worker reused after follow-up job");
    std::ifstream followupCountInput(compileCount);compileCountValue=0;
    while(std::getline(followupCountInput,countLine))++compileCountValue;
    require(compileCountValue==2,"follow-up submission compiled independently");
    require(fs::is_empty(multiConfig.workspaceRoot),"workspace cleanup after worker reuse");

    require(multi.pool.shutdown(error),"multi-test worker shutdown: "+error);
    require(multi.pool.getWorkers().empty(),"multi-test worker pool clean shutdown");
    int multiWorkerStatus=0;
    require(::waitpid(multiWorkerPid,&multiWorkerStatus,WNOHANG)==-1&&errno==ECHILD,"reused worker is reaped without a zombie");
    require(fs::is_empty(multiConfig.workspaceRoot),"multi-test workspace cleanup after shutdown");
    std::cout<<"PASS: compile once, isolated AC/WA/TLE/SIGSEGV cases, same-worker reuse and cleanup\n";

    auto huge=h.job(big,std::string(200000,'x'),std::string(150000,'i'));
    h.add(huge);h.until(11);
    require(h.results.at(huge.id).verdict==Verdict::AC&&h.results.at(huge.id).execution.stdoutData.size()==200000,"large framed job/result");
    require(h.results.at(huge.id).testCaseResults[0].execution.stdoutData.size()==4096 &&
            h.results.at(huge.id).testCaseResults[0].execution.stdoutTruncated,"output preview bounded without changing accepted verdict");
    // Preserve binary and optional values exactly.
    Job round=huge;round.input=std::string("a\0b",3);round.expectedOutput="";round.compileTimeoutMs=1234;round.testCases={{"in","out"}};
    std::string payload;Job decoded;
    require(serializeJob(round,payload,error)&&deserializeJob(payload,decoded,error)&&decoded.input==round.input&&decoded.expectedOutput==round.expectedOutput&&decoded.compileTimeoutMs==round.compileTimeoutMs&&decoded.testCases.size()==1&&decoded.testCases[0].input=="in","binary roundtrip and compilation timeout");
    payload.pop_back();require(!deserializeJob(payload,decoded,error),"truncated payload rejected");
    EvaluationResult decodedResult;auto original=h.results.at(huge.id);
    require(serializeResult(original,payload,error)&&deserializeResult(payload,decodedResult,error)&&
            decodedResult.execution.stdoutData==original.execution.stdoutData&&decodedResult.workerId==original.workerId&&decodedResult.testCaseResults.size()==original.testCaseResults.size(),"result round trip");
    IPCBuffer cap;cap.maxFrameBytes=10;require(!encodeMessage({MessageType::JOB,"too big"},cap,error),"oversized frame rejected");
    std::cout<<"PASS: bounded partial IPC, binary input, result round-trip, malformed/oversized frame rejection\n";

    for(int i=0;i<100;++i)h.add(h.job(quick,""));
    h.until(111,90000);
    for(const auto& w:h.pool.getWorkers())require(pids.count(w.pid)==1,"100 jobs same pool");
    require(fs::is_empty(config.workspaceRoot),"workspace cleanup after 100 jobs");
    std::cout<<"PASS: 100 additional real submissions, stable worker PIDs and empty workspace root\n";

    // Close the job channels while an active worker returns a large result;
    // shutdown must drain results instead of blocking the writer or killing it.
    auto active=h.job(big,std::string(200000,'x'));
    h.add(active);
    while(!h.queue.empty()){h.dispatch();::usleep(1000);}
    require(!h.pool.shutdown(error,0)&&!h.pool.getWorkers().empty(), "deadline retains active workers");
    require(dispatchNextJob(h.dispatcher,h.queue,h.pool,error).status==DispatchStatus::SHUTDOWN, "no dispatch during shutdown");
    require(h.pool.shutdown(error),"active shutdown: "+error);
    auto shutdown=h.pool.takeShutdownResults();
    require(shutdown.size()==1&&shutdown[0].jobId==active.id&&shutdown[0].verdict==Verdict::AC,"active shutdown result retained");
    require(h.pool.getWorkers().empty()&&fs::is_empty(config.workspaceRoot),"shutdown released workers/workspace");
    int raw;require(::waitpid(-1,&raw,WNOHANG)==-1&&errno==ECHILD,"all workers reaped");
    std::cout<<"PASS: active-job shutdown drains results, cleans workspaces, no worker zombies\n";

    Harness dead(config);dead.start();
    auto* victim=dead.pool.findIdleWorker();
    const auto victimId=victim->id;require(::kill(victim->pid,SIGKILL)==0,"controlled idle worker death");
    auto start=WatchdogClock::now();
    while(victim->pid>0){dead.pool.checkWorkers(error);require(!hasTimedOut(start,2000),"worker death detected");::usleep(1000);}
    require(victim->status==WorkerStatus::STOPPED&&dead.pool.findIdleWorker()->id!=victimId,"stopped worker excluded");
    require(dead.pool.shutdown(error),"shutdown after worker death");
    std::cout<<"PASS: unexpected idle-worker exit, stopped worker excluded and reaped\n";

    // Constrain descriptors in a disposable child: first worker starts, next
    // pipe allocation fails and all previously created workers must be reaped.
    pid_t test=::fork();require(test>=0,"partial startup fixture");
    if(test==0){
        struct rlimit low{10,10};if(::setrlimit(RLIMIT_NOFILE,&low)<0)_exit(2);
        WorkerPool partial;std::string e;
        if(partial.start(config,e)||!partial.getWorkers().empty())_exit(3);
        int st;if(::waitpid(-1,&st,WNOHANG)!=-1||errno!=ECHILD)_exit(4);
        _exit(0);
    }
    ManagedChild child(test);const auto r=reap_child(child,ReapMode::Blocking);
    require(r.raw_wait_status&&WIFEXITED(*r.raw_wait_status)&&WEXITSTATUS(*r.raw_wait_status)==0,"partial startup rollback");
    std::cout<<"PASS: real partial pipe initialization failure safely rolls back\nAll worker pool tests passed.\n";
}
