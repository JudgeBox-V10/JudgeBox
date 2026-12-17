# TECH-25: Unix domain socket protocol (version 1)

This module provides a Linux AF_UNIX/SOCK_STREAM listener and the wire codec
for US-12. It is separate from the daemon-to-worker pipe protocol. TECH-26
will manage connected descriptors and nonblocking read/write queues; TECH-27
will connect requests to the real daemon job queue and result store. This
module does not yet expose an endpoint from the normal JudgeBox CLI.

## Socket configuration

Use an absolute Linux filesystem path, maximum 107 bytes (excluding NUL),
for example `/run/judgebox/judge.sock`. The directory must already exist,
be canonical (no symlinks), be owned by the daemon user and not be writable
by other users or groups. Use a private directory such as one created by
`mkdtemp` for testing. Default socket mode is 0600 and backlog 32. Mode 0660
is also supported for an authorized shared group; configure directory
traversal and group ownership outside the listener. Do not expose the socket
to web clients or share it with submitted programs.

Start the listener from the single-owner daemon event loop. It uses
`socket`, `bind`, `listen`, `accept4`, `flock`, `chmod`, `close` and
`unlink`. The listener and accepted descriptors are nonblocking and
close-on-exec. Forked workers still need to close inherited descriptors
before running their own loops. An accepted descriptor transfers to the
caller, which must close it. Stop accepting before closing connections and
shutting down. Shutdown only removes the listener's verified socket inode.

A daemon-owned 0600 regular lock file named `<socket>.lock` persists between
runs to coordinate restarts. An existing active listener is never replaced;
an existing daemon-owned socket is classified as stale only after a
connection fails with ECONNREFUSED and the inode is rechecked.
Unexpected files and symbolic links are preserved. These protections
assume a trusted daemon-controlled directory and cooperative server
instances; this is not a sandbox or an authentication system.

## Framing

Each message consists of a 4-byte unsigned big-endian (network byte order)
length, followed immediately by that many bytes of UTF-8 JSON.
The length excludes the header. There is no trailing delimiter or NUL.
Default maximum payload size is 8 MiB (8,388,608 bytes); both parties must
use compatible limits. A zero or oversized length is a fatal framing error:
close the connection after returning an error if feasible. Feed received
chunks to one FrameDecoder per client, retain incomplete frames between reads
and process all complete frames emitted. Handle partial writes by saving the
unsent suffix (TECH-26).

Node.js reference framing:

```js
const payload = Buffer.from(JSON.stringify(request), "utf8");
if (!payload.length || payload.length > 8 * 1024 * 1024) {
  throw new Error("Invalid frame size");
}
const header = Buffer.alloc(4);
header.writeUInt32BE(payload.length);
socket.write(Buffer.concat([header, payload]));
```

## Request schema

Canonical names follow US-12 (#14); aliases from TECH-25 (#67) are accepted
but the responses always use canonical names.

| Request type | Accepted alias | Response |
|---|---|---|
| HEALTH_REQUEST | PING | HEALTH_RESPONSE |
| SUBMIT_REQUEST | SUBMIT_JOB | SUBMIT_ACK |
| STATUS_REQUEST | GET_STATUS | STATUS_RESPONSE |
| RESULT_REQUEST | GET_RESULT | RESULT_RESPONSE |

Envelope fields: integer `version` (1), string `type`, string
`request_id`, string `submission_id` for submit/status/result (optional or
null for health), and object `payload` (optional for operations without
parameters). IDs are 1–128 ASCII characters in [A-Za-z0-9_.:-]. Send a new
request ID per operation and retain the original submission ID for status or
result lookup; duplicate request tracking and submission admission are
TECH-26/27 responsibilities. Health/status/result have an empty payload.
Unknown submission payload and resource-limit fields are rejected.

```json
{
  "version": 1,
  "type": "SUBMIT_REQUEST",
  "request_id": "REQ-001",
  "submission_id": "SUB-001",
  "payload": {
    "language": "cpp",
    "source_code": "#include <iostream>\nint main(){std::cout << 10;}",
    "test_input": "",
    "expected_output": "10",
    "limits": {
      "compilation_timeout_ms": 15000,
      "cpu_time_seconds": 2,
      "wall_time_ms": 5000,
      "memory_mib": 128,
      "file_size_bytes": 5242880,
      "max_file_descriptors": 64
    }
  }
}
```

All four submission strings are required. Source must be nonempty; empty
input and explicitly empty expected output are valid. Missing expected output
is invalid. Limits are optional; provided values must be positive integers
within JavaScript's safe integer range. TECH-27 must apply authorized
configuration, units conversion, configured input/source limits and full
job validation before queueing. Do not accept filesystem paths or trust
student-controlled expected output or resource configuration.

## Response schema

Every response echoes the original request and submission IDs when known.
The separate `status` is SUCCESS, ACCEPTED (queue admission only), or ERROR.
Health payload is `{"ready":true}` or false (readiness provided by caller).
SUBMIT_ACK has payload `{"job_state":"QUEUED"}` and must only be generated
after actual admission. STATUS_RESPONSE has a job_state (QUEUED, COMPILING,
RUNNING, COMPLETED, FAILED). For results send RESULT_REQUEST with the
original submission ID and a fresh request ID.

```json
{
  "version": 1,
  "type": "RESULT_RESPONSE",
  "request_id": "REQ-002",
  "submission_id": "SUB-001",
  "status": "SUCCESS",
  "payload": {
    "job_state": "COMPLETED",
    "verdict": "AC",
    "verdict_description": "Accepted",
    "compilation_status": "SUCCESS",
    "execution_duration_ms": 18,
    "exit_code": 0,
    "termination_signal": null,
    "actual_output": "10",
    "compiler_diagnostics": "",
    "runtime_diagnostics": "",
    "output_encoding_loss": false,
    "stdout_truncated": false,
    "stderr_truncated": false,
    "compiler_diagnostics_truncated": false
  }
}
```

Example values are illustrative. Missing measured values are null. A wire
SUCCESS may contain AC, WA, CE, TLE, RE or IE. The final result serializer
checks the matching job ID and terminal state. Invalid UTF-8 in captured
program output is replaced with U+FFFD and output_encoding_loss is true.
Verdicts are calculated using original captured bytes, not converted JSON
display strings. All responses must pass through encodeFrame; if a response
is too large, return a bounded structured error rather than silently
truncating the frame.

```json
{"version":1,"type":"ERROR_RESPONSE","request_id":"REQ-003","submission_id":null,"status":"ERROR","error":{"code":"INVALID_REQUEST","message":"submission_id is required."}}
```

The codec emits INVALID_MESSAGE for malformed UTF-8/JSON or zero frame,
MESSAGE_TOO_LARGE for excessive size, INVALID_REQUEST for missing/invalid
fields, UNSUPPORTED_VERSION, UNSUPPORTED_REQUEST, INVALID_LIMITS, and
RESULT_NOT_READY/INTERNAL_ERROR for incorrect final-result serialization.
IDs are null when unavailable. JSON nesting and node counts are bounded;
duplicate JSON object keys and malformed Unicode are rejected. Higher-level
errors (QUEUE_FULL, DUPLICATE_SUBMISSION, SUBMISSION_NOT_FOUND,
DAEMON_UNAVAILABLE, CONNECTION_TIMEOUT, REQUEST_TIMEOUT,
COMMUNICATION_FAILURE and SERVICE_SHUTTING_DOWN) are reserved for
TECH-26/27/29.

## Testing

```bash
make check
make test-socket
make test
```

Protocol tests cover UTF-8, split/coalesced frames, malformed messages,
size limits, unsupported versions, typed requests and result serialization.
Socket tests use an actual Unix socket and demonstrate health request/response
framing, active/stale paths, permissions, descriptor flags and repeated
startup/shutdown. Test fixtures use controlled temporary paths. No backend
or database is needed. Linux socket syscalls must be permitted.

## Integration responsibilities

TECH-26: connection limits, read/write buffering, timeouts, client cleanup.
TECH-27: daemon startup/shutdown, request/job mapping, trusted limits,
duplicate IDs, FIFO dispatch, status and result lookup, retention.
TECH-29: Node.js client, matching frames, request correlation and reconnect.
Do not claim actual backend job evaluation until those integrations pass.
