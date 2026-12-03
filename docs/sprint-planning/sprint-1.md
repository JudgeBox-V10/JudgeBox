# JudgeBox — Sprint 1 Planning

## 1. Sprint Overview

| Field | Details |
|---|---|
| Project | P2 — JudgeBox (Advanced) |
| Course | Operating Systems Lab — CC323L |
| Section | V10 |
| Duration | 2–8 December 2026 |
| Scrum Master | Emaan Binte Abbas |
| Product Owner | Haroon Waheed |
| Deliverable | D2 — Standalone OS Core |
| Target Release | v0.1 |

## 2. Sprint Goal

Develop a standalone C++ judge daemon that compiles,
executes and evaluates programming submissions using
Linux operating system mechanisms.

The system will enforce resource limits, capture program
output, manage concurrent submissions through a fixed
worker-process pool, generate verdicts and prevent
zombie processes.

## 3. Sprint Scope

### Included

- Compilation and execution using fork() and exec().
- Input and output redirection through pipes.
- CPU, memory and wall-clock time limits.
- Process-group termination and child-process reaping.
- Fixed worker-process pool and FIFO job queue.
- Verdict generation and output comparison.
- Workspace and resource cleanup.
- Standalone command-line interface.
- Docker environment and GitHub Actions CI.
- Automated testing and Valgrind verification.

### Excluded

- Frontend, backend and database integration.
- Backend-to-daemon socket communication.
- Authentication and application-level features.
- Public deployment and production-grade isolation.

Only controlled local submissions will be executed
during Sprint 1.

## 4. Committed User Stories

| ID | Feature | Owner | Points |
|---|---|---|---:|
| US-05 | Automatic Compilation | Ahmed | 5 |
| US-06 | Program Execution | Emaan | 5 |
| US-07 | Execution Time Limits | Emaan | 5 |
| US-08 | Memory and Resource Limits | Emaan | 5 |
| US-09 | Verdict Generation | Abdul Qavi | 5 |
| US-10 | Fixed Worker-Process Pool | Fatima | 8 |
| US-11 | Process Reaping and Cleanup | Abdul Qavi | 3 |
| | **Total** | | **36** |

## 5. Technical Backlog

| ID | Technical Story | Assignee | Points | Hours |
|---|---|---|---:|---:|
| TECH-01 | Core Architecture and Interfaces | Emaan | 5 | 4 |
| TECH-02 | Child-Process Execution | Emaan | 5 | 4 |
| TECH-03 | CPU Limits and Watchdog | Emaan | 5 | 3 |
| TECH-04 | Memory and Resource Limits | Emaan | 3 | 2 |
| TECH-05 | Worker-Process Lifecycle | Emaan | 5 | 4 |
| TECH-06 | Core Integration and Termination | Emaan | 3 | 3 |
| TECH-07 | Compilation Engine | Ahmed | 5 | 5 |
| TECH-08 | Input and Output Pipes | Ahmed | 5 | 4 |
| TECH-09 | Non-blocking I/O | Ahmed | 5 | 3 |
| TECH-10 | Worker IPC | Ahmed | 5 | 4 |
| TECH-11 | Docker Environment | Ahmed | 2 | 2 |
| TECH-12 | GitHub Actions CI | Ahmed | 2 | 2 |
| TECH-13 | Process Status Interpretation | Abdul Qavi | 3 | 3 |
| TECH-14 | Output Comparison | Abdul Qavi | 3 | 3 |
| TECH-15 | Verdict Generation | Abdul Qavi | 5 | 4 |
| TECH-16 | Process Reaping and Cleanup | Abdul Qavi | 5 | 4 |
| TECH-17 | Valgrind and Zombie Verification | Abdul Qavi | 3 | 3 |
| TECH-18 | Automated Regression Tests | Abdul Qavi | 3 | 3 |
| TECH-19 | Job Structures and Validation | Fatima | 3 | 3 |
| TECH-20 | FIFO Submission Queue | Fatima | 3 | 3 |
| TECH-21 | Worker Availability and Dispatch | Fatima | 5 | 4 |
| TECH-22 | Job Status and Configuration | Fatima | 3 | 3 |
| TECH-23 | Workspace Management | Fatima | 3 | 3 |
| TECH-24 | Standalone CLI | Fatima | 5 | 4 |
| | **Total** | | **94** | **80** |

Detailed acceptance criteria, dependencies and technical
requirements are maintained in the GitHub issues.

## 6. Workload Distribution

| Member | Tasks | Points | Estimated Hours |
|---|---:|---:|---:|
| Emaan Binte Abbas | 6 | 26 | 20 |
| Ahmed Majid | 6 | 24 | 20 |
| Abdul Qavi | 6 | 22 | 20 |
| Fatima | 6 | 22 | 20 |
| **Total** | **24** | **94** | **80** |

Product and technical story points are tracked separately
to avoid double-counting. Estimated hours exclude Scrum
ceremonies, reviews and release preparation.

## 7. Development Plan

| Phase | Emaan | Ahmed | Abdul Qavi | Fatima |
|---|---|---|---|---|
| Foundation | TECH-01 | TECH-11, 12 | TECH-13, 14 | TECH-19, 20 |
| Core Development | TECH-02, 03, 04 | TECH-07, 08 | TECH-15, 16 | TECH-22, 23 |
| Concurrency | TECH-05 | TECH-09, 10 | TECH-18 | TECH-21, 24 |
| Final Integration | TECH-06 | Integration Support | TECH-17 | Integration Support |

TECH-01 establishes the shared interfaces required by
the team. Independent modules can be developed in
parallel once their interfaces are agreed.

## 8. Sprint Timeline

| Date | Planned Activity |
|---|---|
| 2 Dec | Sprint planning and repository setup |
| 3 Dec | Architecture, shared interfaces and infrastructure |
| 4 Dec | Core module implementation |
| 5 Dec | Module testing and initial pull requests |
| 6 Dec | Worker pool, IPC and CLI integration |
| 7 Dec | System testing, Valgrind and bug fixes |
| 8 Dec | Sprint review and v0.1 release |

## 9. OS Core Architecture

    Standalone CLI
          |
    Judge Daemon
          |
    FIFO Job Queue
          |
    Worker Pool
          |
    +-----+-----+
    |     |     |
    W1    W2    W3
          |
    Compilation
          |
    Execution and Resource Limits
          |
    Output Comparison and Verdict
          |
    Process and Resource Cleanup
          |
    Evaluation Result

The daemon manages the queue and worker processes.
Each worker independently compiles, executes and
evaluates its assigned submission.

Workers reap their compiler and execution children,
while the daemon reaps its worker processes.

## 10. Operating System Concepts

| Concept | Mechanism |
|---|---|
| Process Creation | fork() |
| Program Execution | execve() |
| Process Synchronization | waitpid() |
| IPC | pipe(), read(), write() |
| I/O Redirection | dup2(), close() |
| Non-blocking I/O | fcntl(), poll() |
| Resource Limits | setrlimit(), getrlimit() |
| Signal Handling | sigaction(), kill() |
| Process Groups | setpgid() |
| Job Scheduling | FIFO queue and fixed worker pool |

## 11. Testing Plan

| ID | Test Scenario | Expected Result |
|---|---|---|
| TC-01 | Correct program and output | Accepted |
| TC-02 | Incorrect program output | Wrong Answer |
| TC-03 | Source code with syntax errors | Compilation Error |
| TC-04 | Infinite loop | Time Limit Exceeded |
| TC-05 | Program exceeding wall-clock limit | Terminated with TLE |
| TC-06 | Excessive memory allocation | Limit enforced |
| TC-07 | Program causing segmentation fault | Runtime Error |
| TC-08 | Five jobs submitted to three workers | All jobs processed |
| TC-09 | Invalid submission | Rejected without crashing |
| TC-10 | Repeated program execution | No persistent zombies |
| TC-11 | Valgrind verification | No definite or indirect leaks |
| TC-12 | Docker execution | OS core runs successfully |
| TC-13 | Automated build and tests | CI passes |

## 12. Risks and Mitigation

| Risk | Mitigation |
|---|---|
| Module integration conflicts | Agree on shared interfaces early |
| Pipe deadlocks | Use non-blocking I/O and poll() |
| Runaway processes | Enforce resource limits and watchdog |
| Zombie processes | Assign clear waitpid() ownership |
| Worker failure | Detect failure and resolve affected jobs |
| Memory and descriptor leaks | Perform repeated tests and Valgrind checks |
| Schedule delays | Parallel development and regular stand-ups |
| Unsafe code execution | Restrict Sprint 1 to controlled submissions |

## 13. Scrum and Development Workflow

- Maintain all sprint work on the GitHub Projects board.
- Conduct asynchronous stand-ups twice per week.
- Create issue-specific branches from develop.
- Use conventional commit messages.
- Require reviewed pull requests before merging.
- Update issue status throughout development.
- Conduct the sprint review during the scheduled lab.
- Complete the retrospective within one day of review.

## 14. Definition of Done

- [ ] All acceptance criteria satisfied.
- [ ] Relevant system call return values checked.
- [ ] Module and integration tests passed.
- [ ] Code reviewed and approved by another member.
- [ ] Changes merged into main through reviewed PRs.
- [ ] GitHub Actions build and tests passing.
- [ ] Implementation runs inside Docker.
- [ ] Relevant documentation updated.

## 15. Sprint Review and Release Checklist

- [ ] Standalone OS core builds using make.
- [ ] Compilation and execution demonstrated.
- [ ] CPU and memory limits demonstrated.
- [ ] Concurrent worker-process pool demonstrated.
- [ ] Verdict generation verified.
- [ ] Zombie prevention and resource cleanup verified.
- [ ] Valgrind and automated test results recorded.
- [ ] Docker environment verified.
- [ ] All required changes merged into main.
- [ ] Release v0.1 created.
- [ ] Sprint review completed.
- [ ] Retrospective recorded in docs/retros/sprint-1.md.

## 16. Individual Implementation Guides

Every member must read their implementation guide
before beginning development.

| Member | Responsibility | Guide |
|---|---|---|
| Emaan Binte Abbas | Architecture and Core OS | [Implementation Guide](sprint-1/emaan.md) |
| Ahmed Majid | Compilation, IPC and Infrastructure | [Implementation Guide](sprint-1/ahmed.md) |
| Abdul Qavi | Verdicts and Reliability | [Implementation Guide](sprint-1/abdul-qavi.md) |
| Fatima | Job Management and CLI | [Implementation Guide](sprint-1/fatima.md) |

Members should follow their task priorities, coordinate
shared interfaces and report blockers through the
Sprint 1 stand-up issue.

The guides support the GitHub issues and do not replace
their acceptance criteria.
