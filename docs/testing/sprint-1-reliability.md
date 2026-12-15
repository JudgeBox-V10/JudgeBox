# Sprint 1 reliability verification

## Environment

- Date:
- Git commit:
- Ubuntu version:
- Docker image or container:
- JudgeBox executable path:
- Valgrind version:

## Process ownership

List only PIDs confirmed to belong to this JudgeBox run.

| Role | PID | Parent PID | Notes |
|---|---:|---:|---|
| Daemon | | | |
| Worker | | | |
| Worker | | | |
| Worker | | | |

## Verification results

Record measured results. Do not mark a check passed without running it.

| Scenario | Command or procedure | Actual result | Status |
|---|---|---|---|
| Normal submission | | Not run | Pending |
| Compilation failure | | Not run | Pending |
| Runtime failure | | Not run | Pending |
| Timeout cleanup | | Not run | Pending |
| 100 controlled submissions | | Not run | Pending |
| Idle worker shutdown | | Not run | Pending |
| Active worker shutdown | | Not run | Pending |
| Descriptor count before/after | | Not run | Pending |
| Valgrind memory check | | Not run | Pending |
| Docker reliability run | | Not run | Pending |

## Process inspection

Record the relevant output from:

```bash
ps -eo pid,ppid,stat,comm
ps --ppid DAEMON_PID -o pid,ppid,stat,comm
