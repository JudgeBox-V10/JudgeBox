#include "daemon.hpp"

namespace judgebox {

    JudgeDaemon::JudgeDaemon(
        const JudgeConfig& configuration
    )
        : config(configuration),
          queue(configuration.maxQueueSize)
    {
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
    }

}
