#ifndef JUDGEBOX_PROCESS_STATUS_HPP
#define JUDGEBOX_PROCESS_STATUS_HPP

#include "types.hpp"

namespace judgebox {

    struct ProcessStatus {

        bool exitedNormally = false;

        bool terminatedBySignal = false;

        std::optional<int> exitCode;

        std::optional<int> terminationSignal;
    };

    // Interpret the status collected by waitpid()
    ProcessStatus decodeProcessStatus(
        int rawStatus
    );

}

#endif
