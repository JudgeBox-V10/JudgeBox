
# JudgeBox — OS Core Architecture

## 1. Overview

JudgeBox is an automated programming evaluation system that uses Linux operating system concepts to compile, execute and evaluate submitted C++ programs.

The OS core is implemented in C++17 using POSIX system calls.

The following describes the standalone OS core originally established in Sprint 1. The current integrated stack adds React/Nginx, Express and PostgreSQL. The browser talks only to the backend, which stores immutable submission snapshots and results and communicates with the C++ daemon over a Unix domain socket. See the full [README](../README.md) and [evaluation verification](evaluation-verification.md).

## 2. System Architecture

```text
             Command-Line Interface
                       |
                 Judge Daemon
                       |
          +------------+------------+
          |            |            |
      Job Queue    Dispatcher   Job Records
                       |
                  Worker Pool
                       |
          +------------+------------+
          |            |            |
       Worker 1     Worker 2     Worker 3
          |            |            |
          +------------+------------+
                       |
              Evaluation Pipeline
                       |
              Workspace Creation
                       |
                  Compilation
                       |
                   Execution
                       |
              Output Comparison
                       |
              Verdict Generation
                       |
                    Cleanup
                       |
               Evaluation Result
```

## 3. Module Responsibilities

| Module | Responsibility |
|---|---|
| types | Shared data structures and enumerations |
| daemon | Central system controller |
| compiler | Compilation using fork and exec |
| executor | Execution of compiled programs |
| limits | CPU, memory and resource restrictions |
| watchdog | Wall-clock deadline monitoring |
| pipes | Standard input, output and error redirection |
| io_handler | Non-blocking pipe communication |
| process_status | Interpretation of termination status |
| process_control | Process-group management and termination |
| cleanup | Child reaping and descriptor cleanup |
| job | [Submission validation and identification](job-validation.md) |
| job_queue | [FIFO submission queue](job-queue.md) |
| worker_pool | Worker-process creation and lifecycle |
| dispatcher | Assignment of jobs to available workers |
| worker_ipc | Communication between daemon and workers |
| workspace | Submission directory management |
| config | Configuration initialization and validation |
| job_status | Submission lifecycle management |
| comparator | Program output comparison |
| verdict | Final evaluation verdict generation |
| cli | Terminal commands and result presentation |

## 4. Process Architecture

The daemon creates a fixed number of persistent worker processes.

Each worker handles one submission at a time.

Workers create separate child processes for compilation and execution.

The daemon is responsible for reaping worker processes.

Each worker is responsible for reaping its compilation and execution children.

Each compilation or execution operation uses a separate process group where appropriate.

Process-group termination is used to stop runaway processes that remain within the managed group.

## 5. Submission Lifecycle

A submission normally follows these stages:

QUEUED -> COMPILING -> RUNNING -> COMPLETED

Compilation errors may skip the RUNNING stage.

Internal system failures result in the FAILED state.

A completed submission may have any valid student evaluation verdict, including a wrong answer or compilation error.

## 6. Evaluation Verdicts

| Verdict | Meaning |
|---|---|
| PENDING | Evaluation has not finished |
| AC | Accepted |
| WA | Wrong Answer |
| CE | Compilation Error |
| TLE | Time Limit Exceeded |
| RE | Runtime Error |
| IE | Internal Error |

Verdicts are generated using compilation results, execution results and output comparison.

## 7. Inter-Process Communication

The daemon communicates with each worker through dedicated pipes.

Each worker has:

- A pipe for receiving submission jobs.
- A pipe for returning evaluation results and status updates.

Messages use serialization and length-prefixed framing.

The protocol must support partial reads, partial writes, closed connections and invalid messages.

Submitted programs communicate with workers through separate stdin, stdout and stderr pipes.

Non-blocking I/O and poll are used to prevent communication from blocking deadline monitoring.

## 8. Resource Limits

The following are proposed default settings:

| Resource | Default |
|---|---|
| Worker processes | 3 |
| Waiting queue capacity | 100 |
| Compilation timeout | 15 seconds |
| CPU soft limit | 2 seconds |
| CPU hard limit | 3 seconds |
| Wall-clock execution limit | 5 seconds |
| Virtual address space | 128 MiB |
| Maximum individual file size | 5 MiB |
| Open file descriptor limit | 64 |
| Standard output capture limit | 1 MiB |
| Standard error capture limit | 64 KiB |
| Compiler diagnostics limit | 64 KiB |
| Watchdog interval | 10 milliseconds |
| Maximum submission source size | 1 MiB |
| Maximum test input size | 1 MiB |
| Maximum expected output size | 1 MiB |

Resource restrictions are applied inside the execution child before exec.

Output capture limits are enforced separately from file size limits.

## 9. Operating System Concepts

| Concept | Application |
|---|---|
| Process creation | fork() |
| Program execution | execve() |
| Process synchronization | waitpid() |
| Inter-process communication | pipe(), read(), write() |
| I/O redirection | dup2() |
| Non-blocking I/O | fcntl(), poll() |
| Resource management | setrlimit() |
| Process groups | setpgid() |
| Signal management | kill(), sigaction() |
| File descriptor management | close() |
| Temporary directories | mkdtemp() |
| Zombie prevention | Child-process reaping |

## 10. Error Handling

- System call return values must be checked.
- Interrupted system calls must be handled appropriately.
- Invalid submissions must be rejected.
- Failed worker initialization must trigger partial resource cleanup.
- Each child must have one designated reaper.
- File descriptors must have clear ownership.
- Failed IPC operations must not silently lose submissions.
- Shutdown must resolve queued and active jobs.
- Timeout verdicts must be based on reliable termination evidence.

## 11. Build System

Build the current architecture-stage executable:

```bash
make
```

Compile all existing source modules:

```bash
make check
```

Run the executable:

```bash
make run
```

Remove generated build files:

```bash
make clean
```

The build system supports separate compilation and automatic header dependency tracking.

During architecture development, incomplete modules are compiled separately until their dependencies are implemented.

The final integrated executable must link all required OS-core modules.

## 12. Security Considerations

Separate workspaces prevent accidental file conflicts.

Resource limits restrict selected resources consumed by submitted programs.

Process groups assist with process termination.

These mechanisms alone do not provide complete security isolation.

Sprint 1 must use controlled test programs only. Stronger execution isolation is required before accepting public untrusted submissions.

## 13. Current Implementation Status

Shared data structures, module interfaces, initial daemon architecture and the incremental build system have been established.

The actual compilation engine, execution engine, worker pool, IPC protocol, resource enforcement and other module implementations are developed through their respective technical stories.

## TECH-21 dispatcher

The daemon-owned persistent dispatcher reserves idle workers, retains partially
sent IPC frames, confirms FIFO removal after delivery, validates terminal
results and releases active submission identifiers. See [worker dispatch](worker-dispatch.md)
for the integration contract and remaining worker-pool/event-loop dependencies.

## TECH-22 configuration and submission status

The shared JudgeConfig and ResourceLimits types retain the default values.
A validated configuration is passed to the daemon and its queue. A
daemon-owned status registry records assignments separately from confirmed
worker progress, validates final results, and exposes lifecycle queries.
See [configuration and submission lifecycle](configuration-and-job-status.md).

## TECH-24 terminal interface

The single-owner terminal loop advances daemon events and reads commands
using bounded poll/read operations. Command parsing and result presentation
are independent of the worker implementation. The production adapter
calls shared daemon admission, status, queue, worker and shutdown interfaces.
See [CLI usage](cli-usage.md) and [core integration](core-integration.md) for
the integrated build and managed process lifecycle.
