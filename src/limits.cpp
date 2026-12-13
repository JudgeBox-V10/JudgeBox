#include "limits.hpp"
#include "watchdog.hpp"

#include <sys/resource.h>
#include <cerrno>
#include <cstring>
#include <limits>

namespace judgebox {

    static bool validResourceValue(
        std::uint64_t value)
    {
        return value > 0 &&
               value < RLIM_INFINITY &&
               value <= std::numeric_limits<rlim_t>::max();
    }

    bool validateLimits(
        const ResourceLimits& limits,
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (!validResourceValue(limits.cpuSoftSeconds) ||
            !validResourceValue(limits.cpuHardSeconds) ||
            limits.cpuHardSeconds < limits.cpuSoftSeconds) {

            errorMessage = "Invalid CPU limits";
            return false;
        }

        if (!validResourceValue(limits.memoryBytes)) {
            errorMessage = "Invalid memory limit";
            return false;
        }

        if (!validResourceValue(limits.fileSizeBytes)) {
            errorMessage = "Invalid file size limit";
            return false;
        }

        if (!validResourceValue(limits.maxOpenFiles) ||
            limits.maxOpenFiles < 3) {

            errorMessage = "Invalid descriptor limit";
            return false;
        }

        if (limits.wallTimeMs == 0) {
            errorMessage = "Invalid wall-clock limit";
            return false;
        }

        if (limits.maxStdoutBytes == 0 ||
            limits.maxStderrBytes == 0) {

            errorMessage = "Invalid output limits";
            return false;
        }

        return true;
    }

    static bool setResourceLimit(
        int resource,
        std::uint64_t value,
        const std::string& resourceName,
        std::string& errorMessage)
    {
        struct rlimit limit {};

        limit.rlim_cur = static_cast<rlim_t>(value);
        limit.rlim_max = static_cast<rlim_t>(value);

        if (setrlimit(resource, &limit) == -1) {

            errorMessage = resourceName + ": " +
                           std::strerror(errno);

            return false;
        }

        return true;
    }

    bool applyLimits(
        const ResourceLimits& limits,
        std::string& errorMessage)
    {
        if (!validateLimits(limits, errorMessage))
            return false;

        if (!applyCpuLimit(limits, errorMessage))
            return false;

        if (!setResourceLimit(
                RLIMIT_AS,
                limits.memoryBytes,
                "RLIMIT_AS",
                errorMessage))
            return false;

        if (!setResourceLimit(
                RLIMIT_FSIZE,
                limits.fileSizeBytes,
                "RLIMIT_FSIZE",
                errorMessage))
            return false;

        if (!setResourceLimit(
                RLIMIT_NOFILE,
                limits.maxOpenFiles,
                "RLIMIT_NOFILE",
                errorMessage))
            return false;

        return true;
    }

}

