#pragma once

#include <optional>
#include "types.hpp"

// TECH-13 process status interpretation
enum class ProcessTermination {
    Unavailable,
    Exited,
    Signaled,
    Unknown
};

struct ProcessInfo {
    ProcessTermination termination;
    bool succeeded;
    std::optional<int> exit_code;
    std::optional<int> signal_number;
};

ProcessInfo interpret_process_status(std::optional<int> status);

// TECH-01 architecture interface
namespace judgebox {

    struct ProcessStatus {
        bool exitedNormally = false;
        bool terminatedBySignal = false;

        std::optional<int> exitCode;
        std::optional<int> terminationSignal;
    };

    ProcessStatus decodeProcessStatus(int rawStatus);

}
