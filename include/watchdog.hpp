#ifndef JUDGEBOX_WATCHDOG_HPP
#define JUDGEBOX_WATCHDOG_HPP

#include <chrono>
#include "types.hpp"

namespace judgebox {

    using WatchdogClock =
        std::chrono::steady_clock;

    // Calculate elapsed time in milliseconds
    std::uint64_t elapsedMilliseconds(
        WatchdogClock::time_point start
    );

    // Check whether the time limit has been reached
    bool hasTimedOut(
        WatchdogClock::time_point start,
        std::uint64_t timeoutMs
    );

}

#endif
