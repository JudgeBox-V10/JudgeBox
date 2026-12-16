#include "watchdog.hpp"

#include <iostream>
#include <thread>
#include <csignal>
#include <cerrno>
#include <unistd.h>
#include <sys/wait.h>

using namespace std;
using namespace judgebox;

int main()
{
    int failures = 0;

    // Test 1: Wall-clock timeout

    auto start = WatchdogClock::now();

    this_thread::sleep_for(
        chrono::milliseconds(200)
    );

    if (hasTimedOut(start, 100)) {
        cout << "[PASS] Wall-clock timeout\n";
    }
    else {
        cout << "[FAIL] Wall-clock timeout\n";
        failures++;
    }

    // Test 2: Invalid CPU limits

    ResourceLimits invalidLimits;

    invalidLimits.cpuSoftSeconds = 5;
    invalidLimits.cpuHardSeconds = 2;

    string error;

    if (!applyCpuLimit(invalidLimits, error)) {
        cout << "[PASS] Invalid CPU limits rejected\n";
    }
    else {
        cout << "[FAIL] Invalid CPU limits\n";
        failures++;
    }

    // Test 3: CPU-intensive child

    pid_t pid = fork();

    if (pid < 0) {
        perror("fork");
        return 1;
    }

    if (pid == 0) {

        ResourceLimits limits;

        limits.cpuSoftSeconds = 1;
        limits.cpuHardSeconds = 2;

        signal(SIGXCPU, SIG_DFL);

        if (!applyCpuLimit(limits, error)) {
            cerr << error << endl;
            _exit(1);
        }

        while (true) {
            // Consume CPU continuously
        }
    }

    int status;
    pid_t result;

    auto cpuStart = WatchdogClock::now();

    while (true) {

        result = waitpid(pid, &status, WNOHANG);

        if (result == pid)
            break;

        if (result == -1) {

            if (errno == EINTR)
                continue;

            perror("waitpid");
            return 1;
        }

        if (hasTimedOut(cpuStart, 5000)) {

            kill(pid, SIGKILL);

            while (waitpid(pid, &status, 0) == -1
                   && errno == EINTR) {}

            cout << "[FAIL] CPU test exceeded deadline\n";
            return 1;
        }

        this_thread::sleep_for(
            chrono::milliseconds(10)
        );
    }

    if (WIFSIGNALED(status) &&
        WTERMSIG(status) == SIGXCPU) {

        cout << "[PASS] CPU limit enforced\n";
    }
    else {
        cout << "[FAIL] CPU limit enforcement\n";
        failures++;
    }

    cout << "\nFailed tests: " << failures << endl;

    return failures == 0 ? 0 : 1;
}

