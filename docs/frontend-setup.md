# React submission interface

The frontend is a Vite and React application in `frontend/`. It provides account registration and sign-in, a student workspace, C++ source submission, and an evaluation result page. Authentication uses the backend's HttpOnly cookie; the browser client always sends credentials and does not store tokens in web storage.

## Local setup

1. Start PostgreSQL and the Express backend using the backend setup instructions.
2. Copy `frontend/.env.example` to `frontend/.env.local`. Leave `VITE_API_URL` empty when Vite's `/api` proxy can reach `http://localhost:3000`; set it to the backend origin otherwise. Cross-origin deployments must configure the backend CORS origin and secure cookies.
3. Run `npm ci`, then `npm run dev`, from `frontend/`.
4. Run `npm test`, `npm run lint`, and `npm run build` from `frontend/`.

The problems view consumes `GET /api/problems`. This endpoint returns problem descriptions and at most the first test case marked `is_hidden = FALSE`. It never returns hidden test inputs or outputs. Submission creation and evaluation use the contracts from TECH-34 and TECH-35: `POST /api/submissions`, then status and result reads under `/api/submissions/:id`. Those APIs must be present in the deployed backend for the complete submission flow.

Set `VITE_STATUS_POLL_INTERVAL_MS` to adjust sequential status polling. Polling stops on terminal state, authentication/access failure, missing submission, or after repeated transient errors. The UI displays only public result fields and never renders evaluator diagnostics.
