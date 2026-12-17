#ifndef JUDGEBOX_JOB_STATUS_HPP
#define JUDGEBOX_JOB_STATUS_HPP

#include "types.hpp"
#include <unordered_map>

namespace judgebox {

    bool isValidTransition(JobStatus current, JobStatus next);
    bool updateJobStatus(Job& job, JobStatus next, std::string& errorMessage);
    std::string jobStatusToString(JobStatus status);

    struct JobStatusRecord {
        JobStatus status = JobStatus::QUEUED;
        std::optional<int> workerId;
        std::optional<EvaluationResult> result;
    };

    // Owned by the daemon event loop. Separate assignment from confirmed stage.
    class JobStatusRegistry {
    public:
        bool registerJob(const Job& job, std::string& error);
        bool removeUnassigned(const std::string& id);
        bool removeCompleted(const std::string& id);
        bool markDispatched(const std::string& id, int workerId, std::string& error);
        bool recordProgress(const std::string& id, int workerId, JobStatus next,
                            std::string& error);
        bool validateResult(const EvaluationResult& result, std::string& error) const;
        bool recordResult(EvaluationResult result, std::string& error);
        const JobStatusRecord* find(const std::string& id) const;
        std::optional<JobStatus> getStatus(const std::string& id) const;
        std::optional<EvaluationResult> getResult(const std::string& id) const;

    private:
        std::unordered_map<std::string, JobStatusRecord> records;
    };

}

#endif
