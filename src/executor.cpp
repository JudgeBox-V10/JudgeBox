#include "executor.hpp"
#include "pipes.hpp"
#include "io_handler.hpp"
#include "limits.hpp"
#include "watchdog.hpp"
#include "process_control.hpp"
#include "process_status.hpp"
#include "cleanup.hpp"
#include "workspace.hpp"

#include <algorithm>
#include <cerrno>
#include <csignal>
#include <cstring>
#include <filesystem>
#include <fcntl.h>
#include <dirent.h>
#include <cstdlib>
#include <climits>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

namespace judgebox {
namespace {
struct Channels {
    PipeSet io;
    int setup[2] = {-1, -1};
    static void closeFd(int& fd) {
        if (fd >= 0) { int old = fd; fd = -1; ::close(old); }
    }
    ~Channels() { closePipes(io); closeFd(setup[0]); closeFd(setup[1]); }
};
bool fail(std::string& error, const char* context, int code = errno) {
    error = std::string(context) + ": " + std::strerror(code);
    errno = code;
    return false;
}
bool setupPipe(Channels& c, std::string& error) {
    if (::pipe2(c.setup, O_CLOEXEC | O_NONBLOCK) < 0) return fail(error, "setup pipe");
    for (int& fd : c.setup) {
        if (fd >= 3) continue;
        const int newFd = ::fcntl(fd, F_DUPFD_CLOEXEC, 3);
        if (newFd < 0) return fail(error, "setup pipe descriptor");
        Channels::closeFd(fd); fd = newFd;
    }
    return true;
}
// Snapshot descriptors before fork for older Linux kernels without close_range.
// The execution owner is a single-threaded worker; no unrelated thread may
// open descriptors between this snapshot and fork.
bool inheritedDescriptors(std::vector<int>& fds, std::string& error) {
    DIR* dir = ::opendir("/proc/self/fd");
    if (!dir) return fail(error, "inspect inherited descriptors");
    int saved = 0;
    for (;;) {
        errno = 0;
        auto* entry = ::readdir(dir);
        if (!entry) { saved = errno; break; }
        char* end = nullptr;
        long n = std::strtol(entry->d_name, &end, 10);
        if (*end == '\0' && n >= 3 && n <= INT_MAX && n != ::dirfd(dir))
            fds.push_back(static_cast<int>(n));
    }
    if (::closedir(dir) < 0 && !saved) saved = errno;
    return !saved || fail(error, "read inherited descriptors", saved);
}
enum class Stage { Group, Signals, Redirect, Directory, Descriptors, Limits, Exec };
struct SetupError { Stage stage; int code; };
[[noreturn]] void childFail(int fd, Stage stage, int code) {
    const SetupError packet{stage, code};
    ssize_t n;
    do { n = ::write(fd, &packet, sizeof(packet)); } while (n < 0 && errno == EINTR);
    _exit(125);
}
const char* stageName(Stage s) {
    switch (s) {
    case Stage::Group: return "setpgid";
    case Stage::Signals: return "signal setup";
    case Stage::Redirect: return "I/O redirection";
    case Stage::Directory: return "chdir";
    case Stage::Descriptors: return "descriptor cleanup";
    case Stage::Limits: return "resource limits";
    case Stage::Exec: return "execve";
    }
    return "child setup";
}
bool closeInherited(int keep, const std::vector<int>& inherited) {
#ifdef SYS_close_range
    const auto before = keep == 3 || ::syscall(SYS_close_range, 3U,
                                      static_cast<unsigned>(keep - 1), 0U) == 0;
    const auto after = ::syscall(SYS_close_range, static_cast<unsigned>(keep + 1),
                                 ~0U, 0U) == 0;
    if (before && after) return true;
#endif
    for (int fd : inherited)
        if (fd != keep && ::close(fd) < 0 && errno != EBADF && errno != EINTR)
            return false;
    return true;
}
// Observe terminal state without consuming it, preserving the child's PID
// until its process group is signalled. Only TECH-16 collects the status.
bool observe(pid_t pid, bool& exited, std::string& error) {
    siginfo_t si{};
    int rc;
    do { rc = ::waitid(P_PID, static_cast<id_t>(pid), &si, WEXITED | WNOHANG | WNOWAIT); }
    while (rc < 0 && errno == EINTR);
    if (rc < 0) return fail(error, "waitid");
    exited = si.si_pid == pid;
    return true;
}
struct ChildOwner {
    ManagedChild child;
    bool group = false;
    bool owned = true;
    explicit ChildOwner(pid_t pid) : child(pid) {}
    bool stop(std::string& error) {
        if (!owned) return true;
        if (group && !terminateProcessGroup(child.pid, error) && errno != ESRCH)
            return false;
        // Also target the leader in case it has not established its group.
        if (::kill(child.pid, SIGKILL) < 0 && errno != ESRCH)
            return fail(error, "kill execution child");
        return true;
    }
    bool reap(std::string& error) {
        auto r = reap_child(child, ReapMode::Blocking);
        if (r.status == ReapStatus::Reaped || r.status == ReapStatus::AlreadyReaped ||
            r.status == ReapStatus::NoChild) owned = false;
        if ((r.status == ReapStatus::Reaped || r.status == ReapStatus::AlreadyReaped) &&
            r.raw_wait_status) return true;
        return fail(error, "reap execution child", r.error_number ? r.error_number : ECHILD);
    }
    ~ChildOwner() {
        if (!owned) return;
        std::string ignored;
        if (stop(ignored)) reap(ignored);
    }
};
}

ExecutionResult execute(const Job& job, const CompilationResult& compilation,
                        const JudgeConfig& config) {
    return execute(job, compilation, config, {});
}

ExecutionResult execute(const Job& job, const CompilationResult& compilation,
                        const JudgeConfig& config, const std::vector<std::string>& arguments) {
    ExecutionResult result;
    result.status = ExecutionStatus::INTERNAL_ERROR;
    auto& error = result.errorMessage;
    if (compilation.status != CompilationStatus::SUCCESS ||
        compilation.executablePath.empty() ||
        compilation.executablePath.find('\0') != std::string::npos ||
        job.workspacePath.find('\0') != std::string::npos) {
        error = "No valid compiled executable/workspace.";
        return result;
    }
    if (!validateLimits(job.limits, error)) return result;
    if (!config.watchdogIntervalMs || job.input.size() > config.maxInputBytes) {
        error = "Invalid execution configuration or oversized input.";
        return result;
    }
    struct sigaction childAction{};
    if (::sigaction(SIGCHLD, nullptr, &childAction) < 0) {
        fail(error, "inspect SIGCHLD");
        return result;
    }
    if (childAction.sa_handler == SIG_IGN || (childAction.sa_flags & SA_NOCLDWAIT)) {
        error = "Execution owner must allow explicit child reaping.";
        return result;
    }
    std::error_code ec;
    auto executable = std::filesystem::absolute(compilation.executablePath, ec).string();
    if (ec) { error = ec.message(); return result; }
    // A workspace is required to match the compiler output when supplied.
    if (!job.workspacePath.empty()) {
        auto expected = std::filesystem::absolute(job.workspacePath, ec) / WORKSPACE_EXECUTABLE_NAME;
        if (ec || expected.lexically_normal() != std::filesystem::path(executable).lexically_normal()) {
            error = "Executable is outside its submission workspace.";
            return result;
        }
    }
    for (const auto& arg : arguments) {
        if (arg.find('\0') != std::string::npos) {
            error = "Program argument contains an embedded NUL.";
            return result;
        }
    }
    Channels channels;
    std::vector<int> inherited;
    if (!createPipes(channels.io, error) || !setupPipe(channels, error) ||
        !inheritedDescriptors(inherited, error)) return result;
    // Build argv before fork. The shared Job schema remains unchanged.
    // Test data is delivered through stdin, not via shell expansion.
    std::vector<char*> argv{executable.data()};
    for (const auto& arg : arguments) argv.push_back(const_cast<char*>(arg.c_str()));
    argv.push_back(nullptr);
    char* envp[] = {nullptr};
    auto start = WatchdogClock::now();
    pid_t pid = ::fork();
    if (pid < 0) { fail(error, "fork"); return result; }
    if (pid == 0) {
        int report = channels.setup[1];
        Channels::closeFd(channels.setup[0]);
        std::string childError;
        if (!createProcessGroup(0, childError)) childFail(report, Stage::Group, errno);
        struct sigaction action{};
        action.sa_handler = SIG_DFL;
        sigemptyset(&action.sa_mask);
        for (int sig : {SIGPIPE, SIGXCPU, SIGXFSZ, SIGTERM, SIGINT, SIGCHLD})
            if (::sigaction(sig, &action, nullptr) < 0) childFail(report, Stage::Signals, errno);
        sigset_t mask;
        sigemptyset(&mask);
        if (::sigprocmask(SIG_SETMASK, &mask, nullptr) < 0) childFail(report, Stage::Signals, errno);
        if (!redirectChildIO(channels.io, childError)) childFail(report, Stage::Redirect, errno);
        if (!job.workspacePath.empty() && ::chdir(job.workspacePath.c_str()) < 0)
            childFail(report, Stage::Directory, errno);
        if (!closeInherited(report, inherited)) childFail(report, Stage::Descriptors, errno);
        if (!applyLimits(job.limits, childError)) childFail(report, Stage::Limits, errno);
        ::execve(executable.c_str(), argv.data(), envp);
        childFail(report, Stage::Exec, errno);
    }

    ChildOwner owner(pid);
    Channels::closeFd(channels.setup[1]);
    closeUnusedParentEnds(channels.io);
    std::string detail;
    owner.group = createProcessGroup(pid, detail) || ::getpgid(pid) == pid;
    IOState io;
    auto finish = [&]() {
        result.stdoutData = std::move(io.stdoutData);
        result.stderrData = std::move(io.stderrData);
        result.stdoutTruncated = io.stdoutTruncated;
        result.stderrTruncated = io.stderrTruncated;
        result.wallTimeMs = elapsedMilliseconds(start);
        if (owner.child.usage) {
            const auto& usage = *owner.child.usage;
            const auto micros = [](const timeval& t) -> std::uint64_t {
                return static_cast<std::uint64_t>(t.tv_sec) * 1000000ULL + t.tv_usec;
            };
            result.cpuTimeMs = (micros(usage.ru_utime) + micros(usage.ru_stime)) / 1000;
            // Linux reports ru_maxrss in KiB, not bytes. This is peak resident
            // memory for the reaped execution process (not virtual address space).
            if (usage.ru_maxrss >= 0)
                result.peakMemoryBytes = static_cast<std::uint64_t>(usage.ru_maxrss) * 1024;
        }
        if (owner.child.raw_wait_status) {
            auto p = decodeProcessStatus(*owner.child.raw_wait_status);
            result.exitCode = p.exitCode;
            result.terminationSignal = p.terminationSignal;
            result.cpuTimeExceeded = isCpuTimeout(*owner.child.raw_wait_status);
        }
        return result;
    };
    auto abort = [&](const std::string& message) {
        error = message;
        std::string cleanupError;
        if (owner.owned && (!owner.stop(cleanupError) || !owner.reap(cleanupError)))
            error += "; cleanup: " + cleanupError;
        return finish();
    };
    if (!owner.group) return abort("Execution process group initialization failed: " + detail);
    if (!configureParentIO(channels.io, detail)) return abort(detail);
    bool exited = false;
    while (true) {
        if (!observe(pid, exited, detail)) {
            if (errno == ECHILD) owner.owned = false; // Never signal a potentially reused PID.
            return abort(detail);
        }
        if (exited) break;
        if (hasTimedOut(start, job.limits.wallTimeMs)) {
            result.wallTimeExceeded = true;
            break;
        }
        if (io.stdoutTruncated) break;
        const auto elapsed = elapsedMilliseconds(start);
        const auto remaining = job.limits.wallTimeMs > elapsed ? job.limits.wallTimeMs - elapsed : 0;
        const auto interval = static_cast<int>(std::min({remaining, config.watchdogIntervalMs, std::uint64_t{100}}));
        if (!processIO(channels.io, job.input, job.limits, io, interval, detail)) return abort(detail);
    }
    // Kill the process group even after normal leader exit: descendants must
    // not retain pipes or continue evaluating. The leader is still unreaped.
    if (!owner.stop(detail)) return abort(detail);
    if (!owner.reap(detail)) return abort(detail);
    Channels::closeFd(channels.io.stdinPipe[1]);
    io.stdinClosed = true;
    const auto drainStart = WatchdogClock::now();
    while (!isIOComplete(io) && !hasTimedOut(drainStart, 250)) {
        if (!processIO(channels.io, job.input, job.limits, io, 5, detail)) return abort(detail);
    }
    SetupError setup{};
    ssize_t bytes;
    do { bytes = ::read(channels.setup[0], &setup, sizeof(setup)); }
    while (bytes < 0 && errno == EINTR);
    auto status = owner.child.raw_wait_status;
    if (bytes == static_cast<ssize_t>(sizeof(setup))) {
        fail(error, stageName(setup.stage), setup.code);
    } else if (bytes != 0) {
        error = "Incomplete or unavailable child setup status.";
    } else if (!isIOComplete(io)) {
        error = "Execution output did not reach EOF after process-group termination.";
    } else if (result.wallTimeExceeded || (status && isCpuTimeout(*status))) {
        result.status = ExecutionStatus::TIME_LIMIT_EXCEEDED;
    } else if (io.stdoutTruncated) {
        result.status = ExecutionStatus::OUTPUT_LIMIT_EXCEEDED;
    } else if (status && WIFEXITED(*status) && WEXITSTATUS(*status) == 0) {
        result.status = ExecutionStatus::SUCCESS;
    } else {
        result.status = ExecutionStatus::RUNTIME_ERROR;
    }
    return finish();
}
}
