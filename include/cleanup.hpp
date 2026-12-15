#ifndef JUDGEBOX_CLEANUP_HPP
#define JUDGEBOX_CLEANUP_HPP

#include "types.hpp"

namespace judgebox {

    enum class ReapStatus {
        RUNNING,
        REAPED,
        ERROR
    };

    // Collect the termination status of a child
    ReapStatus reapChild(
        pid_t pid,
        int& rawStatus,
        bool blocking,
        std::string& errorMessage
    );

    // Close a valid file descriptor
    bool closeDescriptor(
        int& fd,
        std::string& errorMessage
    );

}

#endif
