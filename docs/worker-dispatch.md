# TECH-21 — Worker Availability and FIFO Job Dispatch

## Purpose

The dispatcher connects the validated TECH-19 jobs and the TECH-20 FIFO queue
to the fixed worker pool. The daemon owns worker records, assignments and
the queue; workers receive jobs through IPC instead of accessing the queue.

## Assignment and result lifecycle

1. Inspect the oldest waiting job.
2. Find an IDLE worker with a valid PID and no current assignment.
3. Reserve the worker as BUSY and record its job ID before sending.
4. Serialize the job, frame a JOB message and send it on the worker's job FD
   using the TECH-10 interfaces.
5. If the send returns WOULD_BLOCK, retain the frame and byte offset and
   resume the same assignment on writable-channel readiness. The queue front
   remains reserved until the complete frame is sent.
6. On SUCCESS, confirm the queue removal while retaining the active ID.
   TECH-22 records the assigned worker; the status advances to COMPILING
   only after a confirmed progress notification.
7. On the worker's result channel, validate the assigned job ID, supplied
   worker ID (when present), terminal job status and non-pending verdict.
   Release the active queue ID, store the result and mark the worker IDLE.
8. Dispatch another queued job when possible. Results may arrive out of order.

No worker may receive two active assignments. Full worker utilization leaves
the remaining jobs queued. No polling or sleeping occurs in the dispatcher:
the daemon event loop should invoke it on new jobs, completed results, worker
failures and writable-channel readiness.

## Failure and shutdown policy

- An unsuccessful transmission resolves the selected job as FAILED/IE and
  marks the worker STOPPED. Even a partial transmission is never retried on
  another worker, avoiding duplicate processing. Other jobs remain queued.
- A mismatched, duplicate or nonterminal result is rejected without changing
  the assignment. The event loop can report or handle the protocol error.
- On worker termination, call the failure handler before the pool clears
  the assignment. It resolves the assigned job as FAILED/IE and releases its ID.
- The pool is responsible for closing channels, terminating/quarantining
  failed workers and collecting their process status. No automatic replacement.
- Shutdown resolves a pending partial send first, closes queue admission and
  cancels waiting submissions. Active workers must be drained or stopped by
  the pool and their assignments resolved by the failure/result handlers.

## Files and integration

- `include/dispatcher.hpp`, `src/dispatcher.cpp`: persistent dispatcher and
  testable transport abstraction using shared WorkerInfo and EvaluationResult.
- `src/dispatcher_ipc.cpp`: adapter to WorkerPool and TECH-10 framing/sending.
- `include/daemon.hpp`, `src/daemon_dispatch.cpp`, `src/daemon.cpp`: daemon
  hooks for dispatch, result handling, worker failure, and status recording.
- `tests/test_dispatcher.cpp`: simulated worker and transport tests.

The original architecture's stateless dispatch declarations are replaced by
a persistent Dispatcher instance so partial IPC frames can survive event-loop
iterations and active queue IDs can be released on completion.

TECH-05 and TECH-10 source implementations and the daemon event loop are not
present in the base develop branch. The adapter and daemon hooks compile
against the existing headers; real process-pool and IPC integration must
be linked and exercised when those modules arrive. The event loop must feed
deserialized results with the actual channel's worker ID, respect pending
writable readiness, and arrange safe SIGPIPE handling for closed pipes.
The standalone architecture-stage main is intentionally unchanged.

## Verification

Run from the repository root:

```bash
make
make check
make test-dispatcher
make test
```

The focused target tests FIFO assignment to three simulated workers,
excess jobs, busy/stopped exclusion, out-of-order completion, worker reuse,
invalid and duplicate results, partial writes, failed transmissions,
worker termination, 100 repeated jobs and shutdown. Tests use controlled
temporary C++ source files validated by TECH-19.

Docker verification command (run after building the image):

```bash
docker build -t judgebox-core:tech21 .
docker run --rm judgebox-core:tech21 make test-dispatcher
```

Record actual Docker and CI results separately; passing simulated tests does
not establish real multi-process IPC behavior.
