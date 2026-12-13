#include "executor.hpp"
#include "pipes.hpp"
#include "io_handler.hpp"
#include "limits.hpp"
#include "watchdog.hpp"
#include "process_control.hpp"
#include "process_status.hpp"
#include "cleanup.hpp"

#include <unistd.h>
#include <sys/wait.h>
#include <fcntl.h>
#include <signal.h>
#include <cerrno>
#include <cstring>
#include <algorithm>
#include <filesystem>

namespace judgebox {

    ExecutionResult execute(
        const Job& job,
        const CompilationResult& compilation,
        const JudgeConfig& config)
    {
        ExecutionResult result;
        std::string error;

        result.status = ExecutionStatus::INTERNAL_ERROR;

        // 1. Validate execution parameters.

        if (compilation.status != CompilationStatus::SUCCESS ||
            compilation.executablePath.empty()) {

            result.errorMessage = "No compiled executable";
            return result;
        }

        if (!validateLimits(job.limits, error)) {
            result.errorMessage = error;
            return result;
        }

        std::error_code pathError;

        std::string executable =
            std::filesystem::absolute(
                compilation.executablePath,
                pathError
            ).string();

        if (pathError) {
            result.errorMessage = pathError.message();
            return result;
        }

        // 2. Create standard I/O pipes.

        PipeSet pipes;

        if (!createPipes(pipes, error)) {
            closePipes(pipes);
            result.errorMessage = error;
            return result;
        }

        // Separate pipe for child setup errors.
        // Automatically closes after successful execve.

        int errorPipe[2];

        if (pipe2(errorPipe, O_CLOEXEC | O_NONBLOCK) == -1) {

            closePipes(pipes);
            result.errorMessage = std::strerror(errno);
            return result;
        }

        auto start = WatchdogClock::now();

        // 3. Create execution child.

        pid_t pid = fork();

        if (pid == -1) {

            result.errorMessage = std::strerror(errno);

            closePipes(pipes);
            close(errorPipe[0]);
            close(errorPipe[1]);

            return result;
        }

        if (pid == 0) {

            close(errorPipe[0]);

            auto childFailure = [&](const std::string& message) {

                // Keep the message small enough for a pipe write.
                std::size_t length =
                    std::min<std::size_t>(message.size(), 512);

                ssize_t written;

                do {
                    written = write(
                        errorPipe[1],
                        message.data(),
                        length
                    );
                } while (written == -1 && errno == EINTR);

                _exit(125);
            };

            // 4. Establish separate process group.

            if (!createProcessGroup(0, error))
                childFailure("Process group: " + error);

            // Restore normal signal behaviour.

            if (signal(SIGPIPE, SIG_DFL) == SIG_ERR ||
                signal(SIGXCPU, SIG_DFL) == SIG_ERR ||
                signal(SIGXFSZ, SIG_DFL) == SIG_ERR) {

                childFailure("Signal initialization failed");
            }

            // 5. Redirect standard input/output/error.

            if (!redirectChildIO(pipes, error))
                childFailure("I/O redirection: " + error);

            // 6. Enter submission workspace.

            if (!job.workspacePath.empty() &&
                chdir(job.workspacePath.c_str()) == -1) {

                childFailure(
                    std::string("chdir: ") +
                    std::strerror(errno)
                );
            }

            // 7. Apply CPU and resource limits.

            if (!applyLimits(job.limits, error))
                childFailure("Resource limits: " + error);

            // 8. Execute compiled program.

            char* argv[] = {
                executable.data(),
                nullptr
            };

            char* envp[] = {
                nullptr
            };

            execve(executable.c_str(), argv, envp);

            // Only reached if execve fails.

            childFailure(
                std::string("execve: ") +
                std::strerror(errno)
            );
        }

        // Parent worker continues here.

        close(errorPipe[1]);

        closeUnusedParentEnds(pipes);

        bool groupReady = createProcessGroup(pid, error);

        // The child may have already created its group
        // and successfully called execve.

        if (!groupReady)
            groupReady = getpgid(pid) == pid;

        int rawStatus = 0;
        bool reaped = false;

        auto terminateChild = [&]() {

            std::string terminationError;

            if (groupReady &&
                terminateProcessGroup(pid, terminationError))
                return true;

            // Fallback for failed group initialization.
            return kill(pid, SIGKILL) == 0 ||
                   errno == ESRCH;
        };

        auto collectChild = [&]() {

            if (reaped)
                return true;

            std::string reapError;

            ReapStatus status = reapChild(
                pid, rawStatus, true, reapError
            );

            reaped = status == ReapStatus::REAPED;

            if (!reaped)
                result.errorMessage = reapError;

            return reaped;
        };

        auto failExecution = [&](const std::string& message) {

            result.status = ExecutionStatus::INTERNAL_ERROR;
            result.errorMessage = message;

            if (!reaped) {

                if (terminateChild())
                    collectChild();
                else
                    result.errorMessage +=
                        "; child termination failed";
            }

            closePipes(pipes);
            close(errorPipe[0]);

            result.wallTimeMs =
                elapsedMilliseconds(start);

            return result;
        };

        if (!groupReady)
            return failExecution("Process group setup failed");

        // 9. Configure non-blocking parent I/O.

        if (!configureParentIO(pipes, error))
            return failExecution(error);

        IOState io;

        bool outputExceeded = false;
        bool terminationRequested = false;

        // Keep polling intervals bounded.

        int pollInterval = static_cast<int>(
            std::max<std::uint64_t>(
                1,
                std::min<std::uint64_t>(
                    config.watchdogIntervalMs, 100
                )
            )
        );

        // 10. Monitor execution.

        while (!reaped) {

            ReapStatus status = reapChild(
                pid, rawStatus, false, error
            );

            if (status == ReapStatus::ERROR)
                return failExecution(error);

            if (status == ReapStatus::REAPED) {
                reaped = true;
                break;
            }

            if (hasTimedOut(start, job.limits.wallTimeMs)) {

                result.wallTimeExceeded = true;
                terminationRequested = true;

                if (!terminateChild())
                    return failExecution(
                        "Timeout termination failed"
                    );

                if (!collectChild())
                    return failExecution(
                        "Child reaping failed"
                    );

                break;
            }

            std::uint64_t elapsed =
                elapsedMilliseconds(start);

            std::uint64_t remaining =
                elapsed < job.limits.wallTimeMs
                ? job.limits.wallTimeMs - elapsed
                : 0;

            int waitMs = static_cast<int>(
                std::min<std::uint64_t>(
                    remaining, pollInterval
                )
            );

            if (!processIO(
                    pipes,
                    job.input,
                    job.limits,
                    io,
                    waitMs,
                    error)) {

                return failExecution(error);
            }

            if (io.stdoutTruncated) {

                outputExceeded = true;
                terminationRequested = true;

                if (!terminateChild())
                    return failExecution(
                        "Output limit termination failed"
                    );

                if (!collectChild())
                    return failExecution(
                        "Child reaping failed"
                    );

                break;
            }
        }

        result.wallTimeMs = elapsedMilliseconds(start);

        // 11. Drain remaining output for a bounded period.

        auto drainStart = WatchdogClock::now();

        while (!isIOComplete(io) &&
               !hasTimedOut(drainStart, 100)) {

            if (!processIO(
                    pipes,
                    job.input,
                    job.limits,
                    io,
                    5,
                    error)) {

                return failExecution(error);
            }
        }

        bool incompleteOutput =
            !io.stdoutClosed || !io.stderrClosed;

        closePipes(pipes);

        // 12. Check whether child setup or execve failed.

        char errorBuffer[513] = {};

        ssize_t bytes;

        do {
            bytes = read(
                errorPipe[0],
                errorBuffer,
                sizeof(errorBuffer) - 1
            );
        } while (bytes == -1 && errno == EINTR);

        int readError = errno;

        close(errorPipe[0]);

        result.stdoutData = std::move(io.stdoutData);
        result.stderrData = std::move(io.stderrData);

        result.stdoutTruncated = io.stdoutTruncated;
        result.stderrTruncated = io.stderrTruncated;

        ProcessStatus process =
            decodeProcessStatus(rawStatus);

        result.exitCode = process.exitCode;
        result.terminationSignal =
            process.terminationSignal;

        result.cpuTimeExceeded =
            isCpuTimeout(rawStatus);

        // 13. Classify execution outcome.

        if (bytes > 0) {

            result.status =
                ExecutionStatus::INTERNAL_ERROR;

            result.errorMessage =
                std::string(errorBuffer, bytes);
        }

        else if (bytes < 0 &&
                 readError != EAGAIN &&
                 readError != EWOULDBLOCK) {

            result.status =
                ExecutionStatus::INTERNAL_ERROR;

            result.errorMessage =
                "Failed to read child setup status";
        }

        else if (result.wallTimeExceeded ||
                 result.cpuTimeExceeded) {

            result.status =
                ExecutionStatus::TIME_LIMIT_EXCEEDED;
        }

        else if (outputExceeded ||
                 result.stdoutTruncated) {

            result.status =
                ExecutionStatus::OUTPUT_LIMIT_EXCEEDED;
        }

        else if (incompleteOutput) {

            result.status =
                ExecutionStatus::INTERNAL_ERROR;

            result.errorMessage =
                "Output pipes did not reach EOF";
        }

        else if (process.exitedNormally &&
                 process.exitCode == 0 &&
                 !terminationRequested) {

            result.status =
                ExecutionStatus::SUCCESS;
        }

        else {

            result.status =
                ExecutionStatus::RUNTIME_ERROR;
        }

        return result;
    }

}
