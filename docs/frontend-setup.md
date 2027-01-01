# React submission interface

The frontend is a Vite and React application in `frontend/`. It provides account registration and sign-in, a student workspace, C++ source submission, and an evaluation result page. Authentication uses the backend's HttpOnly cookie; the browser client always sends credentials and does not store tokens in web storage.

## Local setup

1. Start PostgreSQL and the Express backend using the backend setup instructions.
2. Copy `frontend/.env.example` to `frontend/.env.local`. Leave `VITE_API_URL` empty when Vite's `/api` proxy can reach `http://localhost:3000`; set it to the backend origin otherwise. Cross-origin deployments must configure the backend CORS origin and secure cookies.
3. Run `npm ci`, then `npm run dev`, from `frontend/`.
4. Run `npm test`, `npm run lint`, and `npm run build` from `frontend/`.

The problems view consumes `GET /api/problems`. This endpoint returns problem descriptions and at most the first test case marked `is_hidden = FALSE`. It never returns hidden test inputs or outputs. Submission creation and evaluation use the contracts from TECH-34 and TECH-35: `POST /api/submissions`, then status and result reads under `/api/submissions/:id`. Those APIs must be present in the deployed backend for the complete submission flow.

Set `VITE_STATUS_POLL_INTERVAL_MS` to adjust sequential status polling. Polling stops on terminal state, authentication/access failure, missing submission, or after repeated transient errors.

## Compilation diagnostics contract dependency

The TECH-35 result API currently returns a final verdict, completion time, aggregate metrics, and per-test verdict/timing/memory values. Its public result repository deliberately omits `compiler_diagnostics`, `runtime_diagnostics`, actual output, exit codes, and termination signals. For `CE`, the UI therefore displays the generic public verdict explanation only. It does not guess a diagnostics field or render fields the API does not return.

If the product requires compiler diagnostics, TECH-35 needs an explicit API contract update that produces a bounded, sanitized, allowlisted public diagnostic string. The API must strip paths, environment data, hidden input/output, and other evaluator internals before returning it. Until then, diagnostic text is not available to this frontend.

## Student and instructor workspaces

Use the **develop** integration branch (or the release branch once these changes have been merged into it); the older main branch may not yet contain the full backend and frontend integration.

- Students: search the published problem library and filter by difficulty, open a problem with its input/output specification, constraints, limits and sample, write a C++ solution, submit and track the verdict. Each problem's draft is kept in session storage for the current account and browser tab; it is not synced across devices. Submission history links running attempts to live status and finished attempts to their details.
- Instructors: the workspace links to problem management and analytics. Create and save a draft containing the problem statement and sample. Open the saved problem, choose **Manage test cases**, add a hidden evaluation case at position 2 or higher, then publish the problem. Position 1 remains the public sample managed by the problem editor. Return published problems to draft before changing evaluation cases. Archived problems remain read-only.
- Session expiry returns the user to sign-in while preserving the protected route. Results show aggregate pass counts and public-only timing/memory; hidden case content and internal diagnostics are not exposed on student pages.
- The frontend uses the existing API and cookie authentication and does not fabricate data or run untrusted C++ in the browser.

## Verification checklist

1. Start the full stack as described in `docs/deployment-docker-compose.md`. Ensure `CORS_ORIGIN` matches the exact browser origin (including port).
2. Sign in with an existing instructor account, create a draft, add a public sample and hidden test, and publish.
3. Sign in as a student and open the published challenge. Enter code, submit, and verify the receipt transitions to a real verdict. Confirm history and rankings update.
4. Repeat on a narrow mobile viewport and confirm navigation and controls remain available.
5. Run `npm ci`, `npm test`, `npm run lint`, and `npm run build` in `frontend/`.

An empty database will show empty states until an instructor publishes problems. For local instructor provisioning, follow `docs/authentication.md`; public registration creates students only.
