#ifndef JUDGEBOX_WORKER_POOL_HPP
#define JUDGEBOX_WORKER_POOL_HPP

#include <vector>
#include "types.hpp"
#include <string>
namespace judgebox {

    class WorkerPool {

  private:
        std::vector<WorkerInfo> workers;
        std::vector<EvaluationResult> completedResults;
        std::vector<std::string> failedJobs;

    public:
        const std::vector<std::string>& getFailedJobs() const {
    return failedJobs;
}
        WorkerPool() = default;

        WorkerPool(const WorkerPool&) = delete;

        WorkerPool& operator=(
            const WorkerPool&
        ) = delete;

        bool start(
            const JudgeConfig& config,
            std::string& errorMessage
        );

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

        ~WorkerPool();
    };

}

#endif
