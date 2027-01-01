#include "cleanup.hpp"

#include <cerrno>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <cstdlib>
#include <climits>
#include <sys/wait.h>
#include <unistd.h>

ReapResult reap_child(ManagedChild& child, ReapMode mode) {
    std::lock_guard<std::mutex> lock(child.mutex);

    // Reject nonpositive PIDs. In particular, never allow pid=-1 to reap
    // another module's child.
    if (child.pid <= 0) {
        return {ReapStatus::InvalidPid, std::nullopt, EINVAL};
    }

    if (child.status_collected) {
        return {
            ReapStatus::AlreadyReaped,
            child.raw_wait_status,
            0
        };
    }

    int status = 0;
    const int options = mode == ReapMode::NonBlocking ? WNOHANG : 0;

    pid_t result;
    struct rusage usage {};
    do {
        result = wait4(child.pid, &status, options, &usage);
    } while (result == -1 && errno == EINTR);

    if (result == child.pid) {
        child.status_collected = true;
        child.raw_wait_status = status;
        child.usage = usage;
        return {ReapStatus::Reaped, status, 0};
    }

    if (result == 0) {
        return {ReapStatus::StillRunning, std::nullopt, 0};
    }

    const int wait_error = errno;
    if (wait_error == ECHILD) {
        return {ReapStatus::NoChild, std::nullopt, wait_error};
    }

    return {ReapStatus::Error, std::nullopt, wait_error};
}

ResourceCleanupResult cleanup_resources(
    CleanupResources& resources,
    const std::function<bool()>& workspace_cleanup
) {
    std::lock_guard<std::mutex> lock(resources.mutex);
    ResourceCleanupResult result;

    for (int& descriptor : resources.owned_descriptors) {
        if (descriptor < 0) {
            continue;
        }

        const int descriptor_to_close = descriptor;

        // Do not retry close() after an error: on Linux, the descriptor may
        // already have been released, and its number could be reused.
        descriptor = -1;

        if (close(descriptor_to_close) == 0) {
            ++result.descriptors_closed;
        } else {
            result.succeeded = false;
            result.errors.push_back(
                {descriptor_to_close, errno}
            );
        }
    }

    if (!resources.workspace_cleanup_completed && workspace_cleanup) {
        result.workspace_cleanup_invoked = true;

        try {
            resources.workspace_cleanup_completed = workspace_cleanup();
        } catch (...) {
            resources.workspace_cleanup_completed = false;
        }

        if (!resources.workspace_cleanup_completed) {
            result.succeeded = false;
        }
    }

    result.workspace_cleanup_completed =
        resources.workspace_cleanup_completed;

    return result;
}

bool list_direct_children(std::vector<pid_t>& children, std::string& error) {
    children.clear();
    error.clear();
    const auto self = ::getpid();
    std::ifstream childrenFile("/proc/self/task/" + std::to_string(self) + "/children");
    if (childrenFile) {
        pid_t pid;
        while (childrenFile >> pid) children.push_back(pid);
        return true;
    }
    // Some Linux environments omit the per-task children file.
    std::error_code ec;
    std::filesystem::directory_iterator it("/proc", ec), end;
    for (; !ec && it != end; it.increment(ec)) {
        const auto name = it->path().filename().string();
        char* tail = nullptr;
        const long value = std::strtol(name.c_str(), &tail, 10);
        if (name.empty() || *tail || value <= 1 || value > INT_MAX) continue;
        std::ifstream stat(it->path() / "stat");
        std::string line;
        if (!std::getline(stat,line)) continue;
        const auto close = line.rfind(')');
        if (close == std::string::npos) continue;
        std::istringstream fields(line.substr(close+1));
        char state; pid_t parent;
        if (fields >> state >> parent && parent == self)
            children.push_back(static_cast<pid_t>(value));
    }
    if (ec) { error = "Cannot enumerate /proc children: " + ec.message(); return false; }
    return true;
}
