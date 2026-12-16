#include "daemon.hpp"

#include <utility>

namespace judgebox {

bool JudgeDaemon::recordDispatchResult(EvaluationResult result, std::string& error) {
    return statuses.recordResult(std::move(result), error);
}

DispatchStatus JudgeDaemon::dispatchQueuedJobs(std::string& error) {
    // Drain only while successful assignments are possible; yield to the
    // event loop on backpressure, no available worker, or an error.
    while (true) {
        auto result = dispatchNextJob(dispatcher, queue, pool, error,
                                      config.maxIpcMessageBytes);
        if (result.failure) {
            std::string statusError;
            if (!recordDispatchResult(std::move(*result.failure), statusError)) {
                error += " Status tracking: " + statusError;
                return DispatchStatus::ERROR;
            }
        }
        if (result.status != DispatchStatus::DISPATCHED)
            return result.status;
        // A successful send confirms assignment only, not compilation.
        if (!statuses.markDispatched(*result.jobId, *result.workerId, error))
            return DispatchStatus::ERROR;
    }
}

bool JudgeDaemon::acceptWorkerProgress(int workerId, const std::string& jobId,
                                       JobStatus status, std::string& error) {
    WorkerInfo* worker = pool.findWorker(workerId);
    if (!worker || worker->status != WorkerStatus::BUSY || worker->currentJobId != jobId ||
        dispatcher.pendingWorkerId() == workerId) {
        error = "Progress does not match a fully dispatched worker assignment.";
        return false;
    }
    return statuses.recordProgress(jobId, workerId, status, error);
}

bool JudgeDaemon::acceptWorkerResult(int workerId, EvaluationResult result,
                                    std::string& error) {
    WorkerInfo* worker = pool.findWorker(workerId);
    if (!worker) {
        error = "Result received from an unknown worker.";
        return false;
    }
    // Do not overwrite an incorrect identity supplied by the worker.
    if (result.workerId && *result.workerId != workerId) {
        error = "Result worker ID does not match its channel.";
        return false;
    }
    result.workerId = workerId;
    // Check the terminal state before the dispatcher releases its active ID.
    if (!statuses.validateResult(result, error) ||
        !dispatcher.completeJob(queue, *worker, result, error))
        return false;
    return recordDispatchResult(std::move(result), error);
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
    return !failure || recordDispatchResult(std::move(*failure), error);
}

} // namespace judgebox
