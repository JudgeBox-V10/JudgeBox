# Sprint 1 — Fatima

## 1. Sprint Information

| Field | Details |
|---|---|
| Role | OS Core and Job Management Developer |
| Duration | 2–8 December 2026 |
| Technical Tasks | 6 |
| Story Points | 22 |
| Estimated Hours | 20 |

## 2. Your Responsibility

You are responsible for organizing submissions,
maintaining the job queue, assigning jobs to available
worker processes and providing a terminal interface.

Think of your modules as the management system of
JudgeBox. They decide which submission should be
processed next and which worker should receive it.

## 3. Task Priorities

| Order | Issue | Task | Hours |
|---:|---|---|---:|
| 1 | TECH-19 | Job Structures and Validation | 3 |
| 2 | TECH-20 | FIFO Submission Queue | 3 |
| 3 | TECH-22 | Job Status and Configuration | 3 |
| 4 | TECH-23 | Workspace Management | 3 |
| 5 | TECH-21 | Worker Availability and Dispatch | 4 |
| 6 | TECH-24 | Standalone CLI | 4 |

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

Start with TECH-19. Coordinate the common Job structure
with Emaan, then begin developing the queue.

You do not need to wait for the compiler or execution
engine to finish.

## 5. Implementation Instructions

### TECH-19 — Job Structures and Validation

Define the information required for each submission.

A job represents one program submitted for evaluation.

The shared Job structure should contain information
such as:

| Field | Purpose |
|---|---|
| Submission ID | Identifies the submission |
| Source Path | Location of the submitted C++ file |
| Language | Programming language |
| Input | Data provided to the program |
| Expected Output | Correct answer |
| Resource Limits | Execution restrictions |
| Status | Current submission state |
| Workspace | Temporary job directory |

What to do:

- Coordinate the shared Job structure with Emaan.
- Reuse the agreed structure instead of defining
  another incompatible version.
- Validate submission information.
- Check source file paths.
- Validate input sizes and resource limits.
- Detect missing or invalid fields.
- Distinguish empty expected output from missing output.

Expected files:

- src/job.cpp
- include/job.hpp
- tests/test_job.cpp

Testing:

- Create a valid sample job.
- Create a job with missing information.
- Create a job with invalid resource limits.
- Verify that invalid jobs are rejected.

### TECH-20 — FIFO Submission Queue

Develop a queue that stores submissions waiting to
be processed.

FIFO means First In, First Out.

For example:

    Job 1 -> Job 2 -> Job 3

Job 1 should be dispatched before Job 2 and Job 3.

Use the C++ std::queue data structure.

What to do:

- Add new submissions to the queue.
- Access the next submission.
- Remove a submission after successful dispatch.
- Check whether the queue is empty.
- Check the queue size.
- Reject jobs when the queue is full.
- Handle duplicate submission IDs.
- Support pending job cancellation.

The daemon owns the queue. Worker processes receive
jobs through IPC.

Do not assume that processes created using fork()
share the same queue in memory.

Expected files:

- src/job_queue.cpp
- include/job_queue.hpp
- tests/test_job_queue.cpp

Testing:

- Insert five sample jobs.
- Verify that jobs are removed in FIFO order.
- Test an empty queue.
- Test a full queue.
- Test duplicate submission IDs.

### TECH-22 — Job Status and Configuration

Track the current state of every submission.

Supported job states:

| Status | Meaning |
|---|---|
| QUEUED | Waiting for a worker |
| COMPILING | Source code is being compiled |
| RUNNING | Compiled program is executing |
| COMPLETED | Evaluation has finished |
| FAILED | Internal processing failure |

A normal submission may follow this sequence:

    QUEUED -> COMPILING -> RUNNING -> COMPLETED

Compilation errors may skip the RUNNING state.

Only report state changes that actually occurred.
Coordinate progress messages with Ahmed.

Also maintain configurable settings for:

- Number of worker processes.
- Maximum queue capacity.
- Compilation timeout.
- CPU and wall-clock limits.
- Memory limits.
- Output capture limits.

What to do:

- Define the supported job states.
- Validate state transitions.
- Store the agreed configuration values.
- Reject invalid configuration values.
- Provide configuration information to other modules.

Expected files:

- src/job_status.cpp
- include/job_status.hpp
- src/config.cpp
- include/config.hpp

Testing:

- Test valid state transitions.
- Test invalid state transitions.
- Test valid and invalid configuration values.

### TECH-23 — Workspace Management

Every submission needs its own temporary directory
to store source code and generated executables.

Example structure:

    workspaces/
        job-001/
            source.cpp
            program
        job-002/
            source.cpp
            program

Separate directories prevent different submissions
from overwriting each other's files.

What to do:

- Create a unique directory using mkdtemp().
- Generate workspace paths safely.
- Copy the submitted source file into its workspace.
- Provide the workspace path to the compiler.
- Handle file and directory creation failures.
- Remove owned workspaces after processing finishes.
- Clean up partially created workspaces after failures.

Only remove directories created and owned by JudgeBox.
Ensure the relevant processes have stopped before
deleting their workspace.

Expected files:

- src/workspace.cpp
- include/workspace.hpp
- tests/test_workspace.cpp

Testing:

- Create multiple independent workspaces.
- Test submissions containing identical filenames.
- Verify that files do not overwrite each other.
- Verify cleanup after completion and failure.

### TECH-21 — Worker Availability and Dispatch

Assign waiting submissions to available workers.

Each worker should have one of these states:

| State | Meaning |
|---|---|
| IDLE | Available for a job |
| BUSY | Currently processing a job |
| STOPPED | No longer available |

Example:

    Worker 1: BUSY
    Worker 2: IDLE
    Worker 3: BUSY

The next queued submission should be assigned to
Worker 2.

What to do:

- Maintain worker availability information.
- Find an idle worker.
- Select the oldest queued submission.
- Send the job through Ahmed's IPC module.
- Mark the worker as busy.
- Match returned results to submission IDs.
- Mark the worker as idle after completion.
- Handle worker failures.
- Prevent jobs from being silently lost.

Use mock worker records before the actual worker
pool and IPC modules are ready.

FIFO controls dispatch order, not completion order.
Different programs may require different execution times.

Expected files:

- src/dispatcher.cpp
- include/dispatcher.hpp
- tests/test_dispatcher.cpp

Testing:

- Create three mock workers.
- Add five jobs to the queue.
- Verify FIFO dispatch.
- Verify that busy workers receive no additional jobs.
- Verify worker reuse after completion.
- Test worker failure handling.

### TECH-24 — Standalone CLI

Develop the terminal interface used to interact
with JudgeBox during Sprint 1.

Proposed commands:

| Command | Purpose |
|---|---|
| help | Display available commands |
| submit | Submit a C++ program |
| status | Check submission status |
| result | Display evaluation result |
| queue | Display waiting submissions |
| workers | Display worker availability |
| config | Display configuration |
| exit | Shut down the application |

Example interaction:

    JudgeBox > submit sum.cpp input.txt expected.txt
    Submission queued: JOB-001

    JudgeBox > status JOB-001
    Status: RUNNING

    JudgeBox > result JOB-001
    Verdict: Accepted

What to do:

- Display available commands.
- Read and validate user input.
- Convert submissions into Job structures.
- Add valid jobs to the queue.
- Display submission IDs and statuses.
- Display actual evaluation results.
- Handle invalid commands.
- Support graceful application shutdown.

Start by implementing command parsing with simulated
results. Connect the real modules when available.

Do not display invented evaluation results in the
integrated application.

The CLI must not indefinitely block the daemon from
dispatching jobs or collecting worker results.

Expected files:

- src/cli.cpp
- include/cli.hpp
- tests/test_cli.cpp
- docs/cli-usage.md

Testing:

- Submit a controlled C++ program.
- Retrieve its status and actual verdict.
- Submit multiple jobs.
- Test invalid commands.
- Verify clean application shutdown.

## 6. Concepts to Revise

- C++ structures and classes
- std::queue
- FIFO scheduling
- Process states
- Parent and child processes
- Separate process memory
- File and directory management
- mkdtemp()
- Input validation
- Command-line interfaces

## 7. Coordination With Other Members

| Member | Coordination Required |
|---|---|
| Emaan | Job structures, worker records and daemon integration |
| Ahmed | IPC messages and compiler workspace paths |
| Abdul Qavi | Evaluation results and resource cleanup |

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

- [ ] Job structures agreed and implemented.
- [ ] Submission validation functional.
- [ ] FIFO queue functional.
- [ ] Submission statuses tracked correctly.
- [ ] Configuration management functional.
- [ ] Independent workspaces created.
- [ ] Workspace cleanup verified.
- [ ] Worker availability tracked.
- [ ] FIFO job dispatch functional.
- [ ] Standalone CLI functional.
- [ ] Module and integration tests passed.
- [ ] Docker execution verified.
- [ ] Reviewed changes merged into main.
- [ ] Ready for the sprint demonstration.

The task order, filenames and estimated hours are
planning targets. Follow the detailed acceptance
criteria in the assigned GitHub issues.
