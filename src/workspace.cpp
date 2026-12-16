#include "workspace.hpp"

#include <atomic>
#include <cerrno>
#include <cstring>
#include <dirent.h>
#include <fcntl.h>
#include <filesystem>
#include <mutex>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unordered_map>
#include <unistd.h>
#include <utility>

namespace judgebox {
namespace fs = std::filesystem;
namespace {

class Fd {
public:
    explicit Fd(int fd = -1) : fd(fd) {}
    ~Fd() { if (fd >= 0) ::close(fd); }
    Fd(const Fd&) = delete;
    Fd& operator=(const Fd&) = delete;
    Fd(Fd&& other) noexcept : fd(std::exchange(other.fd, -1)) {}
    Fd& operator=(Fd&& other) noexcept {
        if (this != &other) {
            if (fd >= 0) ::close(fd);
            fd = std::exchange(other.fd, -1);
        }
        return *this;
    }
    int get() const { return fd; }
    explicit operator bool() const { return fd >= 0; }
    bool checkedClose(std::string& error) {
        const int old = std::exchange(fd, -1);
        if (old < 0 || ::close(old) == 0) return true;
        error = "Closing workspace file failed: " + std::string(std::strerror(errno));
        return false;
    }
private:
    int fd;
};

struct Identity {
    dev_t device;
    ino_t inode;
};

struct WorkspaceRecord {
    fs::path root;
    std::string name;
    Identity rootIdentity;
    Identity directoryIdentity;
    pid_t owner;
    std::uint64_t maxSourceBytes;
    bool prepared = false;
    Fd rootLease;
    Fd directoryLease;
};

std::mutex registryMutex;
std::unordered_map<std::string, WorkspaceRecord> registry;
std::atomic<std::uint64_t> nextDirectory{0};

bool fail(std::string& error, const std::string& message) {
    error = message;
    return false;
}
bool systemError(std::string& error, const std::string& description) {
    const int saved = errno;
    return fail(error, description + ": " + std::strerror(saved));
}
Identity identity(const struct stat& info) { return {info.st_dev, info.st_ino}; }
bool matches(const struct stat& info, Identity id) {
    return info.st_dev == id.device && info.st_ino == id.inode;
}

bool validId(const std::string& id) {
    if (id.empty() || id.size() > 96) return false;
    for (unsigned char c : id)
        if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
              (c >= '0' && c <= '9') || c == '-' || c == '_'))
            return false;
    return true;
}

std::optional<fs::path> absoluteRoot(const std::string& value, std::string& error) {
    if (value.empty() || value.find('\0') != std::string::npos) {
        fail(error, "Invalid workspace root.");
        return std::nullopt;
    }
    fs::path path(value);
    for (const auto& part : path) {
        if (part == "..") {
            fail(error, "Parent traversal is not allowed in the workspace root.");
            return std::nullopt;
        }
    }
    std::error_code ec;
    auto absolute = fs::absolute(path, ec).lexically_normal();
    if (ec || absolute == absolute.root_path()) {
        fail(error, "Invalid or unavailable workspace root.");
        return std::nullopt;
    }
    // Ignore a trailing separator consistently.
    while (absolute.filename().empty() && absolute != absolute.root_path())
        absolute = absolute.parent_path();
    return absolute;
}

// Open each component without following symbolic links. All later file
// operations are anchored to these directory descriptors instead of paths.
Fd openRoot(const fs::path& root, bool create, std::string& error) {
    Fd current(::open("/", O_RDONLY | O_DIRECTORY | O_CLOEXEC));
    if (!current) {
        systemError(error, "Cannot open filesystem root");
        return Fd{};
    }
    for (const auto& component : root.relative_path()) {
        const std::string name = component.string();
        if (name.empty() || name == ".") continue;
        Fd next(::openat(current.get(), name.c_str(),
                        O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
        if (!next && errno == ENOENT && create) {
            if (::mkdirat(current.get(), name.c_str(), 0700) < 0 && errno != EEXIST) {
                systemError(error, "Cannot create workspace root component " + name);
                return Fd{};
            }
            next = Fd(::openat(current.get(), name.c_str(),
                              O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
        }
        if (!next) {
            systemError(error, "Cannot open workspace root component " + name);
            return Fd{};
        }
        current = std::move(next);
    }
    struct stat info {};
    if (::fstat(current.get(), &info) < 0) {
        systemError(error, "Cannot inspect workspace root");
        return Fd{};
    }
    if (info.st_uid != ::geteuid() || (info.st_mode & 0022)) {
        fail(error, "Workspace root must be owned by the effective user and not writable by others.");
        return Fd{};
    }
    return current;
}

bool verifyRecord(const Job& job, const WorkspaceRecord& record, std::string& error) {
    if (record.owner != ::getpid() ||
        job.workspacePath != (record.root / record.name).string())
        return fail(error, "Workspace is not owned by this job and evaluation process.");
    return true;
}

bool openVerified(const Job& job, const WorkspaceRecord& record, Fd& root,
                  Fd& directory, std::string& error) {
    if (!verifyRecord(job, record, error)) return false;
    root = openRoot(record.root, false, error);
    if (!root) return false;
    struct stat info {};
    if (::fstat(root.get(), &info) < 0)
        return systemError(error, "Cannot inspect workspace root");
    if (!matches(info, record.rootIdentity))
        return fail(error, "Workspace root identity changed.");
    directory = Fd(::openat(root.get(), record.name.c_str(),
                           O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
    if (!directory) return systemError(error, "Cannot open registered workspace");
    if (::fstat(directory.get(), &info) < 0)
        return systemError(error, "Cannot inspect registered workspace");
    if (!matches(info, record.directoryIdentity) || info.st_uid != ::geteuid())
        return fail(error, "Workspace directory identity or ownership changed.");
    return true;
}

// Recursive removal anchored at open directories. Never descend into links
// or different-device directories. Run only after the managed processes
// are terminated; this is not a sandbox against hostile same-UID processes.
bool removeContents(int directory, dev_t device, std::string& error) {
    const int duplicate = ::fcntl(directory, F_DUPFD_CLOEXEC, 0);
    if (duplicate < 0) return systemError(error, "Cannot duplicate workspace descriptor");
    DIR* raw = ::fdopendir(duplicate);
    if (!raw) {
        const int saved = errno;
        ::close(duplicate);
        errno = saved;
        return systemError(error, "Cannot enumerate workspace");
    }
    struct DirGuard {
        DIR* stream;
        ~DirGuard() { if (stream) ::closedir(stream); }
    } guard{raw};
    for (;;) {
        errno = 0;
        auto* entry = ::readdir(raw);
        if (!entry) {
            if (errno) return systemError(error, "Cannot read workspace directory");
            break;
        }
        const std::string name(entry->d_name);
        if (name == "." || name == "..") continue;
        struct stat info {};
        if (::fstatat(directory, name.c_str(), &info, AT_SYMLINK_NOFOLLOW) < 0)
            return systemError(error, "Cannot inspect workspace entry " + name);
        if (S_ISDIR(info.st_mode)) {
            Fd child(::openat(directory, name.c_str(),
                             O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
            struct stat opened {};
            if (!child || ::fstat(child.get(), &opened) < 0)
                return systemError(error, "Cannot open workspace subdirectory " + name);
            if (!matches(opened, identity(info)) || opened.st_dev != device)
                return fail(error, "Refusing changed or mounted workspace subdirectory: " + name);
            if (!removeContents(child.get(), device, error)) return false;
            struct stat current {};
            if (::fstatat(directory, name.c_str(), &current, AT_SYMLINK_NOFOLLOW) < 0 ||
                !matches(current, identity(opened)))
                return fail(error, "Workspace subdirectory changed during cleanup: " + name);
            if (::unlinkat(directory, name.c_str(), AT_REMOVEDIR) < 0)
                return systemError(error, "Cannot remove workspace subdirectory " + name);
        } else {
            // A symbolic link is removed as a link, never followed.
            if (::unlinkat(directory, name.c_str(), 0) < 0)
                return systemError(error, "Cannot remove workspace entry " + name);
        }
    }
    guard.stream = nullptr;
    if (::closedir(raw) < 0) return systemError(error, "Cannot close workspace directory stream");
    return true;
}

bool eraseDirectory(const Job& job, const WorkspaceRecord& record, std::string& error) {
    Fd root, directory;
    if (!openVerified(job, record, root, directory, error)) return false;
    if (!removeContents(directory.get(), record.directoryIdentity.device, error)) return false;
    struct stat current {};
    if (::fstatat(root.get(), record.name.c_str(), &current, AT_SYMLINK_NOFOLLOW) < 0 ||
        !matches(current, record.directoryIdentity))
        return fail(error, "Workspace directory changed during cleanup.");
    if (::unlinkat(root.get(), record.name.c_str(), AT_REMOVEDIR) < 0)
        return systemError(error, "Cannot remove workspace directory");
    return true;
}

bool copySource(const std::string& source, int directory, std::uint64_t maximum,
                std::string& error) {
    if (source.empty() || source.find('\0') != std::string::npos)
        return fail(error, "Invalid source file path.");
    // Check type before opening, then verify the actual opened descriptor.
    // O_NONBLOCK prevents a replaced FIFO from blocking the evaluation owner.
    struct stat original {};
    if (::lstat(source.c_str(), &original) < 0)
        return systemError(error, "Cannot inspect submission source");
    if (!S_ISREG(original.st_mode))
        return fail(error, "Submission source must be a regular file, not a symbolic link.");
    Fd input(::open(source.c_str(), O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC));
    if (!input) return systemError(error, "Cannot open submission source");
    struct stat info {};
    if (::fstat(input.get(), &info) < 0)
        return systemError(error, "Cannot inspect opened submission source");
    if (!S_ISREG(info.st_mode) || !matches(info, identity(original)) ||
        info.st_size < 0 || static_cast<std::uint64_t>(info.st_size) > maximum)
        return fail(error, "Source changed, is not regular, or exceeds the configured size limit.");
    Fd output(::openat(directory, WORKSPACE_SOURCE_NAME,
                      O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600));
    if (!output) return systemError(error, "Cannot create workspace source");
    if (::fchmod(output.get(), 0600) < 0)
        return systemError(error, "Cannot set workspace source permissions");
    char buffer[8192];
    std::uint64_t total = 0;
    for (;;) {
        const ssize_t count = ::read(input.get(), buffer, sizeof(buffer));
        if (count == 0) break;
        if (count < 0) {
            if (errno == EINTR) continue;
            return systemError(error, "Cannot read submission source");
        }
        if (static_cast<std::uint64_t>(count) > maximum - total)
            return fail(error, "Submission source grew beyond the configured size limit.");
        total += static_cast<std::uint64_t>(count);
        ssize_t offset = 0;
        while (offset < count) {
            const auto written = ::write(output.get(), buffer + offset,
                                         static_cast<std::size_t>(count - offset));
            if (written < 0) {
                if (errno == EINTR) continue;
                return systemError(error, "Cannot write workspace source");
            }
            if (written == 0) return fail(error, "Incomplete workspace source write.");
            offset += written;
        }
    }
    return output.checkedClose(error) && input.checkedClose(error);
}

} // namespace

bool createWorkspace(Job& job, const JudgeConfig& config, std::string& error) {
    error.clear();
    if (!validId(job.id) || !job.workspacePath.empty())
        return fail(error, "Invalid submission ID or caller-supplied workspace path.");
    if (config.maxSourceBytes == 0)
        return fail(error, "Invalid source size limit.");
    auto rootPath = absoluteRoot(config.workspaceRoot, error);
    if (!rootPath) return false;

    std::lock_guard<std::mutex> lock(registryMutex);
    if (registry.count(job.id))
        return fail(error, "Submission already owns a workspace.");
    Fd root = openRoot(*rootPath, true, error);
    if (!root) return false;
    struct stat rootInfo {};
    if (::fstat(root.get(), &rootInfo) < 0)
        return systemError(error, "Cannot inspect workspace root");

    for (int attempt = 0; attempt < 32; ++attempt) {
        const auto sequence = nextDirectory.fetch_add(1, std::memory_order_relaxed);
        std::string name = job.id + "-ws-" + std::to_string(::getpid()) + "-" +
                           std::to_string(sequence);
        auto path = (*rootPath / name).string();
        if (::mkdirat(root.get(), name.c_str(), 0700) < 0) {
            if (errno == EEXIST) continue; // Never reuse or overwrite a conflict.
            return systemError(error, "Cannot create submission workspace");
        }
        auto rollback = [&]() {
            if (::unlinkat(root.get(), name.c_str(), AT_REMOVEDIR) < 0)
                error += "; cannot roll back workspace: " + std::string(std::strerror(errno));
        };
        Fd directory(::openat(root.get(), name.c_str(),
                             O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
        struct stat info {};
        if (!directory || ::fstat(directory.get(), &info) < 0 ||
            ::fchmod(directory.get(), 0700) < 0) {
            systemError(error, "Cannot initialize private submission workspace");
            rollback();
            return false;
        }
        Fd rootLease(::fcntl(root.get(), F_DUPFD_CLOEXEC, 0));
        Fd directoryLease(::fcntl(directory.get(), F_DUPFD_CLOEXEC, 0));
        if (!rootLease || !directoryLease) {
            systemError(error, "Cannot retain workspace ownership descriptors");
            rollback();
            return false;
        }
        try {
            registry.emplace(job.id, WorkspaceRecord{*rootPath, name, identity(rootInfo),
                             identity(info), ::getpid(), config.maxSourceBytes, false,
                             std::move(rootLease), std::move(directoryLease)});
            job.workspacePath = std::move(path);
        } catch (...) {
            registry.erase(job.id);
            rollback();
            throw;
        }
        return true;
    }
    return fail(error, "Unable to allocate a unique workspace after 32 conflicts.");
}

bool prepareSourceFile(Job& job, std::string& error) {
    error.clear();
    std::lock_guard<std::mutex> lock(registryMutex);
    auto it = registry.find(job.id);
    if (it == registry.end()) return fail(error, "No registered workspace for submission.");
    auto& record = it->second;
    Fd root, directory;
    if (!openVerified(job, record, root, directory, error)) return false;
    if (record.prepared) return fail(error, "Submission source has already been prepared.");
    auto copiedPath = (record.root / record.name / WORKSPACE_SOURCE_NAME).string();
    if (!copySource(job.sourcePath, directory.get(), record.maxSourceBytes, error)) {
        // No compiler/executor is allowed before source preparation succeeds.
        std::string cleanupError;
        if (eraseDirectory(job, record, cleanupError)) {
            registry.erase(it);
            job.workspacePath.clear();
        } else {
            error += "; partial cleanup failed: " + cleanupError;
        }
        return false;
    }
    job.sourcePath = std::move(copiedPath);
    record.prepared = true;
    return true;
}

bool initializeWorkspace(Job& job, const JudgeConfig& config, std::string& error) {
    return createWorkspace(job, config, error) && prepareSourceFile(job, error);
}

std::optional<std::string> workspaceExecutablePath(const Job& job, std::string& error) {
    error.clear();
    std::lock_guard<std::mutex> lock(registryMutex);
    auto it = registry.find(job.id);
    if (it == registry.end() || !it->second.prepared) {
        fail(error, "No prepared workspace for submission.");
        return std::nullopt;
    }
    Fd root, directory;
    if (!openVerified(job, it->second, root, directory, error)) return std::nullopt;
    return (it->second.root / it->second.name / WORKSPACE_EXECUTABLE_NAME).string();
}

bool removeWorkspace(const Job&, const JudgeConfig&, std::string& error) {
    return fail(error, "Workspace cleanup requires explicit process-completion confirmation.");
}

bool removeWorkspace(const Job& job, const JudgeConfig& config, WorkspaceProcessState state,
                     std::string& error) {
    error.clear();
    if (state != WorkspaceProcessState::NoProcessesStarted &&
        state != WorkspaceProcessState::AllProcessesTerminated)
        return fail(error, "Managed processes may still be active; workspace cleanup deferred.");
    auto rootPath = absoluteRoot(config.workspaceRoot, error);
    if (!rootPath) return false;
    std::lock_guard<std::mutex> lock(registryMutex);
    auto it = registry.find(job.id);
    if (it == registry.end()) return fail(error, "No owned workspace for submission.");
    if (*rootPath != it->second.root)
        return fail(error, "Configured workspace root does not match registered ownership.");
    if (!eraseDirectory(job, it->second, error)) return false;
    registry.erase(it);
    return true;
}

bool removeWorkspaceAfterReaping(const Job& job, const JudgeConfig& config,
                                 const std::vector<ManagedChild*>& children,
                                 bool processGroupsTerminated, std::string& error) {
    if (!processGroupsTerminated)
        return fail(error, "Managed process groups are not confirmed terminated.");
    for (auto* child : children) {
        if (!child) return fail(error, "Missing managed child record.");
        std::lock_guard<std::mutex> lock(child->mutex);
        if (!child->status_collected || !child->raw_wait_status ||
            (!WIFEXITED(*child->raw_wait_status) && !WIFSIGNALED(*child->raw_wait_status)))
            return fail(error, "Managed child has not been confirmed terminated and reaped.");
    }
    return removeWorkspace(job, config, WorkspaceProcessState::AllProcessesTerminated, error);
}

} // namespace judgebox
