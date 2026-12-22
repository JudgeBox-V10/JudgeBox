# TECH-02 — Child-process execution engine

The execution engine preserves the shared TECH-01 `execute(job, compilation, config)`
interface. It runs a compiled submission as a new Linux process using
`fork()`, `execve()` and a separate process group. An optional overload accepts
explicit argument strings for controlled callers; no Job schema or IPC format
is changed. Input is delivered through stdin and the child receives an empty
environment, rather than inheriting the worker's environment.

## Execution lifecycle

- Validate compilation status, execution settings, input size and the expected
  workspace binary path when a workspace is supplied.
- Create close-on-exec input, output, error and setup-status pipes.
- Establish the child process group in both parent and child to avoid races.
- Reset relevant signal dispositions/mask, redirect the three standard streams,
  enter the workspace, close unrelated inherited descriptors and apply TECH-04
  resource limits before execve.
- Use an independent close-on-exec setup-status pipe. A failed exec or setup
  sends an error stage and errno; a normal exit code of 125 or 127 is not an
  infrastructure error.
- Use the TECH-08/09 interfaces (implemented here because their source files
  were absent in develop) to poll nonblocking parent pipe ends, advance input,
  drain both outputs and bound output storage. A thread-local SIGPIPE mask
  protects the worker when the child closes stdin early.
- Use the monotonic TECH-03 watchdog; enforce wall time and classify SIGXCPU
  as confirmed CPU limit termination. SIGKILL alone is not proof of CPU timeout.
- Observe exit using waitid with WNOWAIT, terminate the known process group
  while the leader PID is still reserved, then collect the leader through
  TECH-16 reap_child. This also signals same-group descendants after a normal
  leader exit. Drain remaining output for a bounded period.
- Populate the existing ExecutionResult, preserving normal or signal-based
  termination, captured stdout/stderr, truncation flags, elapsed wall time and
  error details. CPU duration and peak memory remain unavailable because this
  reaping interface does not collect per-child resource usage.

The stdout limit terminates the running group and reports output limit
exceeded; stderr truncation is recorded separately. A cleanup or setup
failure returns INTERNAL_ERROR instead of inventing a student verdict.

## Integration contract and limitations

Call from the single-threaded evaluation owner (persistent worker), with no
competing SIGCHLD handler or reaper collecting the execution child. The worker
must not set SIGCHLD to SIG_IGN or SA_NOCLDWAIT. The executor closes inherited
descriptors via Linux close_range or a pre-fork /proc/self/fd snapshot fallback.
The compiler and workspace manager retain their own lifecycle responsibilities;
the executor does not itself remove workspaces.

Process-group termination is not a full sandbox: descendants that deliberately
leave the group, same-UID file access, network access and hostile workloads
are not isolated by this implementation. SIGKILL delivery does not prove that
every descendant has been reaped; the worker/daemon must coordinate workspace
cleanup after establishing that no relevant processes remain. The test suite
uses a disposable subreaper to verify a controlled same-group descendant.
Fork/pipe failure handling is implemented but not fault-injected in tests.
Use only controlled submissions until isolation is implemented.

## Verification

```bash
make
make check
make test-executor
make test
```

Tests include real fork/exec, exact argument strings, stdin and separate outputs,
exit codes, signal termination, missing binary, actual limit setup failure,
wall/CPU timeout, bounded large bidirectional data, early stdin closure,
output truncation, group isolation, inherited descriptor closure, a controlled
descendant, 100 repetitions and real compilation/workspace integration.

Docker verification and persistent-worker/daemon execution remain pending.
The actual shared source modules for the worker pool and IPC have not yet
been merged to develop. Do not claim a full application evaluation from these
module-level tests.
