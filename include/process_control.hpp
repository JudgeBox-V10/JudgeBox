#ifndef JUDGEBOX_PROCESS_CONTROL_HPP
#define JUDGEBOX_PROCESS_CONTROL_HPP

#include "types.hpp"

namespace judgebox {

    // Establish a separate process group
    bool createProcessGroup(
        pid_t pid,
        std::string& errorMessage
    );

    // Send a signal to a process group
    bool signalProcessGroup(
        pid_t pgid,
        int signalNumber,
        std::string& errorMessage
    );

    // Forcefully terminate a process group
    bool terminateProcessGroup(
        pid_t pgid,
        std::string& errorMessage
    );

}

#endif
