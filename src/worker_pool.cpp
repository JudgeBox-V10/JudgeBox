#include "worker_pool.hpp"

#include <unistd.h>
#include <sys/wait.h>
#include <fcntl.h>
#include <signal.h>
#include <cerrno>
#include <cstring>
#include <poll.h>
#include <chrono>
#include <thread>

namespace judgebox {

    // Close a descriptor and mark it unavailable.
    static void closeFd(int& fd)
    {
        if (fd >= 0) {
            close(fd);
            fd = -1;
        }
    }

    static void closeWorkerFds(WorkerInfo& worker)
    {
        closeFd(worker.jobWriteFd);
        closeFd(worker.resultReadFd);
    }

    // Temporary worker loop.
    // Full job processing will be integrated with TECH-10.
    static void workerLoop(int jobFd, int resultFd)
    {
        struct pollfd descriptor {};

        descriptor.fd = jobFd;
        descriptor.events = POLLIN;

        while (true) {

            int ready = poll(&descriptor, 1, -1);

            if (ready == -1) {

                if (errno == EINTR)
                    continue;

                break;
            }

            if (descriptor.revents & POLLIN) {

                // IPC implementation is not available yet.
                // Reject unexpected data rather than discard jobs.
                close(jobFd);
                close(resultFd);
                _exit(2);
            }

            if (descriptor.revents &
                (POLLHUP | POLLERR | POLLNVAL))
                break;
        }

        close(jobFd);
        close(resultFd);

        _exit(0);
    }

    bool WorkerPool::start(
        const JudgeConfig& config,
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (!workers.empty()) {
            errorMessage = "Worker pool already initialized";
            return false;
        }

        if (config.workerCount < 1 ||
            config.workerCount > 8) {

            errorMessage = "Worker count must be between 1 and 8";
            return false;
        }

        workers.reserve(config.workerCount);

        auto startupFailure = [&](const std::string& message) {

            errorMessage = message;

            std::string cleanupError;

            if (!shutdown(cleanupError))
                errorMessage += "; " + cleanupError;

            return false;
        };

        for (int i = 0; i < config.workerCount; i++) {

            int jobPipe[2] = {-1, -1};
            int resultPipe[2] = {-1, -1};

            // Daemon -> worker
            if (pipe2(jobPipe, O_CLOEXEC) == -1) {

                return startupFailure(
                    std::string("Job pipe: ") +
                    std::strerror(errno)
                );
            }

            // Worker -> daemon
            if (pipe2(resultPipe, O_CLOEXEC) == -1) {

                std::string message = std::strerror(errno);

                closeFd(jobPipe[0]);
                closeFd(jobPipe[1]);

                return startupFailure(message);
            }

            pid_t pid = fork();

            if (pid == -1) {

                std::string message = std::strerror(errno);

                closeFd(jobPipe[0]);
                closeFd(jobPipe[1]);
                closeFd(resultPipe[0]);
                closeFd(resultPipe[1]);

                return startupFailure(message);
            }

            if (pid == 0) {

                // Close descriptors inherited from
                // previously created workers.
                for (auto& worker : workers)
                    closeWorkerFds(worker);

                // Close daemon-owned pipe ends.
                closeFd(jobPipe[1]);
                closeFd(resultPipe[0]);

                workerLoop(
                    jobPipe[0],
                    resultPipe[1]
                );

                _exit(1);
            }

            // Daemon closes worker-owned pipe ends.
            closeFd(jobPipe[0]);
            closeFd(resultPipe[1]);

            WorkerInfo worker;

            worker.id = i + 1;
            worker.pid = pid;
            worker.status = WorkerStatus::IDLE;

            worker.jobWriteFd = jobPipe[1];
            worker.resultReadFd = resultPipe[0];

            workers.push_back(worker);
        }

        return true;
    }

    WorkerInfo* WorkerPool::findIdleWorker()
    {
        for (auto& worker : workers) {

            if (worker.status == WorkerStatus::IDLE)
                return &worker;
        }

        return nullptr;
    }

    WorkerInfo* WorkerPool::findWorker(int workerId)
    {
        for (auto& worker : workers) {

            if (worker.id == workerId)
                return &worker;
        }

        return nullptr;
    }

    const std::vector<WorkerInfo>&
    WorkerPool::getWorkers() const
    {
        return workers;
    }

    bool WorkerPool::checkWorkers(
        std::string& errorMessage)
    {
        errorMessage.clear();

        bool healthy = true;

        for (auto& worker : workers) {

            if (worker.pid <= 0)
                continue;

            int status = 0;
            pid_t result;

            do {
                result = waitpid(
                    worker.pid,
                    &status,
                    WNOHANG
                );
            } while (result == -1 && errno == EINTR);

            if (result == 0)
                continue;

            if (result == worker.pid ||
                (result == -1 && errno == ECHILD)) {

                worker.status = WorkerStatus::STOPPED;
                worker.pid = -1;

                closeWorkerFds(worker);

                // Preserve currentJobId so the daemon
                // can resolve any interrupted job.

                errorMessage +=
                    "Worker " +
                    std::to_string(worker.id) +
                    " stopped; ";

                healthy = false;
            }
            else if (result == -1) {

                errorMessage +=
                    std::string("waitpid: ") +
                    std::strerror(errno) + "; ";

                healthy = false;
            }
        }

        return healthy;
    }

    bool WorkerPool::shutdown(
        std::string& errorMessage)
    {
        errorMessage.clear();

        bool success = true;

        // Closing the job pipe signals EOF to workers.
        for (auto& worker : workers)
            closeFd(worker.jobWriteFd);

        for (auto& worker : workers) {

            if (worker.pid <= 0) {
                closeWorkerFds(worker);
                continue;
            }

            auto start =
                std::chrono::steady_clock::now();

            int status = 0;
            bool finished = false;

            // Allow graceful termination for one second.
            while (true) {

                pid_t result = waitpid(
                    worker.pid,
                    &status,
                    WNOHANG
                );

                if (result == worker.pid ||
                    (result == -1 && errno == ECHILD)) {

                    finished = true;
                    break;
                }

                if (result == -1 && errno != EINTR)
                    break;

                if (std::chrono::steady_clock::now() -
                    start >= std::chrono::seconds(1))
                    break;

                std::this_thread::sleep_for(
                    std::chrono::milliseconds(10)
                );
            }

            // Force termination if graceful shutdown fails.
            if (!finished) {

                if (kill(worker.pid, SIGKILL) == -1 &&
                    errno != ESRCH) {

                    errorMessage +=
                        "Worker termination failed; ";

                    success = false;
                    continue;
                }

                pid_t result;

                do {
                    result = waitpid(
                        worker.pid,
                        &status,
                        0
                    );
                } while (result == -1 && errno == EINTR);

                finished =
                    result == worker.pid ||
                    (result == -1 && errno == ECHILD);
            }

            if (!finished) {

                errorMessage +=
                    "Worker reaping failed; ";

                success = false;
                continue;
            }

            worker.pid = -1;
            worker.status = WorkerStatus::STOPPED;

            closeWorkerFds(worker);
        }

        if (success)
            workers.clear();

        return success;
    }

    WorkerPool::~WorkerPool()
    {
        std::string error;
        shutdown(error);
    }

}
