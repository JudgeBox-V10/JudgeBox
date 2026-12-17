#include "pipes.hpp"
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <unistd.h>

namespace judgebox {
namespace {
void closeEnd(int& fd) {
    if (fd >= 0) { const int old = fd; fd = -1; ::close(old); }
}
bool makePipe(int (&fds)[2], std::string& error) {
    if (::pipe2(fds, O_CLOEXEC) < 0) {
        error = std::string("pipe2: ") + std::strerror(errno);
        return false;
    }
    // Do not assume standard descriptors were open at worker startup.
    for (int& fd : fds) {
        if (fd >= 3) continue;
        const int replacement = ::fcntl(fd, F_DUPFD_CLOEXEC, 3);
        if (replacement < 0) {
            error = std::string("pipe descriptor: ") + std::strerror(errno);
            return false;
        }
        closeEnd(fd);
        fd = replacement;
    }
    return true;
}
}
bool createPipes(PipeSet& pipes, std::string& error) {
    error.clear();
    if (pipes.stdinPipe[0] >= 0 || pipes.stdinPipe[1] >= 0 ||
        pipes.stdoutPipe[0] >= 0 || pipes.stdoutPipe[1] >= 0 ||
        pipes.stderrPipe[0] >= 0 || pipes.stderrPipe[1] >= 0) {
        error = "Pipe set already owns descriptors.";
        return false;
    }
    if (makePipe(pipes.stdinPipe, error) &&
        makePipe(pipes.stdoutPipe, error) &&
        makePipe(pipes.stderrPipe, error)) return true;
    closePipes(pipes);
    return false;
}
bool redirectChildIO(PipeSet& p, std::string& error) {
    if (::dup2(p.stdinPipe[0], STDIN_FILENO) < 0 ||
        ::dup2(p.stdoutPipe[1], STDOUT_FILENO) < 0 ||
        ::dup2(p.stderrPipe[1], STDERR_FILENO) < 0) {
        const int saved = errno;
        error = std::string("dup2: ") + std::strerror(saved);
        closePipes(p);
        errno = saved;
        return false;
    }
    closePipes(p);
    return true;
}
void closeUnusedParentEnds(PipeSet& p) {
    closeEnd(p.stdinPipe[0]); closeEnd(p.stdoutPipe[1]); closeEnd(p.stderrPipe[1]);
}
void closePipes(PipeSet& p) {
    for (auto* fds : {p.stdinPipe, p.stdoutPipe, p.stderrPipe}) {
        closeEnd(fds[0]); closeEnd(fds[1]);
    }
}
}
