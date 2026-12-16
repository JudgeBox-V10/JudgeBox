#ifndef JUDGEBOX_JOB_HPP
#define JUDGEBOX_JOB_HPP

#include "types.hpp"

namespace judgebox {

    bool validateJob(
        const Job& job,
        const JudgeConfig& config,
        std::string& errorMessage
    );

    std::string generateJobId();

    std::uint64_t currentTimestampMs();

}

#endif
