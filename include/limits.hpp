#ifndef JUDGEBOX_LIMITS_HPP
#define JUDGEBOX_LIMITS_HPP

#include "types.hpp"

namespace judgebox {

    // Check whether resource limits are valid
    bool validateLimits(
        const ResourceLimits& limits,
        std::string& errorMessage
    );

    // Apply resource limits to the current process
    bool applyLimits(
        const ResourceLimits& limits,
        std::string& errorMessage
    );

}

#endif
