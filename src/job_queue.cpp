#include "job_queue.hpp"
#include "job.hpp"

#include <utility>

namespace judgebox {

// The basic FIFO operations follow Fatima's job_queue.cpp from PR #59.
JobQueue::JobQueue(std::size_t maxCapacity)
    : config(), capacity(maxCapacity) {}

JobQueue::JobQueue(const JudgeConfig& configuration)
    : config(configuration),
      capacity(configuration.maxQueueSize > 0
               ? static_cast<std::size_t>(configuration.maxQueueSize) : 0) {}

bool JobQueue::enqueue(const Job& job, std::string& errorMessage) {
    errorMessage.clear();
    if (closed) {
        errorMessage = "Job queue is closed for shutdown.";
        return false;
    }
    if (job.status != JobStatus::QUEUED) {
        errorMessage = "Only queued submissions can enter the waiting queue.";
        return false;
    }
    if (activeIds.count(job.id) != 0) {
        errorMessage = "Duplicate active submission ID: " + job.id;
        return false;
    }
    if (full()) {
        errorMessage = "Job queue is full.";
        return false;
    }
    if (!validateJob(job, config, errorMessage))
        return false;

    // Roll back the ID reservation if copying the Job into the queue fails.
    auto inserted = activeIds.emplace(job.id, ActiveState::Waiting);
    try {
        jobs.push(job);
    } catch (...) {
        activeIds.erase(inserted.first);
        throw;
    }
    return true;
}

void JobQueue::removeFront() {
    // Invariant: every waiting job is represented in activeIds.
    activeIds.at(jobs.front().id) = ActiveState::Dispatched;
    jobs.pop();
}

std::optional<Job> JobQueue::dequeue() {
    if (empty())
        return std::nullopt;

    Job job = jobs.front();
    removeFront();
    return job;
}

const Job* JobQueue::front() const {
    return empty() ? nullptr : &jobs.front();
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

bool JobQueue::isClosed() const {
    return closed;
}

bool JobQueue::confirmDispatch(const std::string& jobId, std::string& errorMessage) {
    errorMessage.clear();
    if (empty() || jobs.front().id != jobId) {
        errorMessage = "Dispatch confirmation does not match the queue front.";
        return false;
    }
    removeFront();
    return true;
}

bool JobQueue::releaseDispatched(const std::string& jobId, std::string& errorMessage) {
    errorMessage.clear();
    auto found = activeIds.find(jobId);
    if (found == activeIds.end() || found->second != ActiveState::Dispatched) {
        errorMessage = "Submission is not an active dispatched job: " + jobId;
        return false;
    }
    activeIds.erase(found);
    return true;
}

std::vector<Job> JobQueue::cancelPending() {
    std::vector<Job> cancelled;
    cancelled.reserve(jobs.size());
    closed = true;
    while (!jobs.empty()) {
        activeIds.erase(jobs.front().id);
        jobs.front().status = JobStatus::FAILED;
        cancelled.push_back(std::move(jobs.front()));
        jobs.pop();
    }
    return cancelled;
}

void JobQueue::clear() {
    while (!jobs.empty()) {
        activeIds.erase(jobs.front().id);
        jobs.pop();
    }
}

} // namespace judgebox
