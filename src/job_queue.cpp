#include "job_queue.hpp"

namespace judgebox {

JobQueue::JobQueue(std::size_t maxCapacity)
    : capacity(maxCapacity) {}

bool JobQueue::enqueue(
    const Job& job,
    std::string& errorMessage
) {
    if (full()) {
        errorMessage = "Job queue is full";
        return false;
    }

    jobs.push(job);
    errorMessage.clear();
    return true;
}

std::optional<Job> JobQueue::dequeue() {
    if (empty()) {
        return std::nullopt;
    }

    Job job = jobs.front();
    jobs.pop();

    return job;
}

const Job* JobQueue::front() const {
    if (empty()) {
        return nullptr;
    }

    return &jobs.front();
}

bool JobQueue::empty() const {
    return jobs.empty();
}

bool JobQueue::full() const {
    return jobs.size() >= capacity;
}

std::size_t JobQueue::size() const {
    return jobs.size();
}

void JobQueue::clear() {
    while (!jobs.empty()) {
        jobs.pop();
    }
}

}
