#ifndef JUDGEBOX_DAEMON_HPP
#define JUDGEBOX_DAEMON_HPP

#include <unordered_map>
#include "types.hpp"
#include "job_queue.hpp"
#include "worker_pool.hpp"
#include "dispatcher.hpp"

namespace judgebox {

    class JudgeDaemon {

    private:

        JudgeConfig config;

        JobQueue queue;

        WorkerPool pool;
        Dispatcher dispatcher;

        std::unordered_map<std::string, Job> jobs;

        std::unordered_map<
            std::string,
            EvaluationResult
        > results;

        bool running = false;

        // Event-loop hooks: invoke on queued jobs, channel readiness and
        // worker termination respectively.
        DispatchStatus dispatchQueuedJobs(std::string& errorMessage);
        bool acceptWorkerResult(int workerId, EvaluationResult result,
                                std::string& errorMessage);
        bool handleWorkerFailure(int workerId, const std::string& reason,
                                 std::string& errorMessage);
        void recordDispatchResult(EvaluationResult result);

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
