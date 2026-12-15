#ifndef JUDGEBOX_DISPATCHER_HPP
#define JUDGEBOX_DISPATCHER_HPP

#include "job_queue.hpp"
#include "worker_pool.hpp"

namespace judgebox {

    enum class DispatchStatus {
        DISPATCHED,
        QUEUE_EMPTY,
        NO_IDLE_WORKER,
        ERROR
    };

    DispatchStatus dispatchNextJob(
        JobQueue& queue,
        WorkerPool& pool,
        std::string& errorMessage
    );

    bool completeJob(
        WorkerPool& pool,
        const EvaluationResult& result,
        std::string& errorMessage
    );

}

#endif
