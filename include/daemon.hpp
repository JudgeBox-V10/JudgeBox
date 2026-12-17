#ifndef JUDGEBOX_DAEMON_HPP
#define JUDGEBOX_DAEMON_HPP

#include "types.hpp"
#include "job_queue.hpp"
#include "worker_pool.hpp"
#include "dispatcher.hpp"
#include "job_status.hpp"
#include "cli.hpp"

namespace judgebox {

    class JudgeDaemon {

    private:

        JudgeConfig config;

        JobQueue queue;

        WorkerPool pool;
        Dispatcher dispatcher;

        JobStatusRegistry statuses;

        bool running = false;
        bool initialized = false;
        bool signalsInstalled = false;
        int previousSubreaper = -1;
        bool serviceWorkers(std::string& error);
        bool reapAdopted(bool& remaining, std::string& error);

        // Event-loop hooks: invoke on queued jobs, channel readiness and
        // worker termination respectively.
        DispatchStatus dispatchQueuedJobs(std::string& errorMessage);
        bool acceptWorkerResult(int workerId, EvaluationResult result,
                                std::string& errorMessage);
        bool handleWorkerFailure(int workerId, const std::string& reason,
                                 std::string& errorMessage);
        bool recordDispatchResult(EvaluationResult result, std::string& errorMessage);
        // The event loop must call this only for authenticated channel progress.
        bool acceptWorkerProgress(int workerId, const std::string& jobId,
                                  JobStatus status, std::string& errorMessage);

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

        ~JudgeDaemon();
        bool shutdownRequested() const;
        // Used only for socket jobs after the bounded retention window.
        bool forgetCompletedJob(const std::string& id);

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

        // Same-thread terminal adapter. processEvents() must be bounded;
        // the integrated daemon owns worker readiness and IPC.
        bool startCli(std::string& errorMessage);
        bool serviceCli(std::string& errorMessage);
        QueueSnapshot getQueueSnapshot() const;
        std::vector<WorkerInfo> getWorkerSnapshot() const;

        int run();

        void requestShutdown();

        bool shutdown(
            std::string& errorMessage
        );
    };

}

#endif
