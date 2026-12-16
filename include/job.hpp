#ifndef JUDGEBOX_JOB_HPP
#define JUDGEBOX_JOB_HPP

#include "types.hpp"

namespace judgebox {

    // Use this when building a submission with the daemon's default limits.
    Job makeDefaultJob(const JudgeConfig& config);

    bool validateJob(
        const Job& job,
        const JudgeConfig& config,
        std::string& errorMessage
    );

    // Create a new submission; the daemon assigns its identity.
    // Call this before enqueueing. Never regenerate IDs in workers.
    std::optional<Job> createJob(
        Job submission,
        const JudgeConfig& config,
        std::string& errorMessage
    );

    std::string generateJobId();

    std::uint64_t currentTimestampMs();

}

#endif
