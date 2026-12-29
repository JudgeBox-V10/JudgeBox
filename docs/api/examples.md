# JudgeBox API examples

The examples use `http://localhost:3000`. Adjust the port to match the backend
configuration. IDs and timestamps are illustrative.

## Health

```http
GET /api/health
```

```json
{"success":true,"message":"JudgeBox backend is running","timestamp":"2026-01-01T00:00:00.000Z"}
```

`GET /api/health/judge` returns HTTP 200 when the judge reports ready and
HTTP 503 otherwise. The response includes `success`, `service`, `ready` and
`timestamp`; an unavailable judge may also supply `error` and `code`.

## Authenticate

Use registration or login to receive the HTTP-only `judgebox_session` cookie.
For example, after creating a test student account:

```sh
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"student@example.test","password":"YOUR_TEST_PASSWORD"}' \
  http://localhost:3000/api/auth/login
curl -b cookies.txt http://localhost:3000/api/auth/me
```

For each submission/history request below, include the session cookie (e.g.,
`curl -b cookies.txt`). Missing sessions produce 401; instructors receive 403
on student-only routes. Never share cookies or commit real credentials.

## Submit and retrieve

Use an existing published problem UUID with supported limits and test cases in the request.

```http
POST /api/submissions
Content-Type: application/json
Idempotency-Key: example-1

{"problemId":"7b6b2e5e-88f4-4d89-9b0c-9e6e57e4e6a1","language":"cpp","sourceCode":"int main() { return 0; }"}
```

HTTP 202 for a new submission, or 200 for a matching replay:

```json
{"submission":{"id":"f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01","problemId":"7b6b2e5e-88f4-4d89-9b0c-9e6e57e4e6a1","status":"QUEUED","verdict":null,"createdAt":"2026-01-01T00:00:00.000Z"},"duplicate":false}
```

Invalid input returns HTTP 400, an unknown problem returns 404, and a
conflicting idempotency key, unpublished problem, or unsupported evaluation configuration returns 409. Source must be nonblank C++ and no
larger than 256 KiB in UTF-8. The configured request body limit also applies.

```http
GET /api/submissions/f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01/status
```

```json
{"submission":{"id":"f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01","problemId":"7b6b2e5e-88f4-4d89-9b0c-9e6e57e4e6a1","status":"RUNNING","verdict":null,"createdAt":"2026-01-01T00:00:00.000Z","completedAt":null}}
```

```http
GET /api/submissions/f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01/result
```

While running:

```json
{"result":{"pending":true,"submission":{"id":"f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01","status":"RUNNING","verdict":null}}}
```

After completion:

```json
{"result":{"pending":false,"submission":{"id":"f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01","status":"COMPLETED","verdict":"AC","completedAt":"2026-01-01T00:00:02.000Z"},"summary":{"totalTests":1,"passedTests":1,"failedTests":0,"maxExecutionTimeMs":12,"maxMemoryBytes":1024},"testResults":[{"test":1,"verdict":"AC","executionTimeMs":12,"memoryBytes":1024}]}}
```

Unknown submission IDs return HTTP 404. Measurements may be null.
Statuses are `QUEUED`, `COMPILING`, `RUNNING`, `COMPLETED` and `FAILED`.
Verdicts are `AC`, `WA`, `CE`, `TLE`, `RE` and `IE`; a pending submission
can have a null verdict.

## History

```http
GET /api/submissions?page=1&pageSize=10&sort=newest
```

The response contains `submissions` and `pagination`. Optional filters are
`problemId` and `verdict`; `sort` accepts `newest` or `oldest`. `pageSize`
is 1–50. Details and per-test results are available at
`GET /api/submissions/{id}` and `GET /api/submissions/{id}/tests`.
