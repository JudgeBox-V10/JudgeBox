#include "io_handler.hpp"
#include <algorithm>
#include <cerrno>
#include <csignal>
#include <cstring>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <unistd.h>

namespace judgebox {
namespace {
void closeEnd(int& fd, bool& closed) {
    if (fd >= 0) { int old = fd; fd = -1; ::close(old); }
    closed = true;
}
bool fail(std::string& error, const char* action, int code = errno) {
    error = std::string(action) + ": " + std::strerror(code);
    return false;
}
// Protect only this thread from SIGPIPE and consume only a newly generated
// signal. Do not change the persistent worker's global signal disposition.
ssize_t writePipe(int fd, const char* data, size_t size, int& error) {
    sigset_t mask, previous, pending;
    sigemptyset(&mask); sigaddset(&mask, SIGPIPE);
    int rc = pthread_sigmask(SIG_BLOCK, &mask, &previous);
    if (rc) { error = rc; return -1; }
    if (sigpending(&pending) < 0) {
        error = errno;
        pthread_sigmask(SIG_SETMASK, &previous, nullptr);
        return -1;
    }
    const bool wasPending = sigismember(&pending, SIGPIPE) == 1;
    ssize_t n = ::write(fd, data, size);
    error = n < 0 ? errno : 0;
    if (n < 0 && error == EPIPE && !wasPending) {
        timespec zero{};
        while (sigtimedwait(&mask, nullptr, &zero) < 0 && errno == EINTR) {}
    }
    rc = pthread_sigmask(SIG_SETMASK, &previous, nullptr);
    if (rc) { error = rc; return -1; }
    return n;
}
bool drain(int& fd, bool& closed, std::string& data, std::uint64_t max,
           bool& truncated, std::string& error) {
    char buf[8192];
    // Bound work per iteration so a continuously writing program cannot
    // starve stdin, stderr, or the watchdog.
    for (int i = 0; i < 8; ++i) {
        ssize_t n = ::read(fd, buf, sizeof(buf));
        if (n == 0) { closeEnd(fd, closed); return true; }
        if (n < 0) {
            if (errno == EINTR) continue;
            if (errno == EAGAIN || errno == EWOULDBLOCK) return true;
            return fail(error, "read child output");
        }
        const auto room = max > data.size() ? max - data.size() : 0;
        auto stored = std::min<std::uint64_t>(room, static_cast<std::uint64_t>(n));
        data.append(buf, static_cast<size_t>(stored));
        if (stored < static_cast<std::uint64_t>(n)) truncated = true;
    }
    return true;
}
}
bool setNonBlocking(int fd, std::string& error) {
    int flags = ::fcntl(fd, F_GETFL);
    return (flags >= 0 && ::fcntl(fd, F_SETFL, flags | O_NONBLOCK) == 0)
        || fail(error, "fcntl nonblocking");
}
bool configureParentIO(PipeSet& p, std::string& error) {
    return setNonBlocking(p.stdinPipe[1], error) &&
           setNonBlocking(p.stdoutPipe[0], error) &&
           setNonBlocking(p.stderrPipe[0], error);
}
bool processIO(PipeSet& p, const std::string& input, const ResourceLimits& limits,
               IOState& s, int timeout, std::string& error) {
    if (s.inputOffset > input.size() || timeout < 0)
        return fail(error, "Invalid I/O state", EINVAL);
    if (p.stdinPipe[1] < 0 || s.inputOffset == input.size())
        closeEnd(p.stdinPipe[1], s.stdinClosed);
    if (p.stdoutPipe[0] < 0) s.stdoutClosed = true;
    if (p.stderrPipe[0] < 0) s.stderrClosed = true;
    pollfd fds[] = {{p.stdinPipe[1], POLLOUT, 0},
                    {p.stdoutPipe[0], POLLIN, 0}, {p.stderrPipe[0], POLLIN, 0}};
    int rc = ::poll(fds, 3, timeout);
    if (rc < 0) return errno == EINTR || fail(error, "poll");
    for (auto& fd : fds)
        if (fd.revents & POLLNVAL) return fail(error, "Invalid pipe descriptor", EBADF);
    if (fds[0].revents & (POLLERR | POLLHUP))
        closeEnd(p.stdinPipe[1], s.stdinClosed);
    else if (fds[0].revents & POLLOUT) {
        int code = 0;
        auto n = writePipe(p.stdinPipe[1], input.data() + s.inputOffset,
                    std::min<size_t>(8192, input.size() - s.inputOffset), code);
        if (n > 0) s.inputOffset += static_cast<size_t>(n);
        else if (n < 0 && code == EPIPE) closeEnd(p.stdinPipe[1], s.stdinClosed);
        else if (n < 0 && code != EAGAIN && code != EWOULDBLOCK && code != EINTR)
            return fail(error, "write child input", code);
        if (s.inputOffset == input.size()) closeEnd(p.stdinPipe[1], s.stdinClosed);
    }
    if (fds[1].revents & (POLLIN | POLLHUP | POLLERR))
        if (!drain(p.stdoutPipe[0], s.stdoutClosed, s.stdoutData,
                   limits.maxStdoutBytes, s.stdoutTruncated, error)) return false;
    if (fds[2].revents & (POLLIN | POLLHUP | POLLERR))
        if (!drain(p.stderrPipe[0], s.stderrClosed, s.stderrData,
                   limits.maxStderrBytes, s.stderrTruncated, error)) return false;
    return true;
}
bool isIOComplete(const IOState& s) {
    return s.stdinClosed && s.stdoutClosed && s.stderrClosed;
}
}
