#ifndef JUDGEBOX_DAEMON_HPP
#define JUDGEBOX_DAEMON_HPP

#include <unordered_map>
#include "types.hpp"
#include "job_queue.hpp"
#include "worker_pool.hpp"

namespace judgebox {

    class JudgeDaemon {

    private:

        JudgeConfig config;

        JobQueue queue;

        WorkerPool pool;

        std::unordered_map<std::string, Job> jobs;

        std::unordered_map<
            std::string,
            EvaluationResult
        > results;

        bool running = false;

        bool initialize(
            std::string& errorMessage
        );

        bool processEvents(
            std::string& errorMessage
        );

    public:

        explicit JudgeDaemon(
            const JudgeConfig& configuration
        );

        bool submitJob(
            Job job,
            std::string& errorMessage
        );

        std::optional<JobStatus> getJobStatus(
            const std::string& jobId
        ) const;

        std::optional<EvaluationResult> getResult(
            const std::string& jobId
        ) const;

        int run();

        void requestShutdown();

        bool shutdown(
            std::string& errorMessage
        );
    };

}

#endif
