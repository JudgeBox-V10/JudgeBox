# TECH-24 — Standalone Terminal Interface

The CLI accepts controlled C++ source files, submits validated jobs to the
daemon interface and presents queue, worker, status and result information.
It requires no frontend, backend or database.

## Build and start

```bash
make
./judgebox
./judgebox --help
./judgebox --config config/judgebox.conf
```

The default build currently links the terminal, configuration, job
validation and status modules without the unfinished worker core.
It starts normally and supports help/configuration, input validation,
exit and EOF. It explicitly reports that evaluation is unavailable:
submissions are not accepted and no workers, statuses or verdicts are
fabricated in this mode.

Once TECH-02 (execution), TECH-05 (worker pool), TECH-06 (daemon
integration), TECH-10 (IPC) and TECH-23 (workspace) are fully integrated,
build the real daemon-backed application:

```bash
make clean
make INTEGRATED_CORE=1
./judgebox --config config/judgebox.conf
```

The integrated link is intentionally opt-in while its dependencies are
missing. Clean before switching build modes. The daemon's initialize,
processEvents and shutdown implementations must be available, along with
worker and execution code. The CLI never implements a separate evaluator.

## Commands

| Command | Description |
|---|---|
| help | List available commands. |
| submit SOURCE INPUT EXPECTED | Validate and queue a C++ submission. |
| status ID | Show its last confirmed state. |
| result ID | Display the completed evaluation result, if available. |
| result ID --output | Also display captured stdout and stderr. |
| queue | Show waiting count, capacity, admission state and next submission ID. |
| workers | Show worker IDs, PIDs, availability and assigned jobs. |
| config | Show the active configuration. |
| exit | Request controlled shutdown. |

Pass file paths as separate arguments. Use single or double quotes for
paths containing spaces. Backslash escapes are supported outside single
quotes. There is no shell expansion or shell execution.

For INPUT or EXPECTED, a single hyphen means explicitly empty data. To
reference a file actually named "-", use "./-". Empty expected output is
valid, but the expected-output argument itself is mandatory. Files are
read as exact byte strings (including trailing newlines). Input files
must be readable regular files and are bounded by the configured size
limits. Source validation and ID generation reuse TECH-19.

## Demonstration submissions (integrated build only)

Use the already tracked, controlled examples in tests/fixtures:

```text
submit tests/fixtures/addition.cpp tests/fixtures/addition.in tests/fixtures/addition.out
submit tests/fixtures/wrong_answer.cpp - tests/fixtures/wrong_answer.out
submit tests/fixtures/compilation_error.cpp - -
submit tests/fixtures/infinite_loop.cpp - -
submit tests/fixtures/runtime_error.cpp - -
queue
workers
```

Keep the actual submission IDs printed by JudgeBox. Enter status ID or
result ID --output using the printed ID. A result may still be pending;
check again after evaluation. The expected verdicts of these controlled
fixtures are AC, WA, CE, TLE and RE respectively. These are expectations,
not measured end-to-end CLI results on the incomplete core.

To demonstrate multiple jobs, enter the five submit commands without
waiting for individual results. The CLI does not wait for evaluation.
Availability, queue length and completion order depend on the real workers.

Example result format (illustrative values only):

```text
Submission ID: job-123-1
Worker ID: 2
Status: COMPLETED
Verdict: AC (ACCEPTED)
Compilation: Successful
Execution: Successful
Execution Time: 12 ms
CPU Time: unavailable
Peak Memory: unavailable
Total Time: unavailable
Exit Code: 0
Termination Signal: unavailable
Program Output:
10
```

The CLI prints real values from EvaluationResult, including zero when
present, and prints "unavailable" for missing metrics. Student outcomes
AC, WA, CE, TLE and RE are distinct from IE. Diagnostics, time-limit
flags, truncation flags and supplied failure details are displayed.
Control bytes in external text are escaped so captured output cannot
issue terminal control commands.

## Nonblocking terminal and daemon integration

The same owning daemon event loop invokes a bounded event service step,
polls stdin for at most 50 ms and reads available bytes with read().
Incomplete lines are retained, not passed to a blocking getline().
Commands are limited to 64 KiB. EOF (including a final unterminated command)
and exit both invoke backend shutdown. File data reads are bounded and
nonregular files rejected. The CLI itself does not fork or evaluate code.

The production adapter uses JudgeDaemon::submitJob, getJobStatus, getResult,
queue/worker snapshots and requestShutdown/shutdown. TECH-06 must implement
a bounded processEvents() step, including worker result events, progress
messages, dispatch and child failure handling, without blocking indefinitely.
The adapter is compiled by make check, but cannot link with the unfinished
worker modules on this base. No additional daemon thread is created.

## Tests

```bash
make
make check
make test-cli
make test
```

CLI tests reuse the real validation, queue and status modules and inject
explicit simulated worker records and results. They cover quoted paths,
file/input validation, five queued jobs, queue capacity, status and worker
inspection, output/diagnostics presentation, all verdict labels, missing
metrics, partial terminal input, EOF and shutdown. The tests do not claim
that the simulated worker records represent OS processes.

## Docker

```bash
docker build -t judgebox-core:tech24 .
docker run --rm -it judgebox-core:tech24
docker run --rm judgebox-core:tech24 make test-cli
```

The image initially runs the diagnostic CLI. After core integration, build
the integrated executable inside the container with
make clean && make INTEGRATED_CORE=1, then run ./judgebox.

Docker execution of the actual CLI and the real five-job demonstration
remain pending. Use controlled fixtures only: JudgeBox is not yet a
complete sandbox for public untrusted source files.
