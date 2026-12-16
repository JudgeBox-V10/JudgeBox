#include "dispatcher.hpp"

namespace judgebox {

DispatchOutcome dispatchNextJob(Dispatcher& dispatcher, JobQueue& queue,
                                WorkerPool& pool, std::string& error, std::uint64_t maxFrameBytes) {
    if (!pool.acceptingJobs()) {
        error.clear();
        return {DispatchStatus::SHUTDOWN, std::nullopt, std::nullopt, std::nullopt};
    }
    std::vector<WorkerInfo*> workers;
    for (const auto& record : pool.getWorkers())
        workers.push_back(pool.findWorker(record.id));

    return dispatcher.dispatchNextJob(queue, workers,
        [maxFrameBytes](const WorkerInfo& worker, const Job& job, IPCBuffer& buffer,
           std::string& message) {
            if (worker.jobWriteFd < 0) {
                message = "Worker job channel is unavailable.";
                return IPCStatus::ERROR;
            }
            if (buffer.data.empty()) {
                buffer.maxFrameBytes = maxFrameBytes;
                IPCMessage frame;
                frame.type = MessageType::JOB;
                if (!serializeJob(job, frame.payload, message) ||
                    !encodeMessage(frame, buffer, message))
                    return IPCStatus::ERROR;
            }
            if (buffer.data.size() > maxFrameBytes) {
                message = "Encoded job exceeds maxIpcMessageBytes.";
                return IPCStatus::ERROR;
            }
            return sendMessage(worker.jobWriteFd, buffer, message);
        }, error);
}

} // namespace judgebox
