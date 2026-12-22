# TECH-20 — FIFO Submission Queue and Queue Management

## Purpose and ownership

The daemon maintains a bounded First-In, First-Out waiting queue. Workers
must receive jobs through IPC; they must not modify this queue. The existing
TECH-01 JobQueue interface and shared Job/JobStatus types are retained. The
basic FIFO operations build on Fatima's original queue implementation in
PR #59, extended with TECH-19 validation, active identifier tracking,
dispatch confirmation and cancellation.

The daemon event loop is the single owner. There is no mutex because queue
operations must not be called concurrently or directly from a signal handler.

## Configuration

The preferred constructor is `JobQueue(const JudgeConfig&)`. It uses
`maxQueueSize` (default 100) and the TECH-19 admission limits from the same
configuration. The original size_t constructor remains supported with default
validation settings. A zero or negative configured capacity admits no jobs.
Capacity counts waiting jobs, not jobs already assigned to workers.

## Operations

| Operation | Behaviour |
|---|---|
| enqueue(job, error) | Checks admission state, job status, active ID, capacity and TECH-19 validation; appends a valid job |
| front() | Returns the oldest waiting Job without removing it, or nullptr |
| dequeue() | Removes and returns the oldest job, retaining its ID as dispatched until released |
| confirmDispatch(id, error) | Removes the front job only if the ID matches, after successful transmission |
| releaseDispatched(id, error) | Releases the active ID after an assigned job is resolved |
| empty(), size(), full() | Inspect waiting queue state |
| isClosed() | Reports that shutdown has closed admission |
| cancelPending() | Closes admission and returns all waiting jobs in order with FAILED status |
| clear() | Legacy removal of waiting jobs; does not reopen admission or release assigned jobs |

Invalid operations return false or an empty optional and include an error
message where the interface accepts one. A rejected insertion does not mutate
the queue. Releasing a waiting or unknown ID is rejected. Identifiers, input,
expected output, resource configuration and timestamps are preserved.

## Daemon admission and status

`JudgeDaemon::submitJob()` accepts prepared jobs created through TECH-19.
The daemon records the job and enqueues it using the same configuration,
rolling back its record when admission fails. The daemon's job map rejects
IDs already known during the session, even after they are completed; the
queue additionally tracks waiting and dispatched IDs. The queue accepts
only QUEUED jobs. The standalone daemon constructor now passes the shared
configuration to JobQueue rather than only its capacity.

The existing `getJobStatus()` interface reads the daemon's job records.
`requestShutdown()` cancels waiting jobs, records FAILED status and an IE
evaluation result with an explicit cancellation message. This uses the
existing enums rather than introducing a new cancellation status. Worker
shutdown, status transitions and result processing still belong to their
respective integration modules.

## Dispatch contract (TECH-21 and TECH-10)

1. Find an idle worker. If all workers are busy, do not remove the front job.
2. Inspect front() and encode the job for that worker. Retain the worker's
   pending transmission state across partial writes.
3. Confirm dispatch only when the complete IPC message was sent successfully.
4. On a known failed transmission, do not confirm the queue removal. Resolve
   any partial or ambiguous send before retrying to avoid duplicate execution.
5. Reserve the worker and retain the dispatched identifier until a matching
   result or explicit worker failure is resolved; then releaseDispatched().
6. During controlled shutdown, call cancelPending() for waiting submissions
   and separately resolve active workers.

The queue itself does not determine actual worker availability or transmit
IPC messages. Its front/confirm/release operations provide the contract for
the dispatcher.

## Build and tests

```bash
make
make check
make test-job-queue
make test
```

The dedicated test suite covers empty access, FIFO ordering, front inspection,
capacity, invalid submissions, duplicate waiting and dispatched IDs, custom
validation limits, simulated busy workers, dispatch confirmation, failed-send
retention, ordered cancellation, closed admission and 100 repeated
admission/removal cycles.

The simulation verifies queue behaviour only. Real worker/IPC dispatch,
daemon shutdown and final status transitions require TECH-05, TECH-10,
TECH-21, TECH-22 and TECH-06 integration testing. The daemon admission and
cancellation code is included in compilation checks; the complete daemon
cannot be linked or run until worker-pool implementation is available.

Verification in the Linux test workspace: `make`, `make check` and
`make test` all passed. The run reported 11 passing queue test groups,
22 passing job-validation checks, 20 passing compiler checks and 21 passing
regression checks. Worker dispatch scenarios in the queue tests are
simulations, not actual IPC transmissions.

## Docker verification

After building the project image, run:

```bash
docker build -t judgebox-core:tech20 .
docker run --rm judgebox-core:tech20 make test-job-queue
```

Record actual Docker and GitHub Actions results before marking those
checks complete.
