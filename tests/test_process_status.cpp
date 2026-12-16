#include "process_status.hpp"

#include <cassert>
#include <csignal>
#include <iostream>
#include <sys/wait.h>
#include <unistd.h>

static int collect_child_status(void (*child_action)()) {
    const pid_t pid = fork();
    assert(pid >= 0 && "fork failed");

    if (pid == 0) {
        child_action();
        _exit(99); // Reached only if the action unexpectedly returns.
    }

    int status = 0;
    const pid_t result = waitpid(pid, &status, 0);
    assert(result == pid && "waitpid failed");
    return status;
}

static void exit_successfully() {
    _exit(0);
}

static void exit_with_error() {
    _exit(7);
}

static void terminate_with_signal() {
    raise(SIGTERM);
    _exit(99); // Reached only if raise unexpectedly returns.
}

int main() {
    const ProcessInfo success =
        interpret_process_status(collect_child_status(exit_successfully));
    assert(success.termination == ProcessTermination::Exited);
    assert(success.succeeded);
    assert(success.exit_code == 0);
    assert(!success.signal_number);

    const ProcessInfo failure =
        interpret_process_status(collect_child_status(exit_with_error));
    assert(failure.termination == ProcessTermination::Exited);
    assert(!failure.succeeded);
    assert(failure.exit_code == 7);
    assert(!failure.signal_number);

    const ProcessInfo signaled =
        interpret_process_status(collect_child_status(terminate_with_signal));
    assert(signaled.termination == ProcessTermination::Signaled);
    assert(!signaled.succeeded);
    assert(!signaled.exit_code);
    assert(signaled.signal_number == SIGTERM);

    const ProcessInfo unavailable = interpret_process_status(std::nullopt);
    assert(unavailable.termination == ProcessTermination::Unavailable);
    assert(!unavailable.succeeded);

    std::cout << "All process status tests passed.\n";
}
