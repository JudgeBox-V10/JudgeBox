#include "daemon.hpp"
#include "config.hpp"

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
        if (queue.isClosed()) {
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

    void JudgeDaemon::requestShutdown()
    {
        running = false;

        // Called on the daemon event loop, not directly from a signal handler.
        // Resolve a partially transmitted job before cancelling waiting jobs.
        // The worker pool must subsequently terminate/reap stopped workers.
        if (const auto pending = dispatcher.pendingWorkerId()) {
            std::string error;
            if (!handleWorkerFailure(*pending, "Dispatch cancelled during shutdown.", error))
                std::cerr << "Shutdown dispatch cleanup: " << error << '\n';
        }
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
