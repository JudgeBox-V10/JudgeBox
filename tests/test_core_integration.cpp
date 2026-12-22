#include "daemon.hpp"
#include "job.hpp"
#include "process_control.hpp"
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <poll.h>
#include <unistd.h>
using namespace judgebox;
namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;
void require(bool ok, const std::string& message) {
    if (!ok) { std::cerr << "FAIL: " << message << '\n'; std::exit(1); }
}
struct Temp {
    fs::path path;
    Temp() {
        std::string name = (fs::temp_directory_path()/"judgebox-core-XXXXXX").string();
        char* dir = ::mkdtemp(name.data());
        require(dir != nullptr, "temporary directory");
        path = dir;
    }
    ~Temp() { std::error_code ec; fs::remove_all(path,ec); }
};
int main() {
    Temp temp;
    JudgeConfig config;
    config.workspaceRoot = (temp.path/"workspaces").string();
    config.defaultLimits.wallTimeMs = 700;
    config.workerCount = 3;
    JudgeDaemon daemon(config);
    std::string error;
    require(daemon.startCli(error), error);
    auto submit = [&](std::string name, std::string code, std::string expected, std::string input = "") {
        auto path = temp.path/(name+".cpp");
        { std::ofstream f(path); f << code; require(bool(f),"source fixture"); }
        auto job = makeDefaultJob(config);
        job.sourcePath = path.string();
        job.input = input;
        job.expectedOutput = expected;
        auto created = createJob(job,config,error);
        require(bool(created),error);
        auto id = created->id;
        require(daemon.submitJob(std::move(*created),error),error);
        return id;
    };
    auto ac = submit("addition","#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}", "10","4 6");
    auto wa = submit("wrong","#include <iostream>\nint main(){std::cout<<11;}","10");
    auto ce = submit("compile","int main( {","");
    auto re = submit("runtime","int main(){return 7;}","");
    auto tle = submit("timeout","#include <unistd.h>\nint main(){if(fork()==0)for(;;)pause();for(;;)pause();}","");
    // A new/delete pair can be optimized away by newer C++ compilers.
    // mmap is an observable Linux operation and RLIMIT_AS limits its range
    // even with PROT_NONE (no physical memory needs to be touched).
    auto mem = submit("memory",R"cpp(#include <cerrno>
#include <cstdio>
#include <sys/mman.h>
#include <sys/resource.h>
int main(){
    constexpr rlim_t limit = 128ULL * 1024 * 1024;
    constexpr size_t request = 512ULL * 1024 * 1024;
    rlimit actual{};
    if (getrlimit(RLIMIT_AS, &actual) != 0 || actual.rlim_cur != limit) {
        std::fputs("unexpected address-space limit", stderr);
        return 2;
    }
    void* p = mmap(nullptr, request, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (p == MAP_FAILED && errno == ENOMEM) {
        std::puts("restricted");
        return 0;
    }
    if (p != MAP_FAILED) munmap(p, request);
    std::fputs("large mapping was not rejected with ENOMEM", stderr);
    return 3;
}
)cpp","restricted");
    require(daemon.serviceCli(error),error);
    require(daemon.getQueueSnapshot().waiting==3,"FIFO waiting jobs");
    auto workers=daemon.getWorkerSnapshot();
    require(workers.size()==3 && workers[0].currentJobId==ac && workers[1].currentJobId==wa && workers[2].currentJobId==ce,"FIFO dispatch to distinct workers");
    const auto deadline=Clock::now()+std::chrono::seconds(30);
    for (auto pair : std::vector<std::pair<std::string,Verdict>>{{ac,Verdict::AC},{wa,Verdict::WA},{ce,Verdict::CE},{re,Verdict::RE},{tle,Verdict::TLE},{mem,Verdict::AC}}) {
        while (!daemon.getResult(pair.first) && Clock::now()<deadline) {
            require(daemon.serviceCli(error),error);
            ::poll(nullptr,0,10);
        }
        auto result=daemon.getResult(pair.first);
        if (result && (result->verdict != pair.second || !result->workerId)) {
            std::cerr << "Actual verdict enum: " << static_cast<int>(result->verdict)
                      << ", expected: " << static_cast<int>(pair.second)
                      << ", exit code: " << (result->execution.exitCode ? std::to_string(*result->execution.exitCode) : "unavailable")
                      << ", signal: " << (result->execution.terminationSignal ? std::to_string(*result->execution.terminationSignal) : "unavailable")
                      << "\nstdout: " << result->execution.stdoutData
                      << "\nstderr: " << result->execution.stderrData
                      << "\ncompiler diagnostics: " << result->compilation.diagnostics << '\n';
        }
        require(result && result->verdict==pair.second && result->workerId,
                "real verdict for "+pair.first+(result?": "+result->message:" (missing)"));
        if(pair.first==ac) require(result->execution.stdoutData=="10","captured output");
        if(pair.first==ce) require(!result->compilation.diagnostics.empty(),"compiler diagnostics");
    }
    require(fs::is_empty(config.workspaceRoot),"all normal evaluation workspaces removed");
    std::cout << "PASS: six real verdict scenarios, FIFO, concurrency and cleanup\n";
    require(!terminateProcessGroup(0,error) && !terminateProcessGroup(::getpgrp(),error),"unsafe group rejected");
    require(!terminateProcessGroup(::getpid(),error),"non-child group rejected");
    // Active submissions complete; remaining queued jobs are cancelled.
    std::vector<std::string> active;
    for(int i=0;i<4;++i) active.push_back(submit("shutdown"+std::to_string(i),"int main(){return 0;}",""));
    require(daemon.serviceCli(error),error);
    require(::raise(SIGTERM)==0 && daemon.serviceCli(error) && daemon.shutdownRequested(),"SIGTERM requests shutdown");
    require(daemon.shutdown(error),error);
    for(int i=0;i<3;++i) {
        auto r=daemon.getResult(active[i]);
        require(r && r->verdict==Verdict::AC,"active job completes during shutdown");
    }
    auto cancelled=daemon.getResult(active[3]);
    require(cancelled && cancelled->verdict==Verdict::IE && cancelled->status==JobStatus::FAILED,"waiting job cancelled");
    for(auto w:workers) require(::kill(w.pid,0)==-1 && errno==ESRCH,"worker reaped");
    require(fs::is_empty(config.workspaceRoot),"workspace cleanup on shutdown");
    std::cout << "PASS: signal shutdown, final results, cancellation and reaping\n";
    JudgeDaemon idle(config);
    require(idle.startCli(error),error);
    require(::raise(SIGINT)==0 && idle.serviceCli(error) && idle.shutdownRequested(),"SIGINT idle shutdown");
    require(idle.shutdown(error),error);
    JudgeDaemon recovery(config);
    require(recovery.startCli(error),error);
    const auto marker = temp.path/"execution.pid";
    auto source=temp.path/"orphan.cpp";
    { std::ofstream f(source);
      f << "#include <fstream>\n#include <unistd.h>\nint main(){std::ofstream f(\""
        << marker.string() << "\");f<<getpid();f.close();for(;;)pause();}"; }
    auto job=makeDefaultJob(config);
    job.limits.wallTimeMs=5000;
    job.sourcePath=source.string();
    job.expectedOutput="";
    auto created=createJob(job,config,error);
    require(bool(created),error);
    auto failedId=created->id;
    require(recovery.submitJob(std::move(*created),error),error);
    require(recovery.serviceCli(error),error);
    auto assigned=recovery.getWorkerSnapshot().front();
    const auto failureDeadline=Clock::now()+std::chrono::seconds(10);
    pid_t programPid=-1;
    while(programPid<=1 && Clock::now()<failureDeadline) {
        std::ifstream f(marker);
        f >> programPid;
        require(recovery.serviceCli(error),error);
        ::poll(nullptr,0,10);
    }
    require(programPid>1 && assigned.currentJobId==failedId,"running child identified");
    require(::kill(assigned.pid,SIGKILL)==0,"simulate unexpected worker failure");
    while(Clock::now()<failureDeadline) {
        require(recovery.serviceCli(error),error);
        if(recovery.getResult(failedId) && ::kill(programPid,0)==-1 && errno==ESRCH) break;
        ::poll(nullptr,0,10);
    }
    auto failed=recovery.getResult(failedId);
    require(failed && failed->verdict==Verdict::IE,"failed worker job resolved");
    require(::kill(programPid,0)==-1 && errno==ESRCH,"adopted program terminated and reaped");
    require(recovery.shutdown(error),error);
    std::cout << "PASS: unexpected worker death and adopted execution cleanup\n";
    std::cout << "All core integration tests passed.\n";
}
