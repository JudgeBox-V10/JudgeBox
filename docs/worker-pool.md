# TECH-05 — Persistent worker process pool

The daemon owns a fixed set of 1–8 worker processes (default 3) and their
authoritative WorkerInfo records. Startup creates two private non-blocking
close-on-exec pipes per worker, plus a temporary startup acknowledgement pipe.
The daemon records unique logical IDs and PIDs. The child retains only its own
job/result/startup descriptors and standard streams. A successful acknowledgement
confirms initialization. Partial initialization closes channels and reaps
previously started workers.

## Evaluation lifecycle

For each received JOB frame, the persistent worker:

1. Deserializes and revalidates the shared Job, rejecting caller-owned workspaces.
2. Initializes its private TECH-23 workspace and copies the source.
3. Calls the US-05 compiler and skips execution on compilation failure.
4. Calls TECH-02 for successful compilation. The executor applies TECH-03/04
   time and resource limits and uses TECH-08/09 standard streams.
5. Generates a verdict using TECH-14/15. Student outcomes are COMPLETED;
   infrastructure errors are FAILED.
6. Confirms no evaluation children remain, removes the owned workspace, and
   sends a structured RESULT frame including the original ID and worker ID.
7. Returns to its receive loop. Ordinary CE, WA, RE, TLE and AC outcomes do not
   replace the persistent worker.

Workers are Linux child subreapers. The compiler and executor collect their
direct children; the worker observes any remaining adopted descendants without
consuming status and reaps each specific PID using TECH-16. If live adopted
children remain at evaluation completion, the worker terminates them and
waits for a bounded interval; workspace removal requires confirmation of no
remaining children. Failed cleanup returns IE and stops worker reuse.

## IPC contract (TECH-10 interface)

This branch implements the existing worker_ipc.hpp declarations because
develop did not contain worker_ipc.cpp. The protocol transfers fields, not C++
memory layouts. Frame: eight-byte little-endian payload length, one-byte
MessageType, then payload. Job/Result numeric fields are fixed-width,
strings are length-prefixed and optionals have explicit presence flags.
Binary strings and intentionally empty expected outputs are preserved.
Invalid/truncated or oversized frames are rejected.

IPCBuffer preserves partial reads/writes and its configured maxFrameBytes
bound. Send/receive transfer at most a bounded chunk per call and return
WOULD_BLOCK for partial transmission or backpressure. SIGPIPE is handled
locally without changing global worker signal settings. The worker waits on
poll when necessary. The daemon's existing TECH-21 adapter passes the
configured frame limit and retains FIFO assignment ownership.

If result encoding exceeds the configured frame limit, the worker sends
a small IE result carrying the same ID when possible; otherwise it exits
with a channel failure. Live COMPILING/RUNNING notifications are not sent:
TECH-06 should not invent them. The final result contains confirmed stages.

## Daemon ownership and shutdown

The daemon should call dispatchNextJob(), retry partial sends on readiness,
receiveResult(workerId, ...) on readable channels, and pass terminal results
to its existing dispatcher/status hooks. The pool does not independently mark
workers idle after receiving a result: the dispatcher verifies the assignment
and updates the authoritative state. Drain readable result channels before
processing worker-exit notifications; a stopped worker's result read descriptor
is retained until EOF/error. checkWorkers uses one ManagedChild per persistent
worker and preserves currentJobId on unexpected exit for TECH-21/22 resolution.

Shutdown closes admission and job channels; workers finish received jobs and
exit on EOF. The pool concurrently drains result channels so a large result
cannot block shutdown. takeShutdownResults() returns completed results read
during shutdown; the daemon must reconcile these and all outstanding IDs with
the status registry. The default grace deadline is 30 seconds; the overload
accepts a custom deadline. If a job exceeds it, shutdown returns false and
retains the live worker records for retry. It does not blindly SIGKILL an
active worker and abandon its separate process group.

The daemon must keep the pool alive and retry until it completes or implement
coordinated active-child cancellation under TECH-06. Unexpected SIGKILL of an
active worker can still strand its descendants/workspace; cross-process
ownership recovery and authoritative failure reconciliation remain TECH-06
work. No automatic replacement is implemented. The worker subreaper model
assumes one job at a time and controlled submissions; this is not a security
sandbox against hostile same-UID processes. Fork failure paths are implemented
but not fault-injected; partial initialization testing uses actual pipe failure.

## Tests

```bash
make
make check
make test-worker-pool
make test
```

The pool test uses actual compiled submissions, production dispatcher and IPC,
three concurrent workers and FIFO queueing, all ordinary verdicts, large framed
messages, 100 repeated submissions, idle and active shutdown, PID/descriptor
ownership, actual partial pipe failure, and unexpected idle-worker exit.
The CLI/daemon event loop remains TECH-06 work. Docker and CI verification
must be recorded separately.

This implementation uses the TECH-02 execution engine from merged PR #57.
The latest develop history and shared interfaces are preserved.
