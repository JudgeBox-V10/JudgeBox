#ifndef JUDGEBOX_IO_HANDLER_HPP
#define JUDGEBOX_IO_HANDLER_HPP

#include "types.hpp"
#include "pipes.hpp"
#include <cstddef>

namespace judgebox {

    struct IOState {

        std::size_t inputOffset = 0;

        std::string stdoutData;

        std::string stderrData;

        bool stdinClosed = false;

        bool stdoutClosed = false;

        bool stderrClosed = false;

        bool stdoutTruncated = false;

        bool stderrTruncated = false;
    };

    // Enable non-blocking mode
    bool setNonBlocking(
        int fd,
        std::string& errorMessage
    );

    // Configure the parent's pipe ends
    bool configureParentIO(
        PipeSet& pipes,
        std::string& errorMessage
    );

    // Process one bounded I/O iteration
    bool processIO(
        PipeSet& pipes,
        const std::string& input,
        const ResourceLimits& limits,
        IOState& state,
        int pollTimeoutMs,
        std::string& errorMessage
    );

    // Check whether all I/O has finished
    bool isIOComplete(
        const IOState& state
    );

}

#endif
