#include "socket_handler.hpp"
#include "job.hpp"
#include "limits.hpp"
#include "worker_ipc.hpp"
#include <algorithm>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <iostream>
#include <stdexcept>
#include <sys/stat.h>
#include <unistd.h>

namespace judgebox {
using namespace socket_protocol;
namespace {
std::string failure(const Request& r,const char* code,const char* message){
    return errorResponse({code,message,r.requestId,r.submissionId});
}
bool applyLimits(const Request& r,const JudgeConfig& config,Job& job){
    for(const auto& f:r.limits){
        const auto n=f.second;const auto& key=f.first;
        if(!n)return false;
        if(key=="compilation_timeout_ms"){
            if(n>config.compileTimeoutMs)return false;
            job.compileTimeoutMs=n;
        }else if(key=="cpu_time_seconds"){
            if(n>config.defaultLimits.cpuSoftSeconds)return false;
            job.limits.cpuSoftSeconds=n;
            // Hard limit stays at or below the trusted ceiling.
            job.limits.cpuHardSeconds=std::min(config.defaultLimits.cpuHardSeconds,n+1);
        }else if(key=="wall_time_ms"){
            if(n>config.defaultLimits.wallTimeMs||n<config.watchdogIntervalMs)return false;
            job.limits.wallTimeMs=n;
        }else if(key=="memory_mib"){
            if(n>config.defaultLimits.memoryBytes/(1024*1024))return false;
            job.limits.memoryBytes=n*1024*1024;
        }else if(key=="file_size_bytes"){
            if(n>config.defaultLimits.fileSizeBytes)return false;
            job.limits.fileSizeBytes=n;
        }else if(key=="max_file_descriptors"){
            if(n>config.defaultLimits.maxOpenFiles)return false;
            job.limits.maxOpenFiles=n;
        }else return false;
    }
    std::string error;return validateLimits(job.limits,error);
}
}
SocketHandler::SocketHandler(JudgeDaemon& d,const JudgeConfig& c,SocketJobPolicy p)
    :daemon(d),config(c),policy(p){
    if(!p.maxSessionSubmissions||p.maxSessionSubmissions>100000||
       !p.maxRetainedResults||p.maxRetainedResults>256||!p.maxActiveJobs||p.maxActiveJobs>1024)
        throw std::invalid_argument("Invalid socket job retention policy.");
}
SocketHandler::~SocketHandler(){std::string ignored;stop(ignored);}
bool SocketHandler::start(std::string& error){
    error.clear();
    if(stageFd>=0){error="Source staging already initialized.";return false;}
    std::string path="/tmp/judgebox-incoming-XXXXXX";
    if(!::mkdtemp(path.data())){error="Cannot create private source staging directory.";return false;}
    stage=path;stageFd=::open(stage.c_str(),O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);
    if(stageFd<0){::rmdir(stage.c_str());stage.clear();error="Cannot open source staging directory.";return false;}
    return true;
}
bool SocketHandler::removeSource(const std::string& name){
    if(stageFd<0)return false;
    if(::unlinkat(stageFd,name.c_str(),0)<0&&errno!=ENOENT)return false;
    files.erase(name);return true;
}
std::string SocketHandler::handle(const Request& r){
    if(r.type==RequestType::Health)return healthResponse(r,!daemon.shutdownRequested());
    if(!r.submissionId)return failure(r,"INVALID_REQUEST","submission_id is required.");
    const auto& id=*r.submissionId;
    auto found=submissions.find(id);
    if(r.type==RequestType::Status||r.type==RequestType::Result){
        if(found==submissions.end()||found->second.expired)
            return failure(r,"SUBMISSION_NOT_FOUND","Submission is unknown or its result expired.");
        if(r.type==RequestType::Status){
            auto status=daemon.getJobStatus(found->second.jobId);
            if(!status)return failure(r,"INTERNAL_ERROR","Submission state unavailable.");
            return statusResponse(r,*status);
        }
        auto result=daemon.getResult(found->second.jobId);
        if(!result)return failure(r,"RESULT_NOT_READY","Evaluation is not finished.");
        result->jobId=id; // verified mapping, never expose internal workspace path
        return resultResponse(r,*result);
    }
    if(r.type!=RequestType::Submit)return failure(r,"UNSUPPORTED_REQUEST","Unsupported request.");
    if(daemon.shutdownRequested())return failure(r,"SERVICE_SHUTTING_DOWN","Daemon is shutting down.");
    if(found!=submissions.end())return failure(r,"DUPLICATE_SUBMISSION","Submission ID already accepted.");
    if(active.size()>=policy.maxActiveJobs||submissions.size()>=policy.maxSessionSubmissions||
       daemon.getQueueSnapshot().waiting>=daemon.getQueueSnapshot().capacity)
        return failure(r,"QUEUE_FULL","Submission capacity reached.");
    if(stageFd<0)return failure(r,"INTERNAL_ERROR","Source staging unavailable.");
    if(r.language!="cpp"||r.sourceCode.empty()||r.sourceCode.size()>config.maxSourceBytes)
        return failure(r,"INVALID_REQUEST","Invalid language or source size.");
    if (!r.testCases.empty()) {
        if (r.testCases.size() > config.maxTestCases)
            return failure(r,"INVALID_REQUEST","Test case count exceeds daemon policy.");
        for (const auto& test : r.testCases) {
            if (!test.expectedOutput || test.input.size()>config.maxInputBytes ||
                test.expectedOutput->size()>config.maxExpectedOutputBytes)
                return failure(r,"INVALID_REQUEST","A test case is missing expected output or exceeds the configured size limit.");
        }
    } else if (r.testInput.size()>config.maxInputBytes ||
               r.expectedOutput.size()>config.maxExpectedOutputBytes) {
        return failure(r,"INVALID_REQUEST","Single test case exceeds the configured size limit.");
    }
    Job job=makeDefaultJob(config);
    job.language=r.language;job.input=r.testInput;job.expectedOutput=r.expectedOutput;
    job.testCases=r.testCases;
    if(!applyLimits(r,config,job))return failure(r,"INVALID_LIMITS","Resource limits exceed daemon policy or are invalid.");

    // The external ID is never used as a filesystem component.
    const std::string name=generateJobId()+".cpp";
    job.sourcePath=stage+"/"+name;
    int fd=::openat(stageFd,name.c_str(),O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600);
    if(fd<0)return failure(r,"INTERNAL_ERROR","Source staging failed.");
    files.insert(name);
    std::size_t offset=0;
    while(offset<r.sourceCode.size()){
        ssize_t n=::write(fd,r.sourceCode.data()+offset,r.sourceCode.size()-offset);
        if(n>0)offset+=static_cast<std::size_t>(n);
        else if(n<0&&errno==EINTR)continue;
        else break;
    }
    bool closed=::close(fd)==0;
    if(offset!=r.sourceCode.size()||!closed){removeSource(name);return failure(r,"INTERNAL_ERROR","Source write failed.");}
    std::string error;
    auto created=createJob(std::move(job),config,error);
    if(!created){removeSource(name);return failure(r,"INVALID_REQUEST","Submission validation failed.");}
    // Verify that the queued job is actually representable on worker IPC.
    std::string payload;IPCBuffer frame;frame.maxFrameBytes=config.maxIpcMessageBytes;
    if(!serializeJob(*created,payload,error)||!encodeMessage({MessageType::JOB,std::move(payload)},frame,error)){
        removeSource(name);return failure(r,"MESSAGE_TOO_LARGE","Submission exceeds worker IPC limit.");
    }
    // Register correlation before admission; roll back on any failure.
    const auto internalId=created->id;
    submissions.emplace(id,Record{internalId,false});
    try{
        active.emplace(id,name);
        if(!daemon.submitJob(std::move(*created),error)){
            active.erase(id);submissions.erase(id);removeSource(name);
            return failure(r,"INTERNAL_ERROR","Daemon rejected submission.");
        }
    }catch(...){active.erase(id);submissions.erase(id);removeSource(name);throw;}
    return submissionAck(r);
}
void SocketHandler::collect(){
    for(auto it=active.begin();it!=active.end();){
        const auto& id=it->first;
        auto state=daemon.getJobStatus(submissions.at(id).jobId);
        if(state&&(*state==JobStatus::COMPLETED||*state==JobStatus::FAILED)){
            if(!removeSource(it->second)){++it;continue;}
            completed.push_back(id);it=active.erase(it);
        }else ++it;
    }
    while(completed.size()>policy.maxRetainedResults){
        auto& record=submissions.at(completed.front());
        if(!daemon.forgetCompletedJob(record.jobId))break;
        record.expired=true;completed.pop_front();
    }
}
bool SocketHandler::stop(std::string& error){
    error.clear();
    if(stageFd<0)return true;
    // The caller has already reaped all workers. Remove only staged names,
    // never recursively delete an arbitrary path supplied by a client.
    bool ok=true;
    while(!files.empty()){
        auto name=*files.begin();
        if(!removeSource(name)){ok=false;files.erase(name);}
    }
    struct stat held{},current{};
    if(::fstat(stageFd,&held)<0||::lstat(stage.c_str(),&current)<0||
       held.st_dev!=current.st_dev||held.st_ino!=current.st_ino||!S_ISDIR(current.st_mode))ok=false;
    else if(::rmdir(stage.c_str())<0)ok=false;
    if(::close(stageFd)<0)ok=false;
    stageFd=-1;stage.clear();
    if(!ok)error="Source staging cleanup failed.";
    return ok;
}
SocketDaemon::SocketDaemon(const JudgeConfig& config,SocketConnectionConfig c,SocketJobPolicy p)
    :core(config),handler(core,config,p),sockets(c){}
SocketDaemon::~SocketDaemon(){std::string ignored;shutdown(ignored);}
bool SocketDaemon::start(const std::optional<SocketServerConfig>& server,std::string& e){
    if(started||coreStarted){e="Socket daemon already started.";return false;}
    // Fork the complete pool before opening sockets/staging descriptors.
    coreStarted=true;
    if(!core.startCli(e))return false;
    if(!handler.start(e))return false;
    if(server&&!sockets.start(*server,e))return false;
    started=true;return true;
}
bool SocketDaemon::step(std::string& e){
    if(!started){e="Socket daemon not running.";return false;}
    if(!core.serviceCli(e))return false;
    handler.collect();
    if(core.shutdownRequested())return true;
    return sockets.service([this](const Request& r){return handler.handle(r);},10,e);
}
bool SocketDaemon::shutdown(std::string& e){
    e.clear();std::string detail;bool ok=sockets.stop(detail);
    if(!ok)e=detail;
    if(coreStarted&&!core.shutdown(detail)){ok=false;e+=" "+detail;}
    coreStarted=false;started=false;
    if(!handler.stop(detail)){ok=false;e+=" "+detail;}
    return ok;
}
int runSocketDaemon(const JudgeConfig& config,const SocketServerConfig& server){
    SocketDaemon daemon(config);std::string error;
    if(!daemon.start(server,error)){std::cerr<<error<<'\n';return 1;}
    while(!daemon.stopping()){
        if(!daemon.step(error)){std::cerr<<error<<'\n';return 1;}
    }
    if(!daemon.shutdown(error)){std::cerr<<error<<'\n';return 1;}
    return 0;
}
}
