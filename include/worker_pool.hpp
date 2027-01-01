#ifndef JUDGEBOX_WORKER_POOL_HPP
#define JUDGEBOX_WORKER_POOL_HPP

#include <vector>
#include <memory>
#include <functional>
#include "cleanup.hpp"
#include "worker_ipc.hpp"
#include "types.hpp"

namespace judgebox {

    class WorkerPool {

    private:

        std::vector<WorkerInfo> workers;
        std::vector<std::unique_ptr<ManagedChild>> children;
        std::vector<IPCBuffer> incoming;
        std::vector<EvaluationResult> shutdownResults;
        bool closing = false;

    public:

        WorkerPool() = default;

        WorkerPool(const WorkerPool&) = delete;

        WorkerPool& operator=(
            const WorkerPool&
        ) = delete;

        bool start(
            const JudgeConfig& config,
            std::string& errorMessage
        );

        void beginShutdown();
        void retireWorker(int id);

        bool acceptingJobs() const { return !closing && !workers.empty(); }

        WorkerInfo* findIdleWorker();

        WorkerInfo* findWorker(int workerId);

        const std::vector<WorkerInfo>&
        getWorkers() const;

        bool checkWorkers(
            std::string& errorMessage
        );

        bool shutdown(
            std::string& errorMessage
        );

        // Nonblocking result reception; dispatcher owns assignment state.
        using ProgressHandler = std::function<bool(const std::string&, JobStatus, std::string&)>;
        IPCStatus receiveResult(int workerId, EvaluationResult& result, std::string& errorMessage,
                                const ProgressHandler& onProgress = {});

        // Finish active controlled jobs, drain results, then reap workers.
        // On deadline retain live workers so the caller can retry safely.
        bool shutdown(std::string& errorMessage, std::uint64_t timeoutMs);
        std::vector<EvaluationResult> takeShutdownResults();

        ~WorkerPool();
    };

}

#endif
