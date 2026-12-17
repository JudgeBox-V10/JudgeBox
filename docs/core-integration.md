# TECH-06 — Core Integration and Process-Group Termination

## Evaluation lifecycle
The default `make` target links all OS-core modules. Start `./judgebox`
(or supply `--config config/judgebox.conf`). The terminal event loop polls
input and services the daemon without waiting for an evaluation to finish.
The daemon owns the queue, worker records and result registry. Valid jobs
are dispatched oldest first through nonblocking framed IPC; one worker
owns one assignment at a time. Workers create isolated workspaces,
compile, execute under configured limits, compare output and generate
verdicts. The daemon validates the assignment ID before storing results.
Stage notifications are not fabricated: without live progress IPC the
registry reports QUEUED until a confirmed terminal result, while worker
inspection shows BUSY and its assigned submission.

## Process ownership and shutdown
- Workers, compilation processes and execution processes use distinct
  process groups. Group signals require an unreaped, directly owned
  group leader; invalid or unrelated IDs are rejected.
- The compiler retains its leader until diagnostic draining and timeout
  signalling finish. The executor uses the shared watchdog and reaping
  interfaces. Workers reap adopted evaluation descendants before removing
  normal workspaces.
- SIGINT/SIGTERM handlers only set a signal-safe flag. The normal event
  loop stops admission, cancels waiting/partially sent jobs as IE, closes
  worker job channels (EOF notification), and allows fully dispatched jobs
  to finish under their configured compilation/execution deadlines.
- Result channels are drained during shutdown, including buffered results
  from exited workers. Workers are then reaped and descriptors closed.
- The Linux daemon is a child subreaper. If a worker unexpectedly dies,
  its assignment is resolved as IE; adopted descendants are verified
  through waitid and terminated/reaped without signalling unrelated
  processes. An interrupted workspace may remain for operator inspection;
  the daemon does not delete paths whose ownership it cannot establish.
- The daemon is a single-owner process, not a library for arbitrary
  unrelated child processes. Automatic worker replacement is not included.
  This is a controlled educational execution engine, not a security
  sandbox for hostile public code.

## Demonstration
From the repository root:
```sh
make clean
make
./judgebox
```
At the terminal, try `submit tests/fixtures/addition.cpp tests/fixtures/addition.in tests/fixtures/addition.out`.
Copy the printed submission ID into `result ID --output` after evaluation.
Use `workers`, `queue`, and `status ID` to inspect state, then `exit`.

## Verification
```sh
make check
make test-core-integration
make test-signal-handler
make test
docker build -t judgebox-core:tech06 .
docker run --rm judgebox-core:tech06 make test-core-integration
```
The core integration test uses real compiler and execution child processes,
covers FIFO scheduling, standard input/output, AC/WA/CE/RE/TLE, memory
restrictions, signal shutdown, pending cancellation, worker failure,
workspace cleanup and process reaping. Docker and hosted CI results
must be recorded only after running them.
