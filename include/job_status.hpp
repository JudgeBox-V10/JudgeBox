#ifndef JUDGEBOX_JOB_STATUS_HPP
#define JUDGEBOX_JOB_STATUS_HPP

#include "types.hpp"

namespace judgebox {

    bool isValidTransition(
        JobStatus current,
        JobStatus next
    );

    bool updateJobStatus(
        Job& job,
        JobStatus next,
        std::string& errorMessage
    );

    std::string jobStatusToString(
        JobStatus status
    );

}

#endif
