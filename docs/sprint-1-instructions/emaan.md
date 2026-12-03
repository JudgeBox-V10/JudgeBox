# Sprint 1 — Emaan Binte Abbas

## 1. Sprint Information

| Field | Details |
|---|---|
| Role | Scrum Master and Core OS Developer |
| Duration | 2–8 December 2026 |
| Technical Tasks | 6 |
| Story Points | 26 |
| Estimated Hours | 20 |

## 2. Your Responsibility

You are responsible for designing the foundation of
JudgeBox and implementing its main operating system
mechanisms.

Your work controls how submitted programs are executed,
how their resources are limited, how worker processes
are created and how all modules work together.

## 3. Task Priorities

| Order | Issue | Task | Hours |
|---:|---|---|---:|
| 1 | TECH-01 | Core Architecture and Interfaces | 4 |
| 2 | TECH-02 | Child-Process Execution | 4 |
| 3 | TECH-03 | CPU Limits and Watchdog | 3 |
| 4 | TECH-04 | Memory and Resource Limits | 2 |
| 5 | TECH-05 | Worker-Process Pool | 4 |
| 6 | TECH-06 | Final Core Integration | 3 |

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
starting each task. Use the actual GitHub issue number
in the branch name.

Move TECH-01 to In Progress when development begins.

## 5. Implementation Instructions

### TECH-01 — Core Architecture

Start this task immediately because the other members
need common interfaces to develop compatible modules.

What to do:

- Establish the folder and source file structure.
- Define common Job, Result and Limits structures.
- Define function declarations for major modules.
- Decide which process owns each responsibility.
- Design the daemon startup and shutdown flow.
- Update the Makefile for modular development.
- Share the agreed interfaces with the team.

Coordinate with Fatima regarding Job structures,
Ahmed regarding IPC and compiler interfaces, and
Abdul Qavi regarding process results.

Do not wait until the complete daemon is implemented
before sharing the interfaces.

Expected files:

- include/ — Shared header files
- src/main.cpp
- Makefile

Testing:

- Verify that the project builds.
- Verify basic startup and shutdown.
- Verify invalid configuration handling.

### TECH-02 — Child-Process Execution

Develop the module responsible for running compiled
programs.

What to do:

- Create a child process using fork().
- Execute a compiled program using execve().
- Create a separate process group.
- Connect the child to the input and output pipes.
- Apply resource limits before execution.
- Handle execution failures.
- Coordinate process status collection and reaping.

Start with an already compiled test program. There
is no need to wait for Ahmed's compiler.

Expected files:

- src/executor.cpp
- include/executor.hpp
- tests/test_executor.cpp

Testing:

- Execute a valid program.
- Attempt to execute a missing executable.
- Execute a program returning a non-zero exit status.

### TECH-03 — CPU Limits and Watchdog

Prevent submitted programs from running indefinitely.

What to do:

- Apply CPU limits using setrlimit() and RLIMIT_CPU.
- Measure elapsed time using a monotonic clock.
- Monitor the running child without busy waiting.
- Terminate runaway process groups.
- Coordinate waitpid() ownership with Abdul Qavi.
- Record whether termination was caused by a timeout.

Expected files:

- src/watchdog.cpp
- include/watchdog.hpp
- src/limits.cpp
- include/limits.hpp

Testing:

- Run a controlled infinite loop.
- Run a program that sleeps beyond its time limit.
- Verify that both are terminated appropriately.

### TECH-04 — Memory and Resource Limits

Restrict the resources available to submitted programs.

What to do:

- Use RLIMIT_AS to restrict virtual address space.
- Use RLIMIT_FSIZE to restrict file size.
- Use RLIMIT_NOFILE to restrict open descriptors.
- Validate resource limit values.
- Check whether each limit was applied successfully.
- Prevent execution if required limits cannot be applied.

Do not automatically classify every program crash
as a memory limit violation.

Expected files:

- src/limits.cpp
- include/limits.hpp
- tests/test_limits.cpp

Testing:

- Verify applied limits using getrlimit().
- Test controlled excessive memory allocation.
- Test file size and descriptor restrictions.

### TECH-05 — Fixed Worker-Process Pool

Create persistent worker processes that handle jobs.

What to do:

- Create a configurable number of workers using fork().
- Assign each worker a unique identity.
- Allow each worker to receive one job at a time.
- Keep workers alive after completing jobs.
- Connect workers to Ahmed's IPC module.
- Connect worker availability to Fatima's dispatcher.
- Handle worker failures and graceful shutdown.

Initially, create three workers that receive simple
test messages before integrating actual submissions.

Expected files:

- src/worker_pool.cpp
- include/worker_pool.hpp
- tests/test_worker_pool.cpp

Testing:

- Start three worker processes.
- Process multiple controlled jobs.
- Verify that workers can be reused.
- Verify that all workers are reaped during shutdown.

### TECH-06 — Final Core Integration

Connect the completed modules into one working system.

The complete flow should be:

    Submission
        -> Queue
        -> Worker
        -> Compilation
        -> Execution
        -> Verdict
        -> Cleanup
        -> Result

What to do:

- Connect all major modules.
- Implement coordinated process-group termination.
- Handle system shutdown.
- Verify correct process ownership.
- Resolve integration conflicts.
- Verify the complete CLI inside Docker.

The daemon reaps its workers. Each worker reaps its
own compiler and execution children.

Expected files:

- src/daemon.cpp
- include/daemon.hpp
- src/process_control.cpp
- include/process_control.hpp

## 6. Concepts to Revise

- fork() and execve()
- Parent and child processes
- Process groups
- Signals and process termination
- waitpid()
- setrlimit() and getrlimit()
- CPU time versus wall-clock time
- Process pools
- Modular C++ programming

## 7. Coordination With Other Members

| Member | Coordination Required |
|---|---|
| Ahmed | Compiler, pipes and worker IPC |
| Abdul Qavi | Process status, reaping and verdicts |
| Fatima | Job structures, queue and worker dispatch |

## 8. Scrum Master Responsibilities

- Share the architecture and interfaces early.
- Ensure every member knows their priorities.
- Monitor the GitHub Projects board.
- Check stand-up updates twice per week.
- Help resolve technical blockers.
- Ensure pull requests are reviewed.
- Organize the Sprint 1 demonstration.
- Coordinate the v0.1 release after verification.
- Complete the retrospective within one day of review.

## 9. Development Rules

- Work on a separate branch for each issue.
- Commit regularly using conventional commit messages.
- Write tests for each implemented module.
- Open reviewed pull requests into develop.
- Reference the actual GitHub issue number.
- Do not push directly to main or develop.
- Report blockers through the stand-up issue.
- Execute only controlled local test submissions.

## 10. Completion Checklist

- [ ] Shared architecture established.
- [ ] Execution engine functional.
- [ ] CPU and wall-clock limits enforced.
- [ ] Memory and resource limits enforced.
- [ ] Worker-process pool functional.
- [ ] Complete OS core integrated.
- [ ] Relevant system call failures handled.
- [ ] Module and integration tests passed.
- [ ] Docker execution verified.
- [ ] Reviewed changes merged into main.
- [ ] CI passing.
- [ ] Ready for the sprint demonstration.

The task order, filenames and estimated hours are
planning targets. Follow the detailed acceptance
criteria in the assigned GitHub issues.
