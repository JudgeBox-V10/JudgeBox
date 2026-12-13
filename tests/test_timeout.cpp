#include "watchdog.hpp"
#include "process_control.hpp"

#include <iostream>
#include <thread>
#include <csignal>
#include <cerrno>
#include <unistd.h>
#include <sys/wait.h>

using namespace std;
using namespace judgebox;

bool testTimeout(bool hardCpuTest)
{
    string error;

    pid_t pid = fork();

    if (pid < 0) {
        perror("fork");
        return false;
    }

    if (pid == 0) {

        if (!createProcessGroup(0, error))
            _exit(1);

        if (hardCpuTest) {

            ResourceLimits limits;

            limits.cpuSoftSeconds = 1;
            limits.cpuHardSeconds = 2;

            // Ignore soft-limit signal to test hard limit.
            if (signal(SIGXCPU, SIG_IGN) == SIG_ERR)
                _exit(1);

            if (!applyCpuLimit(limits, error))
                _exit(1);

            while (true) {}
        }

        // Sleeping consumes very little CPU time.
        sleep(30);
        _exit(0);
    }

    // Establish the group from the parent side too.
    if (!createProcessGroup(pid, error)) {
        kill(pid, SIGKILL);

        while (waitpid(pid, nullptr, 0) == -1 &&
               errno == EINTR) {}

        return false;
    }

    auto start = WatchdogClock::now();

    uint64_t deadline = hardCpuTest ? 6000 : 300;

    int status = 0;
    bool wallKilled = false;

    while (true) {

        pid_t result = waitpid(pid, &status, WNOHANG);

        if (result == pid)
            break;

        if (result == -1) {
            if (errno == EINTR)
                continue;

            perror("waitpid");
            return false;
        }

        if (hasTimedOut(start, deadline)) {

            wallKilled = terminateProcessGroup(
                pid, error
            );

            if (!wallKilled) {
                cerr << error << endl;
                kill(pid, SIGKILL);
            }

            do {
                result = waitpid(pid, &status, 0);
            } while (result == -1 && errno == EINTR);

            if (result != pid)
                return false;

            break;
        }

        this_thread::sleep_for(
            chrono::milliseconds(10)
        );
    }

    if (!WIFSIGNALED(status) ||
        WTERMSIG(status) != SIGKILL)
        return false;

    if (hardCpuTest)
        return !wallKilled;

    return wallKilled;
}

int main()
{
    bool wall = testTimeout(false);
    bool cpu = testTimeout(true);

    cout << (wall ? "[PASS]" : "[FAIL]")
         << " Wall-clock process-group termination\n";

    cout << (cpu ? "[PASS]" : "[FAIL]")
         << " Hard CPU limit enforcement\n";

    return wall && cpu ? 0 : 1;
}

