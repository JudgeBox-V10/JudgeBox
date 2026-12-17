#include "process_control.hpp"

#include <unistd.h>
#include <signal.h>
#include <sys/wait.h>
#include <cerrno>
#include <cstring>

namespace judgebox {

    bool createProcessGroup(
        pid_t pid,
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (pid < 0) {
            errorMessage = "Invalid process ID";
            return false;
        }

        if (setpgid(pid, pid) == -1) {
            errorMessage = std::strerror(errno);
            return false;
        }

        return true;
    }

    bool signalProcessGroup(
        pid_t pgid,
        int signalNumber,
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (pgid <= 1 || pgid == getpgrp()) {
            errno = EINVAL;
            errorMessage = "Unsafe process group ID";
            return false;
        }

        siginfo_t info{};
        int rc;
        do { rc = waitid(P_PID, pgid, &info, WEXITED | WNOHANG | WNOWAIT); }
        while (rc < 0 && errno == EINTR);
        if (rc < 0) {
            const int saved = errno;
            errorMessage = "Process group leader is not an owned child.";
            errno = saved;
            return false;
        }
        if (getpgid(pgid) != pgid) {
            errorMessage = "Child is not the leader of the requested process group.";
            errno = EINVAL;
            return false;
        }

        if (kill(-pgid, signalNumber) == -1) {
            errorMessage = std::strerror(errno);
            return false;
        }

        return true;
    }

    bool terminateProcessGroup(
        pid_t pgid,
        std::string& errorMessage)
    {
        return signalProcessGroup(
            pgid, SIGKILL, errorMessage
        );
    }

}

