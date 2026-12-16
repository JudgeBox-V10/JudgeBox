# Sprint 1 regression tests

## Requirements

- Linux
- GNU Make
- g++
- Bash
- GNU `timeout`

## Run

From the repository root:

```bash
make test
```

Run only the TECH-19 submission validation tests:

```bash
make test-job
```

See [TECH-19 job validation documentation](../docs/job-validation.md) for test coverage, configuration and pending integration checks.

Run only the TECH-20 FIFO submission queue tests:

```bash
make test-job-queue
```

See [TECH-20 queue documentation](../docs/job-queue.md) for the dispatch
contract and integration limitations.

Run TECH-21's simulated worker dispatch tests:

```bash
make test-dispatcher
```

See [TECH-21 worker dispatch documentation](../docs/worker-dispatch.md)
for coverage and real IPC integration limitations.

Run TECH-22 configuration and lifecycle tests:

```bash
make test-config test-job-status
```

See [TECH-22 documentation](../docs/configuration-and-job-status.md)
for configuration fields and progress notification semantics.

Run the TECH-24 terminal command and result presentation tests:

```bash
make test-cli
```

These tests use shared job validation, queue and status code with explicitly
simulated workers. See [CLI usage](../docs/cli-usage.md) for the commands
and outstanding real-worker verification.

Run TECH-23 workspace lifecycle and compiler/cleanup integration tests:

```bash
make test-workspace
```

See [workspace management](../docs/workspace-management.md) for the ownership
and process completion contract.

Run the real TECH-02 execution and I/O tests:

```bash
make test-executor
```

See [execution engine documentation](../docs/execution-engine.md) for the
process ownership and cleanup contract.

Run real TECH-05 worker, dispatcher, IPC and evaluation tests:

```bash
make test-worker-pool
```

See [worker pool documentation](../docs/worker-pool.md) for the lifecycle,
framing and controlled shutdown contracts.

## TECH-06 integrated core

Run `make test-core-integration` and `make test-signal-handler`. The default
`make` builds the real daemon-backed terminal executable.

## TECH-25 Unix socket and protocol

Run `make test-socket` for the versioned UTF-8 JSON codec, length-prefix
framing and real Unix socket lifecycle/health roundtrip tests. The socket
suite requires Linux with AF_UNIX socket operations permitted.
See [protocol documentation](../docs/socket-protocol.md).

## TECH-26
Run `make test-socket-connections` for bounded concurrent socket communication.

## TECH-27
Run `make test-socket-integration` for real daemon/worker evaluation over socketpairs. Run `make test-socket-node` on Linux with Node.js to exercise the real filesystem endpoint.

For optional actual cross-language testing without filesystem socket creation,
run `make test-socket-node-pair` (Node.js and Python 3 required). It launches
a real C++ daemon with an inherited test-only connected socket and the
development Node probe as a separate process.
