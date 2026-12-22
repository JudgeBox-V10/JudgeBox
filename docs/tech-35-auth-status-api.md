# TECH-35: Authentication interface and submission status

## Authentication

The browser uses the existing TECH-32/TECH-33 cookie session API. Session tokens remain in an HttpOnly, SameSite=Strict cookie and are never copied into JavaScript storage or logged. The frontend sends requests with `credentials: "include"`, restores the session with `GET /api/auth/me`, and clears server session state with `POST /api/auth/logout`.

Routes:
- `/login`
- `/register`
- `/` (authenticated student dashboard)
- `/submissions/:id` (authenticated submission view)

Registration validates name, email and password length; login validates email/password. The backend remains authoritative for all validation. The UI reports loading, network, validation and expired-session states.

## Submission APIs

Both endpoints require the existing verified session and student role. Ownership is enforced in the database query by matching both submission ID and authenticated user ID. Unknown, malformed and non-owned identifiers return the same 404 response to avoid disclosing whether another student's submission exists.

- `GET /api/submissions/:id/status` returns lifecycle status, verdict and timestamps.
- `GET /api/submissions/:id/result` returns the current pending state or a completed summary with verdicts and available execution/memory measurements.

The result response deliberately excludes hidden test inputs, expected output, actual output, hidden-test verdicts, compiler/runtime diagnostics, exit paths and internal filesystem paths. Only non-hidden test results are returned, ordered by their configured test-case position; gaps in numbering are preserved when hidden tests occur between public cases.

## Verification

Backend unit tests: `cd backend && npm test` (requires the existing backend environment configuration; PostgreSQL integration tests require `TEST_DATABASE_URL`).

Frontend build: `cd frontend && npm install && npm run build`.

The frontend currently uses the repository's Vite + React setup and browser path navigation; no React Router dependency was present in the starting frontend package manifest. The navigation is protected at the route view layer and the backend remains the security boundary.


## Public result visibility

Student result responses include only non-hidden test cases. Each public case is labeled with its configured position, so numbering can contain gaps when private cases are interleaved. Aggregate counts and maximum execution/memory measurements are calculated from public cases only. Hidden-case verdicts, inputs, expected outputs, actual outputs, compiler diagnostics, runtime diagnostics, filesystem paths, exit codes and termination signals are not returned by these endpoints.
