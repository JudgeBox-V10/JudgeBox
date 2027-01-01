# Security model and release limits

**Status: trusted local classroom demonstration only.** Resource limits and container controls are defense in depth, not a certification that arbitrary untrusted C++ is safe to run. Do not open a public judge service until TECH-54 and TECH-55 are complete and independently reviewed.

| Control | Current implementation and evidence | Remaining risk |
|---|---|---|
| Identity and API access | Passwords are hashed using bcrypt; signed, short-lived HttpOnly sessions and role/ownership checks protect instructor and student routes. Demo users are separate and disabled by default; Compose defaults to loopback. | A public reverse proxy must not expose password-free instructor access. Use HTTPS and unique secrets. |
| Test-case confidentiality | The backend snapshots input/expected output at submission; student responses filter both original and current visibility. Instructor review is scoped to owned problems. | API filtering does not prove filesystem isolation or prevent a malicious executable reading files available to its UID. |
| Execution identity | Judge image daemon and workers use dedicated non-root judgebox UID/GID; no-new-privileges, backend read-only shared socket directory and no public judge or database port. | Executables and compiler share a service UID; this is not a separate identity per submission. |
| Workspace and cleanup | Per-job workspaces, bounded stdout/stderr capture, process groups, watchdog, descriptor handling and wait/reap cleanup; CI exercises core and worker tests. | Untrusted code may attempt to access other files or escape a process group. An independently tested filesystem and process boundary is still required. |
| Resource limits | CPU via RLIMIT_CPU, address space via RLIMIT_AS, file size via RLIMIT_FSIZE, file descriptors via RLIMIT_NOFILE, wall-clock watchdog. Valid problem limits are 10–5000 ms, 1–128 MiB. The judge container has 128 PID and 768 MiB memory ceilings. | Container process ceiling is not a per-job RLIMIT_NPROC or per-job cgroup. RSS is measured for the child, not all descendant memory; memory failures may be RE, not a distinct MLE. |
| Network | Compose judge uses network_mode: none. Backend uses the shared Unix socket. | Standalone Linux mode does not inherit the container network restrictions. Verify network denial on the deployment host. |
| Chroot decision | Not implemented. Docker non-root execution and resource limits remain the local demonstration safeguards. | Chroot alone is not a complete sandbox; assess dedicated per-job namespaces/UID, filesystem restrictions, syscall filtering and cgroup resource limits before accepting remote untrusted submissions. |

## Verification and release gate

- Current CI passes OS-core tests, live PostgreSQL/daemon integration and five real classroom verdicts, including time-limit termination. See [current evidence](test-results.md) and [evaluation verification](evaluation-verification.md).
- Additional tests for per-job filesystem access, process exhaustion and large allocations, network denial, daemon/worker recovery and post-failure availability must be conducted on a dedicated, isolated team-owned environment. Record observed outcomes and cleanup; never exercise destructive resource tests against public/shared infrastructure.
- Record reviewer, host configuration, exact commit and known failures. Do not claim chroot, complete process isolation, memory-limit verdict differentiation, or a verified public sandbox until demonstrated.
