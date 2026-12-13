#include "worker_pool.hpp"

#include <iostream>
#include <unistd.h>
#include <signal.h>
#include <cerrno>
#include <chrono>
#include <thread>

using namespace std;
using namespace judgebox;

int main()
{
    WorkerPool pool;
    JudgeConfig config;
    string error;

    int failures = 0;

    auto report = [&](const char* name, bool passed) {

        cout << (passed ? "[PASS] " : "[FAIL] ")
             << name << endl;

        if (!passed)
            failures++;
    };

    // Test 1: Invalid configuration.
    config.workerCount = 0;

    report(
        "Invalid worker count rejected",
        !pool.start(config, error)
    );

    // Test 2: Create three persistent workers.
    config.workerCount = 3;

    if (!pool.start(config, error)) {
        cerr << error << endl;
        return 1;
    }

    report(
        "Three workers created",
        pool.getWorkers().size() == 3
    );

    // Test 3: Verify workers exist.
    bool alive = true;

    for (const auto& worker : pool.getWorkers()) {

        if (worker.pid <= 0 ||
            kill(worker.pid, 0) == -1)
            alive = false;
    }

    report("Worker processes alive", alive);

    // Test 4: Find idle worker.
    WorkerInfo* first = pool.findIdleWorker();

    report(
        "Idle worker found",
        first != nullptr
    );

    if (!first)
        return 1;

    // Test 5: Busy worker is not selected.
    first->status = WorkerStatus::BUSY;

    WorkerInfo* second = pool.findIdleWorker();

    report(
        "Busy worker skipped",
        second != nullptr &&
        second->id != first->id
    );

    // Test 6: Find worker by ID.
    report(
        "Worker lookup",
        pool.findWorker(1) == first
    );

    // Test 7: Unexpected worker termination.
    pid_t terminatedPid = first->pid;

    if (kill(terminatedPid, SIGKILL) == -1) {
        perror("kill");
        return 1;
    }

    auto start = chrono::steady_clock::now();

    while (first->status != WorkerStatus::STOPPED &&
           chrono::steady_clock::now() - start <
               chrono::seconds(2)) {

        pool.checkWorkers(error);

        this_thread::sleep_for(
            chrono::milliseconds(10)
        );
    }

    report(
        "Unexpected worker termination detected",
        first->status == WorkerStatus::STOPPED
    );

    // Test 8: Graceful shutdown.
    report(
        "Worker pool shutdown",
        pool.shutdown(error)
    );

    report(
        "Worker records cleared",
        pool.getWorkers().empty()
    );

    // Test 9: Repeated shutdown.
    report(
        "Repeated shutdown safe",
        pool.shutdown(error)
    );

    cout << "\nFailed tests: "
         << failures << endl;

    return failures == 0 ? 0 : 1;
}
