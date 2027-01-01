#include "executor.hpp"
#include "compiler.hpp"
#include "workspace.hpp"
#include "cleanup.hpp"
#include "watchdog.hpp"
#include <cerrno>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fcntl.h>
#include <fstream>
#include <iostream>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

using namespace judgebox;
namespace fs = std::filesystem;

static void require(bool ok, const std::string& message) {
    if (!ok) { std::cerr << "FAIL: " << message << '\n'; std::exit(1); }
}
static void success(const ExecutionResult& r, const char* message) {
    require(r.status == ExecutionStatus::SUCCESS && r.exitCode == 0 &&
            r.wallTimeMs.has_value(), std::string(message) + ": " + r.errorMessage);
}
int main(int argc, char** argv) {
    if (argc > 1) {
        std::string mode = argv[1];
        if (mode == "hello") { std::cout << "Hello\n"; std::cerr << "diagnostic\n"; return 0; }
        if (mode == "sum") { int a,b; if (!(std::cin >> a >> b)) return 2; std::cout << a+b; return 0; }
        if (mode == "code") return std::atoi(argv[2]);
        if (mode == "signal") { std::raise(SIGSEGV); return 1; }
        if (mode == "pause") { for (;;) ::pause(); }
        if (mode == "cpu") { volatile unsigned n = 0; for (;;) ++n; }
        if (mode == "group") { std::cout << (::getpid() == ::getpgrp()); return 0; }
        if (mode == "arg") { std::cout << argv[2]; return 0; }
        if (mode == "fd") { errno = 0; std::cout << (::fcntl(std::atoi(argv[2]), F_GETFD) < 0 && errno == EBADF); return 0; }
        if (mode == "duplex") {
            std::cout << std::string(200000, 'o') << std::flush;
            std::cerr << std::string(200000, 'e') << std::flush;
            std::string input((std::istreambuf_iterator<char>(std::cin)), {});
            std::cout << input.size();
            return 0;
        }
        if (mode == "flood") { for (;;) std::cout << std::string(8192,'x') << std::flush; }
        if (mode == "descendant") {
            auto pid = ::fork();
            if (pid < 0) return 3;
            if (pid == 0) for (;;) ::pause();
            std::cout << pid << std::endl;
            return 0;
        }
        return 9;
    }
    // Disable core dumps for deliberate runtime-error tests.
    struct rlimit noCore{0,0};
    require(::setrlimit(RLIMIT_CORE, &noCore) == 0, "disable controlled core dumps");
    auto self = fs::canonical("/proc/self/exe").string();
    Job job;
    JudgeConfig config;
    CompilationResult compilation;
    compilation.status = CompilationStatus::SUCCESS;
    compilation.executablePath = self;
    auto run = [&](std::vector<std::string> args) { return execute(job, compilation, config, args); };
    auto r = run({"hello"});
    success(r, "normal execution");
    require(r.stdoutData == "Hello\n" && r.stderrData == "diagnostic\n", "separate standard streams");
    require(r.cpuTimeMs.has_value() && r.peakMemoryBytes.value_or(0) > 0,
            "real per-process CPU time and peak resident memory collected with wait4");
    job.input = "4 6\n";
    r = run({"sum"});
    success(r, "stdin"); require(r.stdoutData == "10", "addition output");
    job.input.clear();
    r = run({"arg", "space ; argument"});
    success(r, "argv"); require(r.stdoutData == "space ; argument", "argument preserved");
    require(run({"group"}).stdoutData == "1", "independent process group");
    int fd = ::open("/dev/null", O_RDONLY);
    require(fd >= 3, "inherited descriptor fixture");
    int high = ::fcntl(fd, F_DUPFD, 100);
    require(high >= 100, "high descriptor");
    require(run({"fd", std::to_string(high)}).stdoutData == "1", "inherited high descriptor closed");
    ::close(high); ::close(fd);
    std::cout << "PASS: fork/exec, argv, stdin, stdout, stderr, group and descriptor isolation\n";

    r = run({"code","1"});
    require(r.status == ExecutionStatus::RUNTIME_ERROR && r.exitCode == 1, "nonzero exit");
    r = run({"code","125"});
    require(r.status == ExecutionStatus::RUNTIME_ERROR && r.exitCode == 125, "ordinary exit 125");
    r = run({"code","127"});
    require(r.status == ExecutionStatus::RUNTIME_ERROR && r.exitCode == 127, "ordinary exit 127");
    r = run({"signal"});
    require(r.status == ExecutionStatus::RUNTIME_ERROR && r.terminationSignal == SIGSEGV, "signal");
    compilation.executablePath = "/nonexistent/judgebox-binary";
    r = run({"hello"});
    require(r.status == ExecutionStatus::INTERNAL_ERROR && r.errorMessage.find("execve") != std::string::npos,
            "execve failure distinct from ordinary nonzero exit");
    compilation.executablePath = self;
    success(run({"hello"}), "reuse after failed execution");
    std::cout << "PASS: exit codes, signal, execve failure, worker reuse\n";

    job.input.assign(300000, 'i');
    job.limits.maxStderrBytes = 300000;
    r = run({"duplex"});
    success(r, "full duplex");
    require(r.stdoutData == std::string(200000,'o') + "300000" &&
            r.stderrData == std::string(200000,'e'), "large output/input preserved");
    job.input.assign(300000, 'i');
    success(run({"hello"}), "child closes stdin early");
    job.input.clear();
    job.limits.maxStdoutBytes = 4096;
    r = run({"flood"});
    require(r.status == ExecutionStatus::OUTPUT_LIMIT_EXCEEDED &&
            r.stdoutTruncated && r.stdoutData.size() == 4096, "output limit");
    job.limits = config.defaultLimits;
    r = run({"duplex"});
    require(r.status == ExecutionStatus::SUCCESS && r.stderrTruncated &&
            r.stderrData.size() == job.limits.maxStderrBytes, "stderr bounded separately");
    std::cout << "PASS: large bidirectional data, closed stdin, bounded output\n";

    job.limits.wallTimeMs = 150;
    r = run({"pause"});
    require(r.status == ExecutionStatus::TIME_LIMIT_EXCEEDED && r.wallTimeExceeded &&
            r.terminationSignal == SIGKILL && r.wallTimeMs.value_or(9999) < 2000, "wall timeout");
    job.limits = config.defaultLimits;
    job.limits.cpuSoftSeconds = 1;
    job.limits.cpuHardSeconds = 2;
    r = run({"cpu"});
    require(r.status == ExecutionStatus::TIME_LIMIT_EXCEEDED && r.cpuTimeExceeded &&
            r.terminationSignal == SIGXCPU, "CPU timeout");
    job.limits = config.defaultLimits;
    std::cout << "PASS: monotonic wall and CPU watchdog\n";

    // Lower the test process hard limit in a disposable child, not the test
    // runner. Its execution child cannot raise the inherited hard limit.
    pid_t test = ::fork();
    require(test >= 0, "resource failure fixture fork");
    if (test == 0) {
        struct rlimit low{32,32};
        if (::setrlimit(RLIMIT_NOFILE, &low) < 0) _exit(2);
        auto failed = run({"hello"});
        // Root with CAP_SYS_RESOURCE can increase hard limits; this test
        // is performed as an unprivileged Linux test process in CI.
        if (failed.status == ExecutionStatus::INTERNAL_ERROR &&
            failed.errorMessage.find("resource limits") != std::string::npos &&
            failed.stdoutData.empty()) _exit(0);
        _exit(3);
    }
    ManagedChild setupChild(test);
    auto rr = reap_child(setupChild, ReapMode::Blocking);
    require(rr.raw_wait_status && WIFEXITED(*rr.raw_wait_status) &&
            WEXITSTATUS(*rr.raw_wait_status) == 0, "resource setup error prevents execution");
    std::cout << "PASS: actual setrlimit failure reported\n";

    // Adopt the test descendant so the test itself can collect its zombie
    // even in containers whose PID 1 does not reap orphans.
    require(::prctl(PR_SET_CHILD_SUBREAPER,1) == 0, "subreaper test fixture");
    r = run({"descendant"});
    success(r, "leader exits with descendant");
    auto descendant = static_cast<pid_t>(std::stoi(r.stdoutData));
    ManagedChild orphan(descendant);
    auto deadline = WatchdogClock::now();
    for (;;) {
        auto childResult = reap_child(orphan, ReapMode::NonBlocking);
        if (childResult.raw_wait_status) {
            require(WIFSIGNALED(*childResult.raw_wait_status) &&
                    WTERMSIG(*childResult.raw_wait_status) == SIGKILL, "descendant terminated");
            break;
        }
        require(!hasTimedOut(deadline, 2000), "descendant remains alive");
        ::usleep(1000);
    }
    require(::prctl(PR_SET_CHILD_SUBREAPER,0) == 0, "restore subreaper");
    std::cout << "PASS: group descendant terminated after leader exits\n";

    auto numFds = [] { return std::distance(fs::directory_iterator("/proc/self/fd"), fs::directory_iterator{}); };
    auto before = numFds();
    for (int i=0; i<100; ++i) success(run({"hello"}), "repeat execution");
    require(before == numFds(), "descriptor count stable");
    int status = 0;
    require(::waitpid(-1,&status,WNOHANG) == -1 && errno == ECHILD, "no unreaped children");
    std::cout << "PASS: 100 executions, stable descriptors, no unreaped direct children\n";

    auto pattern = (fs::temp_directory_path() / "judgebox-executor-XXXXXX").string();
    require(::mkdtemp(pattern.data()) != nullptr, "workspace fixture");
    fs::path root(pattern);
    struct Guard { fs::path path; ~Guard(){std::error_code ec; fs::remove_all(path,ec);} } guard{root};
    auto file = root / "program.cpp";
    { std::ofstream out(file); out << "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}\n"; }
    job.id = "executor-integration";
    job.sourcePath = file.string(); job.input = "4 6\n";
    config.workspaceRoot = (root / "workspaces").string();
    std::string error;
    require(initializeWorkspace(job, config, error), "workspace setup: " + error);
    auto built = compile(job, config);
    require(built.status == CompilationStatus::SUCCESS, "compiler: " + built.diagnostics);
    r = execute(job,built,config);
    success(r, "real compiled submission"); require(r.stdoutData=="10", "workspace result");
    require(removeWorkspace(job,config,WorkspaceProcessState::AllProcessesTerminated,error), "workspace cleanup");
    std::cout << "PASS: real workspace/compiler/executor integration\nAll executor tests passed.\n";
}
