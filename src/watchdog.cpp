#include "watchdog.hpp"

#include <sys/wait.h>
#include <csignal>
#include <sys/resource.h>
#include <cerrno>
#include <cstring>
#include <limits>

namespace judgebox {

    bool applyCpuLimit(
        const ResourceLimits& limits,
        std::string& errorMessage
    )
    {
        errorMessage.clear();

        if (limits.cpuSoftSeconds == 0 ||
            limits.cpuHardSeconds < limits.cpuSoftSeconds ||
            limits.cpuHardSeconds >= RLIM_INFINITY ||
            limits.cpuHardSeconds >
                std::numeric_limits<rlim_t>::max()) {

            errorMessage = "Invalid CPU limits";
            return false;
        }

        struct rlimit cpuLimit {};

        cpuLimit.rlim_cur =
            static_cast<rlim_t>(limits.cpuSoftSeconds);

        cpuLimit.rlim_max =
            static_cast<rlim_t>(limits.cpuHardSeconds);

        if (setrlimit(RLIMIT_CPU, &cpuLimit) == -1) {

            errorMessage =
                std::string("setrlimit failed: ") +
                std::strerror(errno);

            return false;
        }

        return true;
    }

    std::uint64_t elapsedMilliseconds(
        WatchdogClock::time_point start
    )
    {
        auto elapsed = WatchdogClock::now() - start;

        auto milliseconds =
            std::chrono::duration_cast<
                std::chrono::milliseconds
            >(elapsed).count();

        return milliseconds > 0
            ? static_cast<std::uint64_t>(milliseconds)
            : 0;
    }

    bool hasTimedOut(
        WatchdogClock::time_point start,
        std::uint64_t timeoutMs
    )
    {
        return elapsedMilliseconds(start) >= timeoutMs;
    }

    bool isCpuTimeout(int rawStatus)
    {
        return WIFSIGNALED(rawStatus) &&
               WTERMSIG(rawStatus) == SIGXCPU;
    }

}
