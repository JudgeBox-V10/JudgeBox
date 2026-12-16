#include "daemon.hpp"

#include <utility>

namespace judgebox {

void JudgeDaemon::recordDispatchResult(EvaluationResult result) {
    auto job = jobs.find(result.jobId);
    if (job != jobs.end())
        job->second.status = result.status;
    const std::string id = result.jobId;
    results.insert_or_assign(id, std::move(result));
}

DispatchStatus JudgeDaemon::dispatchQueuedJobs(std::string& error) {
    // Drain only while successful assignments are possible; yield to the
    // event loop on backpressure, no available worker, or an error.
    while (true) {
        auto result = dispatchNextJob(dispatcher, queue, pool, error);
        if (result.failure)
            recordDispatchResult(std::move(*result.failure));
        if (result.status != DispatchStatus::DISPATCHED)
            return result.status;
        auto job = jobs.find(*result.jobId);
        if (job != jobs.end())
            job->second.status = JobStatus::COMPILING;
    }
}

bool JudgeDaemon::acceptWorkerResult(int workerId, EvaluationResult result,
                                    std::string& error) {
    WorkerInfo* worker = pool.findWorker(workerId);
    if (!worker) {
        error = "Result received from an unknown worker.";
        return false;
    }
    if (!jobs.count(result.jobId) || results.count(result.jobId)) {
        error = "Unknown or already completed submission.";
        return false;
    }
    if (!dispatcher.completeJob(queue, *worker, result, error))
        return false;
    result.workerId = workerId;
    recordDispatchResult(std::move(result));
    return true;
}

bool JudgeDaemon::handleWorkerFailure(int workerId, const std::string& reason,
                                     std::string& error) {
    WorkerInfo* worker = pool.findWorker(workerId);
    if (!worker) {
        error = "Unknown failed worker.";
        return false;
    }
    std::optional<EvaluationResult> failure;
    if (!dispatcher.stopWorker(queue, *worker, reason, failure, error))
        return false;
    if (failure)
        recordDispatchResult(std::move(*failure));
    return true;
}

} // namespace judgebox
