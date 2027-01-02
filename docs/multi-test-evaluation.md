# TECH-38: Multi-test execution contract

## Submission model

The daemon continues to accept the original single-test payload:

```json
{
  "version": 1,
  "type": "SUBMIT_REQUEST",
  "request_id": "req-1",
  "submission_id": "submission-1",
  "payload": {
    "language": "cpp",
    "source_code": "#include <iostream>\nint main(){std::cout << 1;}",
    "test_input": "",
    "expected_output": "1"
  }
}
```

Multi-test submissions use `test_cases` instead of the two legacy fields:

```json
{
  "version": 1,
  "type": "SUBMIT_REQUEST",
  "request_id": "req-2",
  "submission_id": "submission-2",
  "payload": {
    "language": "cpp",
    "source_code": "#include <iostream>\nint main(){int n;std::cin >> n;std::cout << n * 2;}",
    "test_cases": [
      { "input": "2", "expected_output": "4" },
      { "input": "3", "expected_output": "6" }
    ]
  }
}
```

A request must use either `test_cases` or the legacy `test_input` / `expected_output` pair, never both. The protocol version remains 1. The daemon accepts 1–100 cases, subject to the configured per-input, per-expected-output and total framed-message limits.

## Execution lifecycle

1. The worker creates one isolated workspace and compiles the source exactly once.
2. If compilation succeeds, the worker invokes the existing executor once per test case.
3. Every invocation is a new child process with its own stdin pipe, stdout/stderr capture, process group, watchdog and resource-limit enforcement.
4. The worker collects and reaps each execution before moving to the next case. A timeout or runtime failure in one case does not skip later cases.
5. The existing output comparator determines each case verdict. The job result contains an ordered result entry for each case.
6. The worker removes the workspace after all child processes have terminated.

Each test inherits the submission's validated resource limits. CPU, wall-clock and memory limits apply separately to each execution; compilation has its own existing compile-time ceiling.

## Aggregate verdict

The job-level verdict is the most severe result across test cases, using this precedence:

`AC < WA < RE < TLE < CE < IE`

The job is marked `FAILED` only for an internal evaluation error (`IE`). Other verdicts produce a completed evaluation. All test cases are attempted after a case-level verdict; a worker/workspace cleanup failure still fails the complete job.

## Result payload

The existing top-level fields remain and describe the first test case for backward compatibility. New fields are:

- `test_case_count`: number of evaluated test cases.
- `test_cases`: ordered array containing `index`, `verdict`, execution duration, CPU time, peak memory, exit code, termination signal and timeout flags.

The per-test response intentionally omits test input, expected output, captured stdout/stderr and internal paths. The full first-case execution remains in the existing legacy top-level fields. Worker IPC stores bounded per-case metrics rather than duplicating potentially large output buffers.

## Compatibility

- Existing clients can continue to send the original single-test payload.
- Existing top-level result fields remain available.
- Worker IPC job/result serialization is updated in lockstep with the daemon and workers; it is an internal format and must not be mixed across binaries from different builds.
