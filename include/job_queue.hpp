
#ifndef JUDGEBOX_JOB_QUEUE_HPP
#define JUDGEBOX_JOB_QUEUE_HPP

#include <queue>
#include <cstddef>
#include <string>
#include <optional>
#include <mutex>

#include "types.hpp"

namespace judgebox {

class JobQueue {
private:
    std::queue<Job> jobs;
    std::size_t capacity;
    mutable std::mutex mutex;

public:
    explicit JobQueue(std::size_t maxCapacity)
        : capacity(maxCapacity) {}

    JobQueue(const JobQueue&) = delete;
    JobQueue& operator=(const JobQueue&) = delete;

    bool enqueue(const Job& job, std::string& errorMessage) {
        std::lock_guard<std::mutex> lock(mutex);

        if (jobs.size() >= capacity) {
            errorMessage = "Job queue is full.";
            return false;
        }

        jobs.push(job);
        return true;
    }

    std::optional<Job> dequeue() {
        std::lock_guard<std::mutex> lock(mutex);

        if (jobs.empty()) {
            return std::nullopt;
        }

        Job job = jobs.front();
        jobs.pop();
        return job;
    }

    const Job* front() const {
        // Do not use this method concurrently with queue modifications.
        if (jobs.empty()) return nullptr;
        return &jobs.front();
    }

    bool empty() const {
        std::lock_guard<std::mutex> lock(mutex);
        return jobs.empty();
    }

    bool full() const {
        std::lock_guard<std::mutex> lock(mutex);
        return jobs.size() >= capacity;
    }

    std::size_t size() const {
        std::lock_guard<std::mutex> lock(mutex);
        return jobs.size();
    }

    void clear() {
        std::lock_guard<std::mutex> lock(mutex);
        std::queue<Job> emptyQueue;
        jobs.swap(emptyQueue);
    }
};

}

#endif
