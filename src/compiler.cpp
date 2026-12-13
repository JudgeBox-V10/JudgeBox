
#include "compiler.hpp"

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

namespace fs = std::filesystem;

namespace judgebox {

CompilationResult compile(
    const Job& job,
    const JudgeConfig& config
) {
    CompilationResult result;

    const auto startTime = std::chrono::steady_clock::now();

    // Calculate compilation duration
    auto finish = [&]() -> CompilationResult {
        result.durationMs =
            std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - startTime
            ).count();

        return result;
    };

    // Handle internal errors
    auto fail = [&](const std::string& message) -> CompilationResult {
        result.status = CompilationStatus::INTERNAL_ERROR;
        result.errorMessage = message;
        return finish();
    };

    // Validate configuration
    if (config.compilerPath.empty()) {
        return fail("Compiler path is empty.");
    }

    if (config.compileTimeoutMs == 0) {
        return fail("Compilation timeout must be greater than zero.");
    }

    // Resolve filesystem paths before changing directories
    std::error_code ec;

    fs::path source = fs::absolute(job.sourcePath, ec);

    if (ec) {
        return fail("Unable to resolve source file path.");
    }

    fs::path workspace = fs::absolute(job.workspacePath, ec);

    if (ec) {
        return fail("Unable to resolve workspace path.");
    }

    // Verify source file
    if (!fs::is_regular_file(source, ec) || ec) {
        return fail("Source file does not exist.");
    }

    // Verify workspace
    ec.clear();

    if (!fs::is_directory(workspace, ec) || ec) {
        return fail("Workspace directory does not exist.");
    }

    // Validate programming language
    if (job.language != "cpp") {
        return fail("Unsupported programming language.");
    }

    // Define executable location
    fs::path executable = workspace / "judgebox_submission";

    result.executablePath = executable.string();

    // Remove executable from previous compilation
    ec.clear();
    fs::remove(executable, ec);

    if (ec) {
        return fail("Unable to remove previous executable.");
    }

    // Create pipe for compiler diagnostics
    int pipeFd[2];

    if (::pipe(pipeFd) == -1) {
        return fail(
            std::string("Pipe creation failed: ") +
            std::strerror(errno)
        );
    }

    // Create compiler process
    pid_t pid = ::fork();

    if (pid == -1) {
        int savedErrno = errno;

        ::close(pipeFd[0]);
        ::close(pipeFd[1]);

        return fail(
            std::string("Fork failed: ") +
            std::strerror(savedErrno)
        );
    }

    // CHILD PROCESS
    if (pid == 0) {

        ::close(pipeFd[0]);

        // Create independent process group
        if (::setpgid(0, 0) == -1) {
            _exit(127);
        }

        // Redirect stdout and stderr
        if (::dup2(pipeFd[1], STDOUT_FILENO) == -1 ||
            ::dup2(pipeFd[1], STDERR_FILENO) == -1) {
            _exit(127);
        }

        ::close(pipeFd[1]);

        // Enter compilation workspace
        if (::chdir(workspace.c_str()) == -1) {
            _exit(127);
        }

        // Prepare compiler arguments
        std::string compiler = config.compilerPath;
        std::string sourceArg = source.string();
        std::string outputArg = executable.string();

        std::vector<char*> arguments = {
            compiler.data(),
            const_cast<char*>("-std=c++17"),
            const_cast<char*>("-O2"),
            const_cast<char*>("-pipe"),
            sourceArg.data(),
            const_cast<char*>("-o"),
            outputArg.data(),
            nullptr
        };

        // Replace child process with compiler
        ::execv(compiler.c_str(), arguments.data());

        _exit(127);
    }

    // PARENT PROCESS

    ::close(pipeFd[1]);

    // Ensure process group exists
    ::setpgid(pid, pid);

    // Configure non-blocking diagnostic reading
    int flags = ::fcntl(pipeFd[0], F_GETFL, 0);

    if (flags == -1 ||
        ::fcntl(pipeFd[0], F_SETFL, flags | O_NONBLOCK) == -1) {

        ::kill(-pid, SIGKILL);
        ::kill(pid, SIGKILL);

        while (::waitpid(pid, nullptr, 0) == -1 &&
               errno == EINTR) {
        }

        ::close(pipeFd[0]);

        return fail("Unable to configure diagnostic pipe.");
    }

    bool childFinished = false;
    bool pipeFinished = false;
    bool timedOut = false;
    bool monitoringError = false;

    int childStatus = 0;

    const auto timeout =
        std::chrono::milliseconds(config.compileTimeoutMs);

    const auto deadline = startTime + timeout;

    char buffer[4096];

    // Read compiler diagnostics
    auto captureDiagnostics = [&]() {

        while (true) {

            ssize_t bytesRead = ::read(
                pipeFd[0],
                buffer,
                sizeof(buffer)
            );

            if (bytesRead > 0) {

                std::size_t available = 0;

                if (result.diagnostics.size() <
                    config.maxCompilerOutputBytes) {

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

            result.errorMessage =
                std::string("Diagnostic read failed: ") +
                std::strerror(errno);

            monitoringError = true;
            pipeFinished = true;

            break;
        }
    };

    // Monitor compiler until process and output pipe finish
    while (!childFinished || !pipeFinished) {

        captureDiagnostics();

        // Check compiler process status
        if (!childFinished) {

            pid_t waited = ::waitpid(
                pid,
                &childStatus,
                WNOHANG
            );

            if (waited == pid) {

                childFinished = true;

            } else if (waited == -1 && errno != EINTR) {

                monitoringError = true;
                result.errorMessage = "Unable to monitor compiler process.";

                ::kill(-pid, SIGKILL);
                ::kill(pid, SIGKILL);

                while (::waitpid(pid, &childStatus, 0) == -1 &&
                       errno == EINTR) {
                }

                childFinished = true;
            }
        }

        // Check compilation timeout
        if (!timedOut &&
            std::chrono::steady_clock::now() >= deadline &&
            (!childFinished || !pipeFinished)) {

            timedOut = true;

            // Terminate entire compiler process group
            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            if (!childFinished) {

                while (::waitpid(pid, &childStatus, 0) == -1 &&
                       errno == EINTR) {
                }

                childFinished = true;
            }
        }

        if (childFinished && pipeFinished) {
            break;
        }

        // Wait briefly for additional output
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

            monitoringError = true;
            result.errorMessage = "Compiler monitoring failed.";

            ::kill(-pid, SIGKILL);
            ::kill(pid, SIGKILL);

            if (!childFinished) {

                while (::waitpid(pid, &childStatus, 0) == -1 &&
                       errno == EINTR) {
                }

                childFinished = true;
            }

            // Attempt to collect remaining diagnostics
            captureDiagnostics();
        }
    }

    ::close(pipeFd[0]);

    // Handle monitoring failure
    if (monitoringError) {
        result.status = CompilationStatus::INTERNAL_ERROR;
        return finish();
    }

    // Handle compilation timeout
    if (timedOut) {
        result.status = CompilationStatus::TIMEOUT;
        result.errorMessage = "Compilation timed out.";

        return finish();
    }

    // Interpret compiler exit status
    if (WIFEXITED(childStatus)) {

        int exitCode = WEXITSTATUS(childStatus);

        result.exitCode = exitCode;

        if (exitCode == 127) {
            result.status = CompilationStatus::INTERNAL_ERROR;
            result.errorMessage =
                "Unable to execute the configured compiler.";

            return finish();
        }

        if (exitCode != 0) {
            result.status = CompilationStatus::COMPILE_ERROR;
            return finish();
        }

        // Verify generated executable
        ec.clear();

        if (!fs::is_regular_file(executable, ec) || ec) {

            result.status = CompilationStatus::INTERNAL_ERROR;
            result.errorMessage =
                "Compiler succeeded but executable was not generated.";

            return finish();
        }

        if (::access(executable.c_str(), X_OK) != 0) {

            result.status = CompilationStatus::INTERNAL_ERROR;
            result.errorMessage =
                "Generated executable is not executable.";

            return finish();
        }

        result.status = CompilationStatus::SUCCESS;

    } else if (WIFSIGNALED(childStatus)) {

        result.terminationSignal = WTERMSIG(childStatus);

        result.status = CompilationStatus::INTERNAL_ERROR;

        result.errorMessage =
            "Compiler terminated unexpectedly.";

    } else {

        result.status = CompilationStatus::INTERNAL_ERROR;

        result.errorMessage =
            "Unknown compiler termination status.";
    }

    return finish();
}

} // namespace judgebox
