#include "dispatcher.hpp"
#include <unordered_set>

namespace judgebox {
namespace {
DispatchOutcome outcome(DispatchStatus status) {
    return {status, std::nullopt, std::nullopt, std::nullopt};
}
}

std::optional<int> Dispatcher::pendingWorkerId() const {
    return pending ? std::optional<int>(pending->workerId) : std::nullopt;
}

DispatchOutcome Dispatcher::dispatchNextJob(
    JobQueue& queue, const std::vector<WorkerInfo*>& workers,
    const Sender& send, std::string& error) {
    error.clear();
    if (queue.isClosed())
        return outcome(DispatchStatus::SHUTDOWN);
    if (queue.empty())
        return outcome(DispatchStatus::QUEUE_EMPTY);

    WorkerInfo* selected = nullptr;
    std::unordered_set<int> ids;
    for (auto* worker : workers) {
        if (!worker || !ids.insert(worker->id).second) {
            error = "Invalid or duplicate worker record.";
            return outcome(DispatchStatus::ERROR);
        }
        if (pending) {
            if (worker->id == pending->workerId)
                selected = worker;
        } else if (!selected && worker->pid > 0 &&
                   worker->status == WorkerStatus::IDLE && !worker->currentJobId) {
            selected = worker;
        }
    }
    if (!selected) {
        if (pending) {
            error = "Pending worker record is missing; resolve worker failure first.";
            return outcome(DispatchStatus::ERROR);
        }
        return outcome(DispatchStatus::NO_IDLE_WORKER);
    }

    const Job& job = *queue.front();
    if (!pending) {
        pending.emplace(Pending{selected->id, job.id, {}});
        selected->currentJobId = job.id;
        selected->status = WorkerStatus::BUSY;
    } else if (selected->status != WorkerStatus::BUSY ||
               selected->currentJobId != pending->jobId ||
               job.id != pending->jobId) {
        error = "Pending assignment no longer matches the worker and queue.";
        return outcome(DispatchStatus::ERROR);
    }

    DispatchOutcome result{DispatchStatus::ERROR, selected->id, job.id, std::nullopt};
    const auto status = send(*selected, job, pending->buffer, error);
    if (status == IPCStatus::WOULD_BLOCK) {
        result.status = DispatchStatus::WOULD_BLOCK;
        return result;
    }
    if (status != IPCStatus::SUCCESS) {
        // Do not retry an ambiguous transmission on another worker. Resolve
        // the submission as failed, and permanently quarantine this worker.
        const std::string reason = error.empty() ? "Job IPC transmission failed." : error;
        std::string cleanupError;
        if (!stopWorker(queue, *selected, reason, result.failure, cleanupError))
            error = reason + " " + cleanupError;
        else
            error = reason;
        return result;
    }

    if (!queue.confirmDispatch(job.id, error)) {
        // Impossible under single-event-loop ownership and the Sender contract.
        // Do not permit reuse of a worker that may have received a frame.
        selected->status = WorkerStatus::STOPPED;
        return result;
    }
    pending.reset();
    result.status = DispatchStatus::DISPATCHED;
    return result;
}

bool Dispatcher::completeJob(JobQueue& queue, WorkerInfo& worker,
                             const EvaluationResult& result, std::string& error) {
    error.clear();
    if (worker.status != WorkerStatus::BUSY || !worker.currentJobId ||
        (pending && pending->workerId == worker.id)) {
        error = "Worker has no fully dispatched assignment.";
        return false;
    }
    if (result.jobId != *worker.currentJobId ||
        (result.workerId && *result.workerId != worker.id)) {
        error = "Result does not match the assigned worker or submission.";
        return false;
    }
    if ((result.status != JobStatus::COMPLETED && result.status != JobStatus::FAILED) ||
        result.verdict == Verdict::PENDING) {
        error = "Worker result is not terminal.";
        return false;
    }
    if (!queue.releaseDispatched(result.jobId, error))
        return false;
    worker.currentJobId.reset();
    worker.status = WorkerStatus::IDLE;
    return true;
}

bool Dispatcher::stopWorker(JobQueue& queue, WorkerInfo& worker,
                            const std::string& reason,
                            std::optional<EvaluationResult>& failure, std::string& error) {
    error.clear();
    failure.reset();
    worker.status = WorkerStatus::STOPPED;
    if (!worker.currentJobId)
        return true; // duplicate notification or idle worker exit

    const std::string id = *worker.currentJobId;
    if (pending && pending->workerId == worker.id) {
        // Explicitly resolve the waiting front as failed rather than resend
        // a job that might already have been partially transmitted.
        if (!queue.front() || queue.front()->id != id) {
            error = "Pending failed worker does not match queue front.";
            return false;
        }
        queue.dequeue();
        pending.reset();
    }
    if (!queue.releaseDispatched(id, error))
        return false;
    EvaluationResult result;
    result.jobId = id;
    result.workerId = worker.id;
    result.status = JobStatus::FAILED;
    result.verdict = Verdict::IE;
    result.message = reason.empty() ? "Worker stopped unexpectedly." : reason;
    failure = std::move(result);
    worker.currentJobId.reset();
    return true;
}

} // namespace judgebox
