#include "daemon.hpp"
#include "config.hpp"
#include "signal_handler.hpp"
#include "process_control.hpp"
#include <cerrno>
#include <cstring>
#include <csignal>
#include <fstream>
#include <poll.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <unistd.h>

#include <utility>
#include <iostream>
#include <stdexcept>

namespace judgebox {

    namespace {
    JudgeConfig checkedConfig(const JudgeConfig& configuration) {
        std::string error;
        if (!validateConfig(configuration, error))
            throw std::invalid_argument(error);
        return configuration;
    }
    }

    JudgeDaemon::JudgeDaemon(
        const JudgeConfig& configuration
    )
        : config(checkedConfig(configuration)),
          queue(config)
    {
    }

    bool JudgeDaemon::submitJob(
        Job job,
        std::string& errorMessage
    )
    {
        errorMessage.clear();
        if (!running || shutdownRequested() || queue.isClosed()) {
            errorMessage = "Daemon is shutting down.";
            return false;
        }

        // The registry keeps every admitted ID for the daemon session.
        // Roll back the provisional record if queue validation rejects it.
        if (!statuses.registerJob(job, errorMessage))
            return false;
        try {
            if (!queue.enqueue(job, errorMessage)) {
                statuses.removeUnassigned(job.id);
                return false;
            }
        } catch (...) {
            statuses.removeUnassigned(job.id);
            throw;
        }
        return true;
    }

    std::optional<JobStatus>
    JudgeDaemon::getJobStatus(
        const std::string& jobId
    ) const
    {
        return statuses.getStatus(jobId);
    }

    std::optional<EvaluationResult>
    JudgeDaemon::getResult(
        const std::string& jobId
    ) const
    {
        return statuses.getResult(jobId);
    }

    bool JudgeDaemon::forgetCompletedJob(const std::string& id) {
        return statuses.removeCompleted(id);
    }

    void JudgeDaemon::requestShutdown()
    {
        running = false;
        if (queue.isClosed()) return;

        // Called on the daemon event loop, not directly from a signal handler.
        // Resolve a partially transmitted job before cancelling waiting jobs.
        // The worker pool must subsequently terminate/reap stopped workers.
        if (const auto pending = dispatcher.pendingWorkerId()) {
            std::string error;
            if (!handleWorkerFailure(*pending, "Dispatch cancelled during shutdown.", error))
                std::cerr << "Shutdown dispatch cleanup: " << error << '\n';
        }
        pool.beginShutdown();
        for (const auto& cancelled : queue.cancelPending()) {
            EvaluationResult result;
            result.jobId = cancelled.id;
            result.status = JobStatus::FAILED;
            result.verdict = Verdict::IE;
            result.message = "Submission cancelled before dispatch during shutdown.";
            std::string error;
            if (!recordDispatchResult(std::move(result), error))
                std::cerr << "Shutdown status cleanup: " << error << '\n';
        }
    }

}

namespace judgebox {

JudgeDaemon::~JudgeDaemon() {
    std::string error;
    if (initialized || signalsInstalled || previousSubreaper >= 0)
        shutdown(error);
}

bool JudgeDaemon::shutdownRequested() const {
    return !running || judgebox::isShutdownRequested();
}

bool JudgeDaemon::initialize(std::string& error) {
    if (initialized || queue.isClosed()) {
        error = "Daemon cannot be initialized again.";
        return false;
    }
    // A failed worker's orphaned descendants are adopted by this daemon.
    if (::prctl(PR_GET_CHILD_SUBREAPER, &previousSubreaper) < 0 ||
        ::prctl(PR_SET_CHILD_SUBREAPER, 1) < 0) {
        error = std::string("Subreaper setup: ") + std::strerror(errno);
        return false;
    }
    resetShutdownRequest();
    if (!installSignalHandlers(error)) return false;
    signalsInstalled = true;
    if (!pool.start(config, error)) return false;
    initialized = true;
    return true;
}

bool JudgeDaemon::reapAdopted(bool& remaining, std::string& error) {
    remaining = false;
    // The daemon is a single-threaded process owning only pool workers and
    // adopted evaluation descendants. Never signal an unverified PID.
    std::vector<pid_t> children;
    if (!list_direct_children(children,error)) return false;
    for (pid_t pid : children) {
        bool worker = false;
        for (const auto& w : pool.getWorkers())
            if (w.pid == pid) worker = true;
        if (worker || pid <= 1) continue;
        siginfo_t info{};
        int rc;
        do { rc = ::waitid(P_PID, pid, &info, WEXITED | WNOHANG | WNOWAIT); }
        while (rc < 0 && errno == EINTR);
        if (rc < 0) {
            if (errno == ECHILD) continue;
            error = std::string("Inspect adopted child: ") + std::strerror(errno);
            return false;
        }
        remaining = true;
        if (info.si_pid == pid) {
            ManagedChild child(pid);
            auto reaped = reap_child(child, ReapMode::NonBlocking);
            if (reaped.status != ReapStatus::Reaped) {
                error = "Could not reap adopted evaluation child.";
                return false;
            }
        } else {
            // No group-wide signal based on a stale or borrowed PID.
            if (::getpgid(pid) == pid) {
                std::string detail;
                if (!terminateProcessGroup(pid, detail) && errno != ESRCH) {
                    error = detail; return false;
                }
            }
            if (::kill(pid, SIGKILL) < 0 && errno != ESRCH) {
                error = std::string("Terminate adopted child: ") + std::strerror(errno);
                return false;
            }
        }
    }
    return true;
}

bool JudgeDaemon::serviceWorkers(std::string& error) {
    error.clear();
    // Drain channels even after a worker exits: a valid final frame can
    // remain buffered. One bounded read per worker per event step.
    std::string detail;
    pool.checkWorkers(detail);
    for (const auto& snapshot : pool.getWorkers()) {
        auto* w = pool.findWorker(snapshot.id);
        if (w->resultReadFd >= 0) {
            EvaluationResult result;
            // Progress may remain buffered when a worker exits. Reconcile its
            // assignment before validating that progress or final result.
            const bool exited = w->pid <= 0;
            if (exited && w->currentJobId && dispatcher.pendingWorkerId() != w->id)
                w->status = WorkerStatus::BUSY;
            auto received = pool.receiveResult(w->id, result, detail,
                [&](const std::string& id, JobStatus stage, std::string& err) {
                    return acceptWorkerProgress(w->id, id, stage, err);
                });
            if (exited && received != IPCStatus::SUCCESS) w->status = WorkerStatus::STOPPED;
            if (received == IPCStatus::SUCCESS) {
                const bool exited = w->pid <= 0;
                if (exited && w->currentJobId &&
                    dispatcher.pendingWorkerId() != w->id)
                    w->status = WorkerStatus::BUSY; // reconcile buffered final result
                if (!acceptWorkerResult(w->id, std::move(result), detail)) {
                    if (!handleWorkerFailure(w->id, detail, error)) return false;
                    pool.retireWorker(w->id);
                }
                if (exited) w->status = WorkerStatus::STOPPED;
            } else if (received == IPCStatus::ERROR || received == IPCStatus::CLOSED) {
                if (!handleWorkerFailure(w->id,
                    detail.empty() ? "Worker result channel closed before completion." : detail, error))
                    return false;
                pool.retireWorker(w->id);
            }
        } else if (w->status == WorkerStatus::STOPPED && w->currentJobId) {
            if (!handleWorkerFailure(w->id, "Worker stopped unexpectedly.", error))
                return false;
        }
        if (w->status == WorkerStatus::STOPPED && !w->currentJobId &&
            w->pid > 0 && w->jobWriteFd >= 0)
            pool.retireWorker(w->id);
    }
    bool remaining;
    return reapAdopted(remaining, error);
}

bool JudgeDaemon::processEvents(std::string& error) {
    if (judgebox::isShutdownRequested()) requestShutdown();
    if (!serviceWorkers(error)) return false;
    if (!running) return true;
    // Failed channels are quarantined; continue healthy workers.
    const auto status = dispatchQueuedJobs(error);
    if (status == DispatchStatus::ERROR) {
        for (const auto& w : pool.getWorkers())
            if (w.status == WorkerStatus::STOPPED) pool.retireWorker(w.id);
        if (!error.empty()) std::cerr << "Dispatch: " << error << '\n';
    }
    bool available = false;
    for (const auto& w : pool.getWorkers())
        if (w.status != WorkerStatus::STOPPED && w.pid > 0) available = true;
    if (!available) requestShutdown();
    error.clear();
    return true;
}

bool JudgeDaemon::shutdown(std::string& error) {
    requestShutdown();
    bool ok = true;
    std::string detail;
    // Allow accepted jobs to finish under their existing compile/execution
    // deadlines. Drain IPC while waiting, so large results cannot deadlock.
    for (;;) {
        if (!serviceWorkers(detail)) { error = detail; ok = false; }
        bool active = false;
        for (const auto& w : pool.getWorkers())
            if (w.pid > 0 || w.resultReadFd >= 0) active = true;
        bool adopted = false;
        if (!reapAdopted(adopted, detail)) { error = detail; ok = false; break; }
        if (!active && !adopted) break;
        ::poll(nullptr, 0, 10);
    }
    if (!pool.shutdown(detail, 0)) { error += detail; ok = false; }
    if (signalsInstalled) {
        if (!restoreSignalHandlers(detail)) { error += detail; ok = false; }
        else signalsInstalled = false;
    }
    if (previousSubreaper >= 0) {
        if (::prctl(PR_SET_CHILD_SUBREAPER, previousSubreaper) < 0) {
            error += "Unable to restore child subreaper setting."; ok = false;
        } else previousSubreaper = -1;
    }
    initialized = false;
    return ok;
}

int JudgeDaemon::run() {
    std::string error;
    if (!startCli(error)) { std::cerr << error << '\n'; return 1; }
    while (running) {
        if (!processEvents(error)) { std::cerr << error << '\n'; shutdown(error); return 1; }
        ::poll(nullptr, 0, 10);
    }
    return shutdown(error) ? 0 : 1;
}

} // namespace judgebox
