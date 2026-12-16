#ifndef JUDGEBOX_DISPATCHER_HPP
#define JUDGEBOX_DISPATCHER_HPP

#include "job_queue.hpp"
#include "worker_pool.hpp"
#include "worker_ipc.hpp"
#include <functional>

namespace judgebox {

enum class DispatchStatus {
    DISPATCHED, QUEUE_EMPTY, NO_IDLE_WORKER, ERROR, WOULD_BLOCK, SHUTDOWN
};

struct DispatchOutcome {
    DispatchStatus status;
    std::optional<int> workerId;
    std::optional<std::string> jobId;
    std::optional<EvaluationResult> failure;
};

// A daemon-owned dispatcher. One pending frame at a time preserves FIFO even
// when a nonblocking pipe accepts only part of a job message.
class Dispatcher {
public:
    using Sender = std::function<IPCStatus(
        const WorkerInfo&, const Job&, IPCBuffer&, std::string&)>;

    DispatchOutcome dispatchNextJob(
        JobQueue& queue, const std::vector<WorkerInfo*>& workers,
        const Sender& send, std::string& error);

    // The channel's worker ID is supplied by the daemon, not trusted from IPC.
    bool completeJob(JobQueue& queue, WorkerInfo& worker,
                     const EvaluationResult& result, std::string& error);

    // Call before the pool clears the worker's assignment. Stops the worker
    // logically; the pool is responsible for closing channels and reaping it.
    bool stopWorker(JobQueue& queue, WorkerInfo& worker,
                    const std::string& reason,
                    std::optional<EvaluationResult>& failure, std::string& error);

    std::optional<int> pendingWorkerId() const;

private:
    struct Pending {
        int workerId;
        std::string jobId;
        IPCBuffer buffer;
    };
    std::optional<Pending> pending;
};

// Production adapter uses TECH-05's worker records and TECH-10's framed IPC.
// A WOULD_BLOCK response must be retried only on writable-channel readiness.
DispatchOutcome dispatchNextJob(Dispatcher& dispatcher, JobQueue& queue,
                                WorkerPool& pool, std::string& error,
                                std::uint64_t maxFrameBytes = JudgeConfig{}.maxIpcMessageBytes);

} // namespace judgebox
#endif
