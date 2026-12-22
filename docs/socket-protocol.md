# JudgeBox Unix socket protocol v1

This is the contract used by TECH-25 (C++ listener and codec), TECH-26
(nonblocking concurrent stream handling), TECH-27 (daemon/job integration),
and the TECH-29 Node client.

## Framing

Messages are UTF-8 JSON payloads preceded by a four-byte unsigned big-endian
payload length. The length excludes the header. Empty frames are invalid and
the maximum payload is 8 MiB. The stream has no delimiter or trailing NUL.
Receivers must support fragmented frames and multiple frames in one read.

## Envelope and request names

```json
{"version":1,"type":"HEALTH_REQUEST","request_id":"REQ-1","submission_id":null,"payload":{}}
```

`version` is 1. Each request has a fresh `request_id`; IDs are 1–128 ASCII
characters matching `[A-Za-z0-9_.:-]`. Submission requests use a stable
`submission_id` that is reused for status and result lookup. Canonical request
types are `HEALTH_REQUEST`, `SUBMIT_REQUEST`, `STATUS_REQUEST`, and
`RESULT_REQUEST`. The aliases `PING`, `SUBMIT_JOB`, `GET_STATUS`, and
`GET_RESULT` are accepted by the C++ codec.

Submit payload fields are `language` (`cpp`), nonempty `source_code`,
`test_input`, `expected_output`, and optional `limits`. All string fields are
required; empty input and expected output are valid. No path or command field
is accepted.

Allowed positive safe-integer resource-limit fields are exactly:

- `compilation_timeout_ms`
- `cpu_time_seconds`
- `wall_time_ms`
- `memory_mib`
- `file_size_bytes`
- `max_file_descriptors`

Unknown limit fields and fields outside the submit payload are invalid.
TECH-27 applies daemon policy ceilings and validates the final job.

## Responses

Responses echo `version`, `request_id`, and `submission_id` when known.
Successful response types are `HEALTH_RESPONSE`, `SUBMIT_ACK`,
`STATUS_RESPONSE`, and `RESULT_RESPONSE`. `status` is `SUCCESS` for health,
status, and results; a submit acknowledgement has `ACCEPTED`. Errors use
`ERROR_RESPONSE`, `status: ERROR`, and an `error` object with `code` and
`message`.

Health payload: `{"ready":true}`. Submit acknowledgement payload:
`{"job_state":"QUEUED"}`. Status payload uses `job_state` values
`QUEUED`, `COMPILING`, `RUNNING`, `COMPLETED`, or `FAILED`.

Result payload includes `job_state`, verdict (`AC`, `WA`, `CE`, `TLE`, `RE`,
or `IE`), `verdict_description`, `compilation_status`, `execution_duration_ms`,
`exit_code`, `termination_signal`, `actual_output`, `compiler_diagnostics`,
`runtime_diagnostics`, `output_encoding_loss`, truncation flags, and optional
worker/resource measurements. Missing measurements are JSON null. A pending
or mismatched result is an error, not a student verdict.

## Responsibilities

TECH-25 defines framing and JSON validation. TECH-26 owns connection buffers,
partial reads/writes, communication deadlines, and connection cleanup.
TECH-27 validates and stages source, maps stable submission IDs to daemon job
IDs, prevents duplicate execution, and handles queue/status/result state.
TECH-29 correlates responses by request ID, validates echoed identifiers,
enforces backend timeouts, and never blindly retries an uncertain submit.
