#ifndef JUDGEBOX_JOB_QUEUE_HPP
#define JUDGEBOX_JOB_QUEUE_HPP

#include <queue>
#include <cstddef>
#include <unordered_map>
#include <vector>
#include "types.hpp"

namespace judgebox {

    // Owned exclusively by the daemon's single event loop.
    class JobQueue {
    private:
        enum class ActiveState { Waiting, Dispatched };
        std::queue<Job> jobs;
        std::unordered_map<std::string, ActiveState> activeIds;
        JudgeConfig config;
        std::size_t capacity;
        bool closed = false;

        void removeFront();

    public:
        // Retain the TECH-01 constructor; custom configuration is preferred.
        explicit JobQueue(std::size_t maxCapacity);
        explicit JobQueue(const JudgeConfig& configuration);

        bool enqueue(const Job& job, std::string& errorMessage);

        // Transfers the oldest waiting job to the in-flight set.
        // A dispatched ID remains active until releaseDispatched().
        std::optional<Job> dequeue();

        // Pointer is valid only while the front job remains in the queue.
        const Job* front() const;

        bool empty() const;
        bool full() const;
        std::size_t size() const;
        bool isClosed() const;

        // Use after a successful IPC transmission; leaves the queue unchanged
        // on an unexpected ID. Do not call after a failed or partial send.
        bool confirmDispatch(const std::string& jobId, std::string& errorMessage);
        bool releaseDispatched(const std::string& jobId, std::string& errorMessage);

        // Close admission and return all waiting jobs in arrival order with
        // FAILED status. In-flight jobs remain tracked for worker cleanup.
        std::vector<Job> cancelPending();

        // Legacy reset operation: removes waiting jobs only, does not reopen
        // admission. Use cancelPending() for controlled daemon shutdown.
        void clear();
    };

}

#endif
