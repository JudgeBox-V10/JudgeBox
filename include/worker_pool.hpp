
#ifndef JUDGEBOX_WORKER_POOL_HPP
#define JUDGEBOX_WORKER_POOL_HPP

#include <vector>
#include <thread>
#include <deque>
#include <queue>
#include <mutex>
#include <condition_variable>
#include <string>
#include <algorithm>
#include <utility>

#include "types.hpp"

namespace judgebox {

    EvaluationResult processJob(
        const Job& job,
        const JudgeConfig& config
    );

    class WorkerPool {
    private:
        std::vector<WorkerInfo> workers;
        std::vector<std::thread> threads;

        std::deque<std::pair<int, Job>> taskQueue;
        std::queue<EvaluationResult> resultQueue;

        std::mutex mutex;
        std::condition_variable condition;
        JudgeConfig config;
        bool stopping = false;

        void workerLoop(int workerId);
        friend bool completeJob(
           WorkerPool& pool,
        const EvaluationResult& result,
        std::string& errorMessage
        );
        
    public:
        WorkerPool() = default;

        WorkerPool(const WorkerPool&) = delete;
        WorkerPool& operator=(const WorkerPool&) = delete;

        bool start(
            const JudgeConfig& config,
            std::string& errorMessage
        );

        bool assignJob(
            const Job& job,
            std::string& errorMessage
        );

        bool waitForResult(EvaluationResult& result);

        WorkerInfo* findIdleWorker();
        WorkerInfo* findWorker(int workerId);

        const std::vector<WorkerInfo>& getWorkers() const;

        bool checkWorkers(std::string& errorMessage);
        bool shutdown(std::string& errorMessage);

        ~WorkerPool();
    };
}

#endif
