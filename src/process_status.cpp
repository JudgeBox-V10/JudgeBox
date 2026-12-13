#include "process_status.hpp"

#include <sys/wait.h>

ProcessInfo interpret_process_status(std::optional<int> status) {
    if (!status) {
        return {
            ProcessTermination::Unavailable,
            false,
            std::nullopt,
            std::nullopt
        };
    }

    const int raw_status = *status;

    if (WIFEXITED(raw_status)) {
        const int code = WEXITSTATUS(raw_status);
        return {
            ProcessTermination::Exited,
            code == 0,
            code,
            std::nullopt
        };
    }

    if (WIFSIGNALED(raw_status)) {
        return {
            ProcessTermination::Signaled,
            false,
            std::nullopt,
            WTERMSIG(raw_status)
        };
    }

    // For example, the child may have stopped rather than terminated.
    return {
        ProcessTermination::Unknown,
        false,
        std::nullopt,
        std::nullopt
    };
}

namespace judgebox {

    ProcessStatus decodeProcessStatus(int rawStatus) {
        const ProcessInfo info =
            interpret_process_status(rawStatus);

        ProcessStatus result;

        result.exitedNormally =
            info.termination == ProcessTermination::Exited;

        result.terminatedBySignal =
            info.termination == ProcessTermination::Signaled;

        result.exitCode = info.exit_code;
        result.terminationSignal = info.signal_number;

        return result;
    }

}
