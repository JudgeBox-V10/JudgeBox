#include "job_status.hpp"
#include <utility>

namespace judgebox {

bool isValidTransition(JobStatus current, JobStatus next) {
    switch (current) {
        case JobStatus::QUEUED:
            return next == JobStatus::COMPILING || next == JobStatus::FAILED;
        case JobStatus::COMPILING:
            return next == JobStatus::RUNNING || next == JobStatus::COMPLETED ||
                   next == JobStatus::FAILED;
        case JobStatus::RUNNING:
            return next == JobStatus::COMPLETED || next == JobStatus::FAILED;
        case JobStatus::COMPLETED:
        case JobStatus::FAILED:
            return false;
    }
    return false;
}

std::string jobStatusToString(JobStatus status) {
    switch (status) {
        case JobStatus::QUEUED: return "QUEUED";
        case JobStatus::COMPILING: return "COMPILING";
        case JobStatus::RUNNING: return "RUNNING";
        case JobStatus::COMPLETED: return "COMPLETED";
        case JobStatus::FAILED: return "FAILED";
    }
    return "UNKNOWN";
}

bool updateJobStatus(Job& job, JobStatus next, std::string& error) {
    error.clear();
    if (!isValidTransition(job.status, next)) {
        error = "Invalid job transition: " + jobStatusToString(job.status) +
                " -> " + jobStatusToString(next);
        return false;
    }
    job.status = next;
    return true;
}

bool JobStatusRegistry::registerJob(const Job& job, std::string& error) {
    error.clear();
    if (job.id.empty() || job.status != JobStatus::QUEUED) {
        error = "A new submission requires an ID and QUEUED status.";
        return false;
    }
    if (!records.emplace(job.id, JobStatusRecord{}).second) {
        error = "Submission already registered: " + job.id;
        return false;
    }
    return true;
}

bool JobStatusRegistry::removeCompleted(const std::string& id) {
    auto it=records.find(id);
    if(it==records.end() || !it->second.result ||
       (it->second.status!=JobStatus::COMPLETED && it->second.status!=JobStatus::FAILED))return false;
    records.erase(it);
    return true;
}

bool JobStatusRegistry::removeUnassigned(const std::string& id) {
    auto it = records.find(id);
    if (it == records.end() || it->second.status != JobStatus::QUEUED ||
        it->second.workerId || it->second.result)
        return false;
    records.erase(it);
    return true;
}

const JobStatusRecord* JobStatusRegistry::find(const std::string& id) const {
    auto it = records.find(id);
    return it == records.end() ? nullptr : &it->second;
}

std::optional<JobStatus> JobStatusRegistry::getStatus(const std::string& id) const {
    const auto* record = find(id);
    return record ? std::optional<JobStatus>(record->status) : std::nullopt;
}

std::optional<EvaluationResult> JobStatusRegistry::getResult(const std::string& id) const {
    const auto* record = find(id);
    return record ? record->result : std::nullopt;
}

bool JobStatusRegistry::markDispatched(const std::string& id, int workerId,
                                       std::string& error) {
    error.clear();
    auto it = records.find(id);
    if (it == records.end() || it->second.status != JobStatus::QUEUED ||
        it->second.workerId || it->second.result || workerId < 0) {
        error = "Invalid or duplicate assignment for submission: " + id;
        return false;
    }
    it->second.workerId = workerId;
    // Assignment is not proof that a compiler has started.
    return true;
}

bool JobStatusRegistry::recordProgress(const std::string& id, int workerId,
                                        JobStatus next, std::string& error) {
    error.clear();
    auto it = records.find(id);
    if (it == records.end() || it->second.workerId != workerId) {
        error = "Progress does not match an assigned submission: " + id;
        return false;
    }
    if ((next != JobStatus::COMPILING && next != JobStatus::RUNNING) ||
        !isValidTransition(it->second.status, next)) {
        error = "Invalid progress transition: " + jobStatusToString(it->second.status) +
                " -> " + jobStatusToString(next);
        return false;
    }
    it->second.status = next;
    return true;
}

bool JobStatusRegistry::validateResult(const EvaluationResult& result,
                                       std::string& error) const {
    error.clear();
    const auto* record = find(result.jobId);
    if (!record || record->result || record->status == JobStatus::COMPLETED ||
        record->status == JobStatus::FAILED) {
        error = "Unknown or already finalized submission: " + result.jobId;
        return false;
    }
    if (record->workerId && record->workerId != result.workerId) {
        error = "Final result does not match the assigned worker.";
        return false;
    }

    if (result.status == JobStatus::FAILED && result.verdict == Verdict::IE) {
        // Internal failures may happen before assignment (including shutdown
        // cancellation or a failed IPC transmission).
        if (isValidTransition(record->status, JobStatus::FAILED))
            return true;
    } else if (result.status == JobStatus::COMPLETED) {
        switch (result.verdict) {
            case Verdict::AC: case Verdict::WA: case Verdict::CE:
            case Verdict::TLE: case Verdict::RE:
                // A matching terminal student verdict proves evaluation
                // finished even when live stage notifications were absent.
                // Treat QUEUED->COMPILING->COMPLETED atomically in that case.
                if (record->workerId &&
                    (isValidTransition(record->status, JobStatus::COMPLETED) ||
                     (record->status == JobStatus::QUEUED &&
                      isValidTransition(JobStatus::QUEUED, JobStatus::COMPILING) &&
                      isValidTransition(JobStatus::COMPILING, JobStatus::COMPLETED))))
                    return true;
                break;
            default: break;
        }
    }
    error = "Invalid terminal status/verdict or final result without an assignment.";
    return false;
}

bool JobStatusRegistry::recordResult(EvaluationResult result, std::string& error) {
    if (!validateResult(result, error))
        return false;
    auto& record = records.at(result.jobId);
    record.result.emplace(std::move(result));
    record.status = record.result->status;
    return true;
}

} // namespace judgebox
