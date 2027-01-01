# API and judge communication

The local API base is `http://localhost:3000/api`. Compose serves the same paths through the frontend. The [OpenAPI file](api/openapi.yaml) and [examples](api/examples.md) cover authentication, health and submission contracts. The following inventory also includes the problem and leaderboard routes.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Register or sign in |
| GET | `/api/auth/me` | Read the current user |
| GET, POST | `/api/auth/demo` | Check availability or open a local-only student/instructor demo session |
| POST | `/api/auth/logout` | End the session |
| GET | `/api/health`, `/api/health/judge` | Check backend or judge readiness |
| GET, POST | `/api/problems` | List published problems or create a problem |
| GET, PATCH | `/api/problems/:id` | Read or edit a problem |
| PATCH | `/api/problems/:id/status` | Change publication status |
| GET, POST | `/api/problems/:id/testcases` | List or add test cases |
| PATCH, DELETE | `/api/testcases/:testCaseId` | Update or delete a test case |
| POST, GET | `/api/submissions` | Submit a solution or list personal history |
| GET | `/api/submissions/:id`, `/api/submissions/:id/status`, `/api/submissions/:id/result`, `/api/submissions/:id/tests` | Read submission details, state and results |
| POST | `/api/instructor/starter-problems` | Idempotently load the beginner exercise pack |
| GET | `/api/instructor/submissions`, `/api/instructor/submissions/:id` | Instructor-owned submission review |
| GET | `/api/analytics/{overview,verdicts,activity,students,problems,execution}` | Instructor-owned analytics |
| GET | `/api/leaderboard`, `/api/leaderboard/me` | Read rankings or the current student's entry |

Problem creation accepts a title and optional description, difficulty, input/output specifications, constraints, time and memory limits, and paired sample input/output. A problem starts as a draft. Publish it with `PATCH /api/problems/:id/status` and `{"status":"PUBLISHED"}` after adding test cases.

Submission creation accepts `{"problemId":"<uuid>","language":"cpp","sourceCode":"int main(){return 0;}"}`. A new request returns 202 with a `submission` object and `duplicate` flag. Invalid input returns 400, an unknown problem returns 404, and unavailable publication or limit combinations return 409. See the OpenAPI file for earlier response examples and error shapes; the inventory and current route implementation are authoritative for newer demo, analytics and case-feedback fields.

History accepts `problemId`, `verdict`, `sort` (`newest` or `oldest`), `page` and `pageSize` (1–50). Submission states include QUEUED, COMPILING, RUNNING, COMPLETED and FAILED. Verdicts include AC, WA, CE, TLE, RE and IE; a verdict can be pending while processing. A final receipt provides public-only case evidence, aggregate counts (including hidden cases), resource measurements where recorded and sanitized compilation messages. Owner-only history includes the submitted source. PR #146 extends the receipt with source-level compiler highlights and public stderr; it is not yet merged. Demo accounts and exercises are separate from regular classroom data. See [evaluation verification](evaluation-verification.md).

The backend creates a submission and its test snapshot in PostgreSQL. The collector sends the job to the daemon over the Unix socket. The daemon queues the job, assigns a worker, and returns evaluation results. The collector persists the result for subsequent reads. See [socket protocol](socket-protocol.md), [worker pool](worker-pool.md) and [multi-test integration](tech-39-multitest-integration.md) for the internal interfaces.
