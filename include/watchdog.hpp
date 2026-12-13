#ifndef JUDGEBOX_WATCHDOG_HPP
#define JUDGEBOX_WATCHDOG_HPP

#include <chrono>
#include "types.hpp"

namespace judgebox {

    using WatchdogClock = std::chrono::steady_clock;

    bool applyCpuLimit(
        const ResourceLimits& limits,
        std::string& errorMessage
    );

    std::uint64_t elapsedMilliseconds(
        WatchdogClock::time_point start
    );

    bool hasTimedOut(
        WatchdogClock::time_point start,
        std::uint64_t timeoutMs
    );

   bool isCpuTimeout(int rawStatus);
}

#endif
