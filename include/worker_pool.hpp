#ifndef JUDGEBOX_WORKER_POOL_HPP
#define JUDGEBOX_WORKER_POOL_HPP

#include <vector>
#include "types.hpp"

namespace judgebox {

    class WorkerPool {

    private:

        std::vector<WorkerInfo> workers;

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
