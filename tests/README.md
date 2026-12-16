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

Run TECH-23 workspace lifecycle and compiler/cleanup integration tests:

```bash
make test-workspace
```

See [workspace management](../docs/workspace-management.md) for the ownership
and process completion contract.
