# Sprint 1 — Abdul Qavi

## 1. Sprint Information

| Field | Details |
|---|---|
| Role | OS Core and Reliability Developer |
| Duration | 2–8 December 2026 |
| Technical Tasks | 6 |
| Story Points | 22 |
| Estimated Hours | 20 |

## 2. Your Responsibility

You are responsible for determining whether a submitted
program executed correctly and ensuring that JudgeBox
does not leave unnecessary processes or resources behind.

Your modules will interpret process termination,
compare program output, generate verdicts and verify
the reliability of the complete system.

## 3. Task Priorities

| Order | Issue | Task | Hours |
|---:|---|---|---:|
| 1 | TECH-13 | Process Status Interpretation | 3 |
| 2 | TECH-14 | Output Comparison | 3 |
| 3 | TECH-15 | Verdict Generation | 4 |
| 4 | TECH-16 | Process Reaping and Cleanup | 4 |
| 5 | TECH-18 | Automated Regression Tests | 3 |
| 6 | TECH-17 | Valgrind and Zombie Verification | 3 |

## 4. Getting Started

Use Ubuntu or a suitable Linux environment.

Install the required tools:

```bash
sudo apt update
sudo apt install git g++ make valgrind
```

Clone and build the repository:

```bash
git clone https://github.com/JudgeBox-V10/JudgeBox.git
cd JudgeBox
git switch develop
git pull origin develop
make
```

If the repository is already cloned, skip the clone step.

Create an issue-specific branch from develop before
starting each task.

Start with TECH-13 and TECH-14. Both can be developed
using small independent test programs without waiting
for the complete execution engine.

Coordinate the shared process result structure with
Emaan before finalizing your interfaces.

## 5. Implementation Instructions

### TECH-13 — Process Status Interpretation

Determine how a child process terminated.

Start by creating small programs that:

- Exit successfully.
- Exit with a non-zero status.
- Terminate because of a signal.
- Cause a segmentation fault.

Learn to interpret the status returned by waitpid()
using the following macros:

| Macro | Purpose |
|---|---|
| WIFEXITED | Checks whether the process exited normally |
| WEXITSTATUS | Retrieves the normal exit code |
| WIFSIGNALED | Checks whether a signal terminated the process |
| WTERMSIG | Retrieves the terminating signal |

What to do:

- Implement a function that receives a collected status.
- Determine whether execution succeeded or failed.
- Identify signal-based termination.
- Return structured process information.
- Handle invalid or unavailable process status.

The designated reaper collects the status. Your
interpretation function must not reap the same child
a second time.

Expected files:

- src/process_status.cpp
- include/process_status.hpp
- tests/test_process_status.cpp

Testing:

- Normal exit with status 0.
- Normal exit with a non-zero status.
- Signal-based termination.

### TECH-14 — Output Comparison

Determine whether the submitted program produced
the expected output.

What to do:

- Create a function that compares two strings.
- Normalize Windows and Linux line endings.
- Ignore permitted trailing spaces and tabs.
- Preserve meaningful leading and internal whitespace.
- Preserve letter case.
- Detect missing or additional output.
- Distinguish missing expected output from empty output.
- Reject truncated output as an exact match.

Start with ordinary strings. The execution engine
does not need to be ready.

Expected files:

- src/comparator.cpp
- include/comparator.hpp
- tests/test_comparator.cpp

Testing:

| Actual Output | Expected Output | Result |
|---|---|---|
| 10 | 10 | Match |
| 12 | 10 | Mismatch |
| Hello | hello | Mismatch |
| Empty | Empty | Match |

Also test trailing whitespace and different line endings.

### TECH-15 — Verdict Generation

Combine compilation results, execution status and
output comparison into a final submission verdict.

Supported verdicts:

| Verdict | Meaning |
|---|---|
| AC | Accepted |
| WA | Wrong Answer |
| CE | Compilation Error |
| TLE | Time Limit Exceeded |
| RE | Runtime Error |
| IE | Internal Error |

What to do:

- Check for internal system failures.
- Check whether compilation succeeded.
- Check whether a timeout occurred.
- Check whether execution failed.
- Compare actual and expected output.
- Return the correct verdict and relevant details.

Use the agreed verdict precedence:

    IE -> CE -> TLE -> RE -> WA -> AC

Do not assume that every SIGKILL indicates a timeout
or every segmentation fault indicates a memory
limit violation.

Expected files:

- src/verdict.cpp
- include/verdict.hpp
- tests/test_verdict.cpp

Testing:

Create simulated compilation and execution results
for every supported verdict.

### TECH-16 — Process Reaping and Cleanup

Ensure that terminated child processes do not remain
as zombie processes.

What to do:

- Collect terminated children using waitpid().
- Handle interrupted system calls.
- Use WNOHANG where appropriate.
- Prevent multiple modules from reaping the same child.
- Coordinate process termination with Emaan.
- Coordinate descriptor cleanup with Ahmed.
- Coordinate workspace cleanup with Fatima.
- Ensure cleanup can safely be repeated.

Process ownership:

- The daemon reaps worker processes.
- Workers reap their compiler and execution children.

Expected files:

- src/cleanup.cpp
- include/cleanup.hpp
- tests/test_cleanup.cpp

Testing:

- Repeatedly create and reap child processes.
- Verify that persistent zombies are not left behind.
- Verify that cleanup handles failures correctly.

### TECH-18 — Automated Regression Tests

Prepare automated tests for the complete OS core.

Start creating test programs before the other
members finish their modules.

Prepare fixtures for:

- Correct program output.
- Incorrect program output.
- Compilation errors.
- Infinite loops.
- Runtime errors.
- Resource limit enforcement.
- Concurrent submissions.
- Invalid submissions.

What to do:

- Organize test programs inside tests/fixtures/.
- Create a test runner.
- Coordinate module tests with other members.
- Integrate tests as modules become available.
- Configure make test.
- Return a non-zero status when tests fail.

Expected files:

- tests/run_tests.sh
- tests/test_integration.cpp
- tests/fixtures/
- tests/README.md

### TECH-17 — Reliability Verification

Perform final system reliability checks once the
integrated OS core is available.

What to do:

- Execute repeated controlled submissions.
- Inspect running and terminated processes.
- Check for persistent zombie processes.
- Check for leaked file descriptors.
- Run Valgrind.
- Verify that worker shutdown completes correctly.
- Record actual test results.
- Create bug issues for discovered problems.

Useful commands:

```bash
ps -eo pid,ppid,stat,comm
```

```bash
valgrind --leak-check=full \
         --show-leak-kinds=all \
         --track-fds=yes \
         --error-exitcode=1 \
         ./judgebox
```

Adjust the executable name if the team chooses a
different build target.

Expected files:

- scripts/check_zombies.sh
- scripts/check_descriptors.sh
- scripts/run_valgrind.sh
- docs/testing/sprint-1-reliability.md

Do not report successful verification without
recording the actual results.

## 6. Concepts to Revise

- Process exit status
- wait() and waitpid()
- Zombie and orphan processes
- Signals
- Process ownership
- String comparison
- Memory leaks
- File descriptor leaks
- Valgrind
- Automated testing

## 7. Coordination With Other Members

| Member | Coordination Required |
|---|---|
| Emaan | Execution results, timeouts and process reaping |
| Ahmed | Compiler results and descriptor cleanup |
| Fatima | Expected output, job results and workspace cleanup |

## 8. Development Rules

- Work on a separate branch for each issue.
- Use the actual GitHub issue number in branch names.
- Move an issue to In Progress when starting it.
- Commit regularly using conventional commit messages.
- Write tests for each implemented module.
- Coordinate Makefile changes with Emaan.
- Open reviewed pull requests into develop.
- Do not push directly to main or develop.
- Report blockers through the stand-up issue.
- Execute only controlled local test submissions.

## 9. Completion Checklist

- [ ] Process status interpreted correctly.
- [ ] Output comparison functional.
- [ ] All supported verdicts generated correctly.
- [ ] Child-process reaping functional.
- [ ] Resource cleanup verified.
- [ ] Automated regression tests available.
- [ ] Valgrind results recorded.
- [ ] Zombie prevention verified.
- [ ] Descriptor cleanup verified.
- [ ] Docker execution verified.
- [ ] Reviewed changes merged into main.
- [ ] Ready for the sprint demonstration.

The task order, filenames and estimated hours are
planning targets. Follow the detailed acceptance
criteria in the assigned GitHub issues.
