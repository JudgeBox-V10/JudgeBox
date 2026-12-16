# TECH-27: daemon and backend socket integration

JudgeBox retains its ordinary terminal interface. Start the headless daemon
explicitly using the new socket option:

```bash
make
install -d -m 700 /tmp/judgebox-run
./judgebox --config config/judgebox.conf --socket /tmp/judgebox-run/judge.sock
```

For a trusted backend sharing the socket group, provision a daemon-owned
directory with appropriate traversal permissions (e.g. 0750), configure the
shared group and add `--socket-group` after the socket option. Default
permissions are 0600. Docker Compose must mount a shared socket volume and
configure compatible UID/GID. Do not expose the socket to a browser or to
submitted programs. This is local IPC, not a complete sandbox for hostile code.

The daemon forks its fixed worker pool **before** opening the listening socket
or staging-directory descriptor. The event loop services worker IPC, dispatch,
result collection and bounded socket polling on the same owning thread.
SIGTERM/SIGINT stop new admission, close socket connections, cancel queued
jobs under the existing policy and drain/reap active workers before staging
cleanup. A backend disconnection never cancels an accepted evaluation.

## Submission workflow

1. Validate the v1 envelope and fields using TECH-25/26.
2. Check daemon readiness, duplicate backend submission IDs, queue capacity,
   active job limits and input/source/output sizes.
3. Translate optional resource limits into the shared Job limits. Every
   provided limit must be positive and no greater than the daemon's trusted
   configuration. Omitted fields use defaults. CPU seconds restrict the
   soft limit and bound the hard limit; memory MiB converts to bytes.
   A per-job compilation deadline is validated, serialized through worker IPC
   and applied by the worker; it cannot increase the daemon deadline.
4. Write source code into a daemon-created private 0700 staging directory,
   using a generated filename, O_EXCL/O_NOFOLLOW and 0600 permissions.
   No client ID, arbitrary path or command becomes a filesystem path.
5. Create a validated shared Job with a daemon-generated ID. Check the job
   fits the worker IPC frame. Preserve backend-to-internal ID mapping.
6. Admit through the existing FIFO queue and return SUBMIT_ACK only after
   acceptance. The selected worker copies the source into its own submission
   workspace, compiles, executes with existing limits and computes the verdict.
7. STATUS_REQUEST returns confirmed state only. RESULT_REQUEST returns
   RESULT_NOT_READY until the actual worker result is recorded; then serializes
   the returned verdict, output, compiler/runtime diagnostics, duration and
   termination fields. Unavailable metrics are null. Backend IDs are echoed.
8. Remove staged sources only after terminal status, or after coordinated
   shutdown for remaining jobs.

## Retention and limits

The default daemon session admits at most 10,000 distinct backend IDs,
128 active socket jobs and retains the 64 most recently observed completed
results. These bounded policy values are configurable when constructing
SocketDaemon. The FIFO queue may impose a lower limit. Evicted results
return SUBMISSION_NOT_FOUND while identifiers remain reserved as tombstones
to prevent accidental re-execution. Persist results promptly in TECH-34/35.
No result survives daemon restart. Backend retries must look up the original
submission ID before trying to submit again.

The protocol is documented in [socket-protocol.md](socket-protocol.md).
TECH-29 must use the same request types, fields and frame limits. Requests
using different IDs for the same submission return DUPLICATE_SUBMISSION.
No browser/database behavior is claimed by this OS-core implementation.
No execution occurs directly in the Express backend.

## Verification

```bash
make test-socket-integration
make test-socket-connections
make test-socket
make test
# Optional: requires Node.js and real filesystem socket access
make test-socket-node
```

The C++ integration suite uses actual connected Unix socketpairs with the real
daemon and persistent worker pool (no simulated verdicts), exercising health,
queue-full, duplicate IDs, unauthorized limits, AC/WA/CE/RE/TLE, disconnected
clients, result retention and controlled shutdown. The optional Node.js smoke
test launches the production executable, sends framed JSON using node:net
and checks an actual evaluation result plus socket cleanup. Complete browser
and database integration requires TECH-29/30/34/35 and the deployment setup.

Final results additionally expose optional worker_id, cpu_time_ms,
peak_memory_bytes and total_time_ms (null when unavailable), plus the
wall_time_exceeded and cpu_time_exceeded flags. These are additive v1
fields; clients should ignore unknown response fields.
