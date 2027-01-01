#pragma once

#include <cstddef>
#include <functional>
#include <mutex>
#include <optional>
#include <string>
#include <sys/types.h>
#include <sys/resource.h>
#include <vector>

enum class ReapMode {
    Blocking,
    NonBlocking
};

enum class ReapStatus {
    Reaped,
    StillRunning,
    AlreadyReaped,
    NoChild,
    InvalidPid,
    Error
};

// One record per child. Share this record with modules that refer to the child;
// do not let multiple modules independently call waitpid() for it.
struct ManagedChild {
    explicit ManagedChild(pid_t child_pid) : pid(child_pid) {}

    pid_t pid;
    std::mutex mutex;
    bool status_collected = false;
    std::optional<int> raw_wait_status;
    std::optional<struct rusage> usage;
};

struct ReapResult {
    ReapStatus status;
    std::optional<int> raw_wait_status;
    int error_number = 0;
};

// Reaps only child.pid with wait4 (waitpid semantics plus per-child resource usage).
ReapResult reap_child(ManagedChild& child, ReapMode mode);

struct DescriptorError {
    int descriptor;
    int error_number;
};

struct CleanupResources {
    // Put only file descriptors owned by this cleanup request in this list.
    // Successfully attempted descriptors are replaced with -1.
    std::vector<int> owned_descriptors;
    std::mutex mutex;
    bool workspace_cleanup_completed = false;
};

struct ResourceCleanupResult {
    bool succeeded = true;
    std::size_t descriptors_closed = 0;
    std::vector<DescriptorError> errors;
    bool workspace_cleanup_invoked = false;
    bool workspace_cleanup_completed = false;
};

// The callback should clean only the workspace owned by this submission.
// Make it safe to retry if it returns false.
ResourceCleanupResult cleanup_resources(
    CleanupResources& resources,
    const std::function<bool()>& workspace_cleanup = {}
);

// Enumerate direct children of the calling single-threaded process.
// The caller must still confirm ownership with waitid before signalling.
bool list_direct_children(std::vector<pid_t>& children, std::string& error);
