#pragma once

#include <optional>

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

// Pass the status collected by waitpid(), or std::nullopt if it is unavailable.
ProcessInfo interpret_process_status(std::optional<int> status);
