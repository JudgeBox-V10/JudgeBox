# TECH-19 — Structured Submission Jobs and Input Validation

## Purpose

The job module prepares and validates C++ submissions before daemon admission.
It uses the existing TECH-01 structures in `include/types.hpp`; it does not
introduce a competing Job or ResourceLimits type.

## Shared job fields

| Field | Purpose |
|---|---|
| `id` | Unique daemon-assigned submission identifier |
| `sourcePath` | Path to the submitted C++ source file |
| `language` | Supported language (currently `cpp`) |
| `input` | Test-case standard input, including an empty string |
| `expectedOutput` | Optional expected output; an empty string is valid, while `std::nullopt` is missing output |
| `limits` | Execution resource configuration |
| `workspacePath` | Submission workspace, assigned during workspace integration |
| `status` | Current job lifecycle state |
| `submittedAtMs` | Submission timestamp in milliseconds since the Unix epoch |

## Public interface

The following functions are declared in `include/job.hpp` and implemented in
`src/job.cpp`.

- `createJob(Job, const JudgeConfig&, std::string&)`: prepares a new job and
  returns an optional validated Job. A failed submission returns
  `std::nullopt` and a meaningful error message.
- `validateJob(const Job&, const JudgeConfig&, std::string&)`: validates an
  existing job without changing its identifier or other fields.
- `generateJobId()`: creates a process-ID and atomic-counter based identifier.
  New IDs are generated at admission; workers must retain the assigned ID.
- `currentTimestampMs()`: returns the current timestamp.

## Submission preparation

1. Construct a Job from the submission data. Leave its ID empty; set the
   execution limits explicitly, or use the configured defaults.
2. Call `createJob` with the daemon configuration.
3. The module assigns a unique ID, sets the initial status to `QUEUED` and
   records the arrival timestamp.
4. Validation checks the language, source path, expected output, submission
   sizes and execution limits. Source access is verified using Linux file
   operations, and the opened descriptor is closed.
5. On success, the source path is made absolute and the validated job is
   returned. On failure, do not enqueue the submission.

Example (the source file must exist and be readable):

```cpp
#include "job.hpp"

judgebox::JudgeConfig config;
judgebox::Job submission;
submission.sourcePath = "submissions/example.cpp";
submission.language = "cpp";
submission.input = "4 6\n";
submission.expectedOutput = "10\n";
submission.limits = config.defaultLimits;

std::string error;
auto job = judgebox::createJob(submission, config, error);
if (!job) {
    // Report error; do not enqueue.
} else {
    // Pass *job to the FIFO admission path when integrated.
}
```

## Configurable limits

These admission limits are independent of the execution resource limits
enforced by TECH-04.

| JudgeConfig field | Default |
|---|---:|
| `maxSourceBytes` | 1 MiB |
| `maxInputBytes` | 1 MiB |
| `maxExpectedOutputBytes` | 1 MiB |

All three are measured in bytes and must be positive. An explicit empty input
or expected output is permitted. Resource settings are checked using the
existing `validateLimits()` implementation.

`compileTimeoutMs` defaults to 15000 ms. An optional per-job compilation
timeout must be positive and no greater than this configured ceiling.
`maxIpcMessageBytes` defaults to 8 MiB. Per-job stdout and stderr limits
must not exceed that value. Configuration validation also checks the
configured input, expected-output and compiler-output limits against it.

## Error handling and scope

The module rejects unsupported languages, missing output, invalid paths,
missing sources, non-regular or unreadable files, oversized submissions, invalid
resource limits, and caller-provided IDs for new submissions. It does not
modify the supplied source file or execute submitted code.

The source check is not a security sandbox or an immutable source snapshot.
Workspace management must establish submission-owned files before actual
execution. The daemon must enforce unique IDs when accepting previously
constructed jobs, and maintain the same ID through queueing and IPC.

## Build and testing

From the repository root:

```bash
make
make check
make test-job
make test
```

The dedicated tests cover valid jobs, 100 unique IDs, empty input/output,
missing or invalid source paths, unsupported languages, missing expected
output, invalid CPU and memory limits, caller-supplied IDs and oversized
source, input and expected output.

`make test-job` runs the dedicated job tests. These include compilation
timeout and IPC output-limit checks, timestamp bounds, size boundaries,
and file permissions where the current user can exercise them. The
permission check is skipped when running as root.

## Integration status

| Dependency | Remaining verification |
|---|---|
| TECH-20 FIFO queue | Admit only validated jobs and prevent duplicate IDs |
| TECH-10 worker IPC | Round-trip every Job field, including limits and ID |
| TECH-22 configuration and job status | Load configured admission limits and manage lifecycle transitions |
| TECH-23 workspace | Assign and maintain submission-owned workspace and source files |
| TECH-24 standalone CLI | Collect submission inputs and report validation failures |
| TECH-06 daemon integration | Connect and verify the complete admission and evaluation path |

## Additional Validation and Docker Verification

| Test Scenario | Expected Result | Actual Result | Status |
|---|---|---|---|
| Source exactly at size limit | Accepted | | |
| Input exactly at size limit | Accepted | | |
| Expected output exactly at size limit | Accepted | | |
| Zero source size limit | Rejected | | |
| Zero input size limit | Rejected | | |
| Zero expected output size limit | Rejected | | |


Docker, CI and integrated queue/IPC tests must be verified separately before
claiming the full TECH-19 acceptance criteria are satisfied.
