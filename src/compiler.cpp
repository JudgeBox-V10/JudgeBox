
#include "compiler.hpp"
#include "workspace.hpp"

#include <algorithm>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <filesystem>
#include <string>
#include <vector>

#include <csignal>
#include <fcntl.h>
#include <poll.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

namespace fs = std::filesystem;

namespace judgebox {

CompilationResult compile(
    const Job& job,
    const JudgeConfig& config
) {
    CompilationResult result;

    const auto startTime = std::chrono::steady_clock::now();
    const auto deadline =
    startTime + std::chrono::milliseconds(config.compileTimeoutMs);
    auto finish = [&]() -> CompilationResult {
        result.durationMs =
            std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - startTime
            ).count();

        return result;
    };

    auto fail = [&](const std::string& message) -> CompilationResult {
        result.status = CompilationStatus::INTERNAL_ERROR;
        result.errorMessage = message;
        return finish();
    };

    // Validate configuration.
    if (config.compilerPath.empty()) {
        return fail("Compiler path is empty.");
    }

    if (config.compileTimeoutMs == 0) {
        return fail("Compilation timeout must be greater than zero.");
    }

    // Resolve paths.
    std::error_code ec;

    fs::path source = fs::absolute(job.sourcePath, ec);

    if (ec) {
        return fail("Unable to resolve source file path.");
    }

    fs::path workspace = fs::absolute(job.workspacePath, ec);

    if (ec) {
        return fail("Unable to resolve workspace path.");
    }

    fs::path compiler = fs::absolute(config.compilerPath, ec);

    if (ec) {
        return fail("Unable to resolve compiler path.");
    }

    // Verify source.
    if (!fs::is_regular_file(source, ec) || ec) {
        return fail("Source file does not exist.");
    }

    // Verify workspace.
    ec.clear();

    if (!fs::is_directory(workspace, ec) || ec) {
        return fail("Workspace directory does not exist.");
    }

    // Validate language.
    if (job.language != "cpp") {
        return fail("Unsupported programming language.");
    }

    // Define output executable.
    fs::path executable = workspace / WORKSPACE_EXECUTABLE_NAME;

    result.executablePath = executable.string();

    // Cleanup helper must be declared after executable.
    auto cleanupExecutable = [&]() {
        std::error_code cleanupError;
        fs::remove(executable, cleanupError);
    };

    // Remove previous executable.
    ec.clear();
    fs::remove(executable, ec);

    if (ec) {
        return fail("Unable to remove previous executable.");
    }

    // Prepare arguments before fork.
    std::string compilerArg = compiler.string();
    std::string sourceArg = source.string();
    std::string outputArg = executable.string();

    char arg0[] = "-std=c++17";
    char arg1[] = "-O2";
    char arg2[] = "-pipe";
    char arg3[] = "-o";

    char* arguments[] = {
        compilerArg.data(),
        arg0,
        arg1,
        arg2,
        sourceArg.data(),
        arg3,
        outputArg.data(),
        nullptr
    };

    // Create diagnostics pipe.
    int pipeFd[2];

    if (::pipe(pipeFd) == -1) {
        int savedErrno = errno;

        return fail(
            std::string("Diagnostics pipe creation failed: ") +
            std::strerror(savedErrno)
        );
    }

    // Create separate compiler-launch error pipe.
    int errorPipe[2];

    if (::pipe(errorPipe) == -1) {
        int savedErrno = errno;

        ::close(pipeFd[0]);
        ::close(pipeFd[1]);

        return fail(
            std::string("Error pipe creation failed: ") +
            std::strerror(savedErrno)
        );
    }

    // Mark error pipe write end close-on-exec.
    int errorFlags = ::fcntl(errorPipe[1], F_GETFD);

    if (
        errorFlags == -1 ||
        ::fcntl(
            errorPipe[1],
            F_SETFD,
            errorFlags | FD_CLOEXEC
        ) == -1
    ) {
        int savedErrno = errno;

        ::close(pipeFd[0]);
        ::close(pipeFd[1]);
        ::close(errorPipe[0]);
        ::close(errorPipe[1]);

        return fail(
            std::string("Unable to configure error pipe: ") +
            std::strerror(savedErrno)
        );
    }

    // Create compiler process.
    pid_t pid = ::fork();

    if (pid == -1) {
        int savedErrno = errno;

        ::close(pipeFd[0]);
        ::close(pipeFd[1]);
        ::close(errorPipe[0]);
        ::close(errorPipe[1]);

        return fail(
            std::string("Fork failed: ") +
            std::strerror(savedErrno)
        );
    }

    // CHILD PROCESS.
    if (pid == 0) {

        ::close(pipeFd[0]);
        ::close(errorPipe[0]);

        // Report child setup or execve errors to parent.
        auto reportError = [&](int errorNumber) {
            const char* data =
                reinterpret_cast<const char*>(&errorNumber);

            std::size_t remaining = sizeof(errorNumber);

            while (remaining > 0) {
                ssize_t written = ::write(
                    errorPipe[1],
                    data,
                    remaining
                );

                if (written > 0) {
                    data += written;
                    remaining -= static_cast<std::size_t>(written);
                } else if (written == -1 && errno == EINTR) {
                    continue;
                } else {
                    break;
                }
            }
        };

        // Create independent process group.
        if (::setpgid(0, 0) == -1) {
            int savedErrno = errno;
            reportError(savedErrno);
            _exit(127);
        }

        // Redirect stdout and stderr.
        if (
            ::dup2(pipeFd[1], STDOUT_FILENO) == -1 ||
            ::dup2(pipeFd[1], STDERR_FILENO) == -1
        ) {
            int savedErrno = errno;
            reportError(savedErrno);
            _exit(127);
        }

        ::close(pipeFd[1]);

        // Enter workspace.
        if (::chdir(workspace.c_str()) == -1) {
            int savedErrno = errno;
            reportError(savedErrno);
            _exit(127);
        }

        // Execute compiler.
        ::execve(
            compilerArg.c_str(),
            arguments,
            environ
        );

        // Reached only if execve fails.
        int savedErrno = errno;
        reportError(savedErrno);

        _exit(127);
    }

    // PARENT PROCESS.

    ::close(pipeFd[1]);
    ::close(errorPipe[1]);

    // Ensure process group exists.
    // EACCES can occur if the child has already executed.
    if (
        ::setpgid(pid, pid) == -1 &&
        errno != EACCES &&
        errno != ESRCH
    ) {
        int savedErrno = errno;

        ::kill(-pid, SIGKILL);
        ::kill(pid, SIGKILL);

        while (::waitpid(pid, nullptr, 0) == -1 && errno == EINTR) {
        }

        ::close(pipeFd[0]);
        ::close(errorPipe[0]);

        cleanupExecutable();

        return fail(
            std::string("Unable to establish compiler process group: ") +
            std::strerror(savedErrno)
        );
    }

    // Read error pipe.
    // Successful execve closes its write end automatically.
    int childExecError = 0;
    std::size_t receivedBytes = 0;

    char* errorData =
        reinterpret_cast<char*>(&childExecError);

    while (receivedBytes < sizeof(childExecError)) {
	        if (std::chrono::steady_clock::now() >= deadline) {
            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            while (::waitpid(pid, nullptr, 0) == -1 &&
                   errno == EINTR) {
            }

            ::close(pipeFd[0]);
            ::close(errorPipe[0]);
            cleanupExecutable();

            result.status = CompilationStatus::TIMEOUT;
            result.errorMessage = "Compiler launch timed out.";
            return finish();
        }

        struct pollfd errorDescriptor {};
        errorDescriptor.fd = errorPipe[0];
        errorDescriptor.events = POLLIN | POLLHUP;

        int ready = ::poll(&errorDescriptor, 1, 10);

        if (ready == 0 || (ready == -1 && errno == EINTR)) {
            continue;
        }

        if (ready == -1 ||
            (errorDescriptor.revents & (POLLERR | POLLNVAL))) {

            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            while (::waitpid(pid, nullptr, 0) == -1 &&
                   errno == EINTR) {
            }

            ::close(pipeFd[0]);
            ::close(errorPipe[0]);
            cleanupExecutable();

            return fail("Compiler error pipe monitoring failed.");
        }
        ssize_t bytesRead = ::read(
            errorPipe[0],
            errorData + receivedBytes,
            sizeof(childExecError) - receivedBytes
        );

        if (bytesRead > 0) {
            receivedBytes += static_cast<std::size_t>(bytesRead);
        } else if (bytesRead == 0) {
            break;
        } else if (errno == EINTR) {
            continue;
        } else {
            int savedErrno = errno;

            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            while (::waitpid(pid, nullptr, 0) == -1 && errno == EINTR) {
            }

            ::close(pipeFd[0]);
            ::close(errorPipe[0]);

            cleanupExecutable();

            return fail(
                std::string("Unable to read compiler error pipe: ") +
                std::strerror(savedErrno)
            );
        }
    }

    ::close(errorPipe[0]);

    // A partial error message indicates an internal failure.
    if (
        receivedBytes != 0 &&
        receivedBytes != sizeof(childExecError)
    ) {
        ::kill(-pid, SIGKILL);
        ::kill(pid, SIGKILL);

        while (::waitpid(pid, nullptr, 0) == -1 && errno == EINTR) {
        }

        ::close(pipeFd[0]);

        cleanupExecutable();

        return fail("Incomplete compiler launch error message.");
    }

    // Configure non-blocking diagnostics.
    int flags = ::fcntl(pipeFd[0], F_GETFL, 0);

    if (
        flags == -1 ||
        ::fcntl(pipeFd[0], F_SETFL, flags | O_NONBLOCK) == -1
    ) {
        int savedErrno = errno;

        ::kill(-pid, SIGKILL);
        ::kill(pid, SIGKILL);

        while (::waitpid(pid, nullptr, 0) == -1 && errno == EINTR) {
        }

        ::close(pipeFd[0]);

        cleanupExecutable();

        return fail(
            std::string("Unable to configure diagnostics pipe: ") +
            std::strerror(savedErrno)
        );
    }

    bool childFinished = false;
    bool pipeFinished = false;
    bool timedOut = false;
    bool monitoringError = false;

    int childStatus = 0;

    

    char buffer[4096];

    // Read compiler diagnostics.
    // Limit each pass so continuous output cannot prevent timeout checks.
    auto captureDiagnostics = [&]() {

        std::size_t bytesThisPass = 0;
        constexpr std::size_t MAX_BYTES_PER_PASS = 64 * 1024;

        while (bytesThisPass < MAX_BYTES_PER_PASS) {

            ssize_t bytesRead = ::read(
                pipeFd[0],
                buffer,
                sizeof(buffer)
            );

            if (bytesRead > 0) {

                bytesThisPass += static_cast<std::size_t>(bytesRead);

                std::size_t available = 0;

                if (
                    result.diagnostics.size() <
                    config.maxCompilerOutputBytes
                ) {
                    available =
                        config.maxCompilerOutputBytes -
                        result.diagnostics.size();
                }

                std::size_t stored = std::min(
                    static_cast<std::size_t>(bytesRead),
                    available
                );

                result.diagnostics.append(buffer, stored);

                if (stored < static_cast<std::size_t>(bytesRead)) {
                    result.diagnosticsTruncated = true;
                }

                continue;
            }

            if (bytesRead == 0) {
                pipeFinished = true;
                break;
            }

            if (errno == EINTR) {
                continue;
            }

            if (errno == EAGAIN || errno == EWOULDBLOCK) {
                break;
            }

            int savedErrno = errno;

            result.errorMessage =
                std::string("Diagnostic read failed: ") +
                std::strerror(savedErrno);

            monitoringError = true;
            pipeFinished = true;

            break;
        }
    };

    // Monitor compiler process.
    while (!childFinished || !pipeFinished) {

        captureDiagnostics();

        // Check child process.
        if (!childFinished) {

            pid_t waited = ::waitpid(
                pid,
                &childStatus,
                WNOHANG
            );

            if (waited == pid) {
                childFinished = true;

            } else if (waited == -1 && errno != EINTR) {

                int savedErrno = errno;

                monitoringError = true;

                result.errorMessage =
                    std::string("Unable to monitor compiler process: ") +
                    std::strerror(savedErrno);

                ::kill(-pid, SIGKILL);
                ::kill(pid, SIGKILL);

                if (savedErrno != ECHILD) {
                    while (
                        ::waitpid(pid, &childStatus, 0) == -1 &&
                        errno == EINTR
                    ) {
                    }
                }

                childFinished = true;
            }
        }

        // Check timeout.
        if (
            !timedOut &&
            std::chrono::steady_clock::now() >= deadline &&
            (!childFinished || !pipeFinished)
        ) {
            timedOut = true;

            // Kill the entire compiler process group.
            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            if (!childFinished) {

                while (
                    ::waitpid(pid, &childStatus, 0) == -1 &&
                    errno == EINTR
                ) {
                }

                childFinished = true;
            }
	    captureDiagnostics();
            break;
        }

        if (childFinished && pipeFinished) {
            break;
        }

        // Wait for more diagnostic output.
        struct pollfd descriptor;

        descriptor.fd = pipeFd[0];
        descriptor.events = POLLIN | POLLHUP;
        descriptor.revents = 0;

        int pollResult = ::poll(
            &descriptor,
            1,
            10
        );

        if (pollResult == -1 && errno != EINTR) {

            int savedErrno = errno;

            monitoringError = true;

            result.errorMessage =
                std::string("Compiler monitoring failed: ") +
                std::strerror(savedErrno);

            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            if (!childFinished) {

                while (
                    ::waitpid(pid, &childStatus, 0) == -1 &&
                    errno == EINTR
                ) {
                }

                childFinished = true;
            }

            // Stop monitoring the broken pipe.
            pipeFinished = true;
        }
    }

    ::close(pipeFd[0]);

    // Handle monitoring failure.
    if (monitoringError) {
        cleanupExecutable();

        result.status = CompilationStatus::INTERNAL_ERROR;
        return finish();
    }

    // Handle timeout.
    if (timedOut) {
        cleanupExecutable();

        result.status = CompilationStatus::TIMEOUT;
        result.errorMessage = "Compilation timed out.";

        return finish();
    }

    // Handle compiler launch failure.
    // The monitoring loop above has already reaped the child.
    if (receivedBytes == sizeof(childExecError)) {

        cleanupExecutable();

        result.status = CompilationStatus::INTERNAL_ERROR;

        result.errorMessage =
            std::string("Compiler invocation failed: ") +
            std::strerror(childExecError);

        return finish();
    }

    // Interpret compiler exit status.
    if (WIFEXITED(childStatus)) {

        int exitCode = WEXITSTATUS(childStatus);

        result.exitCode = exitCode;

        // Compilation error.
        if (exitCode != 0) {

            cleanupExecutable();

            result.status = CompilationStatus::COMPILE_ERROR;

            return finish();
        }

        // Verify executable.
        ec.clear();

        if (!fs::is_regular_file(executable, ec) || ec) {

            cleanupExecutable();

            result.status = CompilationStatus::INTERNAL_ERROR;
            result.errorMessage =
                "Compiler succeeded but executable was not generated.";

            return finish();
        }

        // Verify executable permission.
        if (::access(executable.c_str(), X_OK) != 0) {

            cleanupExecutable();

            result.status = CompilationStatus::INTERNAL_ERROR;
            result.errorMessage =
                "Generated executable is not executable.";

            return finish();
        }

        result.status = CompilationStatus::SUCCESS;

    } else if (WIFSIGNALED(childStatus)) {

        cleanupExecutable();

        result.terminationSignal = WTERMSIG(childStatus);

        result.status = CompilationStatus::INTERNAL_ERROR;
        result.errorMessage =
            "Compiler terminated unexpectedly.";

    } else {

        cleanupExecutable();

        result.status = CompilationStatus::INTERNAL_ERROR;
        result.errorMessage =
            "Unknown compiler termination status.";
    }

    return finish();
}

} // namespace judgebox
