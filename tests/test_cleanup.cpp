#include "cleanup.hpp"

#include <cassert>
#include <csignal>
#include <cerrno>
#include <fcntl.h>
#include <iostream>
#include <sys/wait.h>
#include <unistd.h>

static pid_t start_exit_child(int exit_code) {
    const pid_t pid = fork();
    assert(pid >= 0 && "fork failed");

    if (pid == 0) {
        _exit(exit_code);
    }

    return pid;
}

static void test_normal_exit_and_repeat() {
    ManagedChild child(start_exit_child(0));

    const ReapResult first = reap_child(child, ReapMode::Blocking);
    assert(first.status == ReapStatus::Reaped);
    assert(first.raw_wait_status.has_value());
    assert(WIFEXITED(*first.raw_wait_status));
    assert(WEXITSTATUS(*first.raw_wait_status) == 0);

    const ReapResult second = reap_child(child, ReapMode::Blocking);
    assert(second.status == ReapStatus::AlreadyReaped);
    assert(second.raw_wait_status == first.raw_wait_status);
}

static void test_nonzero_exit() {
    ManagedChild child(start_exit_child(1));

    const ReapResult result = reap_child(child, ReapMode::Blocking);
    assert(result.status == ReapStatus::Reaped);
    assert(result.raw_wait_status.has_value());
    assert(WIFEXITED(*result.raw_wait_status));
    assert(WEXITSTATUS(*result.raw_wait_status) == 1);
}

static void test_signal_termination() {
    const pid_t pid = fork();
    assert(pid >= 0 && "fork failed");

    if (pid == 0) {
        raise(SIGTERM);
        _exit(99);
    }

    ManagedChild child(pid);
    const ReapResult result = reap_child(child, ReapMode::Blocking);

    assert(result.status == ReapStatus::Reaped);
    assert(result.raw_wait_status.has_value());
    assert(WIFSIGNALED(*result.raw_wait_status));
    assert(WTERMSIG(*result.raw_wait_status) == SIGTERM);
}

static void test_nonblocking_wait() {
    const pid_t pid = fork();
    assert(pid >= 0 && "fork failed");

    if (pid == 0) {
        sleep(5);
        _exit(0);
    }

    ManagedChild child(pid);

    const ReapResult pending = reap_child(child, ReapMode::NonBlocking);
    assert(pending.status == ReapStatus::StillRunning);

    assert(kill(pid, SIGTERM) == 0);

    const ReapResult finished = reap_child(child, ReapMode::Blocking);
    assert(finished.status == ReapStatus::Reaped);
    assert(finished.raw_wait_status.has_value());
    assert(WIFSIGNALED(*finished.raw_wait_status));
    assert(WTERMSIG(*finished.raw_wait_status) == SIGTERM);
}

static volatile sig_atomic_t alarm_received = 0;

static void handle_alarm(int) {
    alarm_received = 1;
}

static void test_interrupted_wait_retries() {
    const pid_t pid = fork();
    assert(pid >= 0 && "fork failed");

    if (pid == 0) {
        sleep(2);
        _exit(0);
    }

    struct sigaction action {};
    struct sigaction previous_action {};
    action.sa_handler = handle_alarm;
    sigemptyset(&action.sa_mask);
    action.sa_flags = 0;

    assert(sigaction(SIGALRM, &action, &previous_action) == 0);
    alarm_received = 0;
    alarm(1);

    ManagedChild child(pid);
    const ReapResult result = reap_child(child, ReapMode::Blocking);

    alarm(0);
    assert(sigaction(SIGALRM, &previous_action, nullptr) == 0);

    assert(alarm_received == 1);
    assert(result.status == ReapStatus::Reaped);
    assert(result.raw_wait_status.has_value());
    assert(WIFEXITED(*result.raw_wait_status));
}

static void test_resource_cleanup_is_repeatable() {
    int pipe_fds[2];
    assert(pipe(pipe_fds) == 0);

    CleanupResources resources;
    resources.owned_descriptors = {pipe_fds[0], pipe_fds[1]};

    int workspace_cleanup_calls = 0;
    const auto cleanup_workspace = [&workspace_cleanup_calls]() {
        ++workspace_cleanup_calls;
        return true;
    };

    const ResourceCleanupResult first =
        cleanup_resources(resources, cleanup_workspace);
    assert(first.succeeded);
    assert(first.descriptors_closed == 2);
    assert(first.workspace_cleanup_invoked);
    assert(first.workspace_cleanup_completed);

    errno = 0;
    assert(fcntl(pipe_fds[0], F_GETFD) == -1 && errno == EBADF);
    errno = 0;
    assert(fcntl(pipe_fds[1], F_GETFD) == -1 && errno == EBADF);

    const ResourceCleanupResult second =
        cleanup_resources(resources, cleanup_workspace);
    assert(second.succeeded);
    assert(second.descriptors_closed == 0);
    assert(!second.workspace_cleanup_invoked);
    assert(workspace_cleanup_calls == 1);
}

static void test_repeated_child_reaping() {
    for (int i = 0; i < 100; ++i) {
        ManagedChild child(start_exit_child(0));
        const ReapResult result = reap_child(child, ReapMode::Blocking);

        assert(result.status == ReapStatus::Reaped);
        assert(result.raw_wait_status.has_value());
        assert(WIFEXITED(*result.raw_wait_status));
    }
}

static void test_invalid_pid() {
    ManagedChild child(-1);
    const ReapResult result = reap_child(child, ReapMode::Blocking);

    assert(result.status == ReapStatus::InvalidPid);
    assert(result.error_number == EINVAL);
}

int main() {
    test_normal_exit_and_repeat();
    test_nonzero_exit();
    test_signal_termination();
    test_nonblocking_wait();
    test_interrupted_wait_retries();
    test_resource_cleanup_is_repeatable();
    test_repeated_child_reaping();
    test_invalid_pid();

    std::cout << "All cleanup tests passed.\n";
    return 0;
}
