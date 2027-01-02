# TECH-34 — Submission API, Validation and Result Persistence

## Endpoints

### POST /api/submissions
Requires an authenticated student session (the existing HttpOnly `judgebox_session` cookie). The student ID comes exclusively from the verified session.

```json
{
  "problemId": "UUID",
  "language": "cpp",
  "sourceCode": "#include <iostream>\nint main() { std::cout << 10; }"
}
```

Only `cpp` is accepted. Source code must be non-empty and at most 256 KiB. The problem must exist. Test input and expected output are loaded from trusted database test-case records, not from the request.

An optional `Idempotency-Key` header (1–128 characters; letters, digits, dot, underscore, colon and hyphen) makes client retries safe per student. Reusing a key with different source or problem returns HTTP 409.

A new submission is committed with status `QUEUED` and returns HTTP 202 with its UUID. A matching idempotent replay returns HTTP 200 and the original submission.

### GET /api/submissions/:id/status
Requires authentication and returns only a submission owned by the authenticated user. Unknown and non-owned identifiers both return HTTP 404.

## Lifecycle and verdicts

Lifecycle status is separate from evaluation verdict:
- Status: `QUEUED`, `COMPILING`, `RUNNING`, `COMPLETED`, `FAILED`
- Verdict: `AC`, `WA`, `CE`, `TLE`, `RE`, `IE`

Student-facing outcomes (including CE, WA, TLE and RE) are completed evaluations. IE is stored as an internal failure.

## Persistence and background collection

Submission creation is committed before responding. A bounded collector scans pending records in batches, retrieves trusted test cases, submits the job through the evaluation-service interface, and polls for a result. A daemon-acceptance timestamp prevents routine re-submission after acknowledgement. The stable submission UUID is the daemon request identifier; TECH-29 must deduplicate a retry if a socket acknowledgement is lost.

Final verdict, terminal status and per-test measurements/diagnostics are persisted in a PostgreSQL transaction. Unique constraints and a terminal-state lock make repeated result delivery idempotent. The collector scans persisted pending jobs on startup to recover after backend restart.

Settings: `RESULT_COLLECTOR_INTERVAL_MS`, `RESULT_COLLECTOR_BATCH_SIZE` (1–100), and `RESULT_COLLECTOR_CONCURRENCY` (1–10).

## TECH-29 integration boundary

The concrete Unix-domain-socket transport is owned by TECH-29. TECH-34 exposes an injectable evaluation-service contract (`submitEvaluation` and `getEvaluationResult`) and leaves jobs queued if the adapter is unavailable. The TECH-29 implementation must be configured through `configureEvaluationService()` during startup before end-to-end judging is enabled. The Node.js backend never executes student code.
