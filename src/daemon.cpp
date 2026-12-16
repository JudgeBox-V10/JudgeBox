#include "daemon.hpp"

#include <utility>
#include <iostream>

namespace judgebox {

    JudgeDaemon::JudgeDaemon(
        const JudgeConfig& configuration
    )
        : config(configuration),
          queue(configuration)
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

        // The daemon retains IDs for the whole session, including completed
        // jobs. A new submission must already have its TECH-19 assigned ID.
        if (jobs.count(job.id) != 0) {
            errorMessage = "Submission ID already exists: " + job.id;
            return false;
        }

        auto inserted = jobs.emplace(job.id, job);
        try {
            if (!queue.enqueue(job, errorMessage)) {
                jobs.erase(inserted.first);
                return false;
            }
        } catch (...) {
            jobs.erase(inserted.first);
            throw;
        }
        return true;
    }

    std::optional<JobStatus>
    JudgeDaemon::getJobStatus(
        const std::string& jobId
    ) const
    {
        auto it = jobs.find(jobId);

        if (it == jobs.end()) {
            return std::nullopt;
        }

        return it->second.status;
    }

    std::optional<EvaluationResult>
    JudgeDaemon::getResult(
        const std::string& jobId
    ) const
    {
        auto it = results.find(jobId);

        if (it == results.end()) {
            return std::nullopt;
        }

        return it->second;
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
            auto found = jobs.find(cancelled.id);
            if (found != jobs.end())
                found->second.status = JobStatus::FAILED;

            EvaluationResult result;
            result.jobId = cancelled.id;
            result.status = JobStatus::FAILED;
            result.verdict = Verdict::IE;
            result.message = "Submission cancelled before dispatch during shutdown.";
            results.insert_or_assign(cancelled.id, std::move(result));
        }
    }

}
