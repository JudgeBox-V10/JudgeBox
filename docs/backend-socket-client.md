# Backend judge socket client

The backend talks to the JudgeBox daemon over the version 1 Unix domain
socket protocol. Configure `JUDGE_SOCKET_PATH` with the daemon's socket path.
The path must refer to the same socket from the backend container. Configure
`JUDGE_TIMEOUT_MS` (default 5000), `JUDGE_CONNECT_TIMEOUT_MS` (default 1000),
and `JUDGE_CONNECT_RETRIES` (default 2) to bound request waiting, each
connection attempt, and connection-establishment retries.

Each wire message is a four-byte unsigned big-endian payload length followed
by UTF-8 JSON. The maximum payload is 8 MiB. Request/response envelopes,
message type names, limits, and evaluation fields follow
[`socket-protocol.md`](socket-protocol.md).

`backend/src/socket/judgeClient.js` manages the asynchronous socket and
request correlation. `backend/src/services/judgeEvaluation.service.js` validates
submission inputs and maps daemon status/result data into backend structures.
The client uses a caller-provided stable `submissionId` as the daemon
submission identifier. It never retries a submission after bytes may have
been written because the daemon may already have accepted it. Connection
retry applies before a request is sent. Status and result reads may be retried
only when the failure is known to have happened before the request was sent.

Transport failures use `JudgeCommunicationError` codes such as
`DAEMON_UNAVAILABLE`, `REQUEST_TIMEOUT`, and `INVALID_DAEMON_RESPONSE`.
Daemon errors retain their daemon error code. These errors are kept separate
from student verdicts such as `CE`, `TLE`, or `RE`.

`GET /api/health/judge` reports daemon readiness. It returns 200 when the
configured daemon responds ready, and 503 when it is unavailable, not ready,
or the socket path is not configured. The existing `GET /api/health` continues
to report Express process health. The server closes pending socket operations
during shutdown.

Database persistence, authentication, and submission HTTP endpoints are not
part of this socket integration. The service is the integration point for
those later layers.

An opt-in integration test exercises health, submit, status, and result against
the real C++ daemon. Start a TECH-25/26/27 daemon and run the backend tests on
Linux with `JUDGE_DAEMON_SOCKET_PATH` set to its socket path. Without that
environment variable, the test is reported as skipped; unit tests use a mock
Unix socket server.

Run backend tests from the backend directory with:

```sh
npm test
```
