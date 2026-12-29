# Configuration reference

## Compose

Copy `.env.example` to `.env` at the repository root before starting Compose. Keep the database connection values consistent with the PostgreSQL service. Do not commit the populated file.

| Setting | Default or requirement | Purpose |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Required | PostgreSQL database and account settings |
| `DATABASE_URL` | Required | Backend PostgreSQL connection URI; use host `postgres` in Compose |
| `JWT_SECRET` | Required | Backend session signing setting |
| `FRONTEND_PORT` | 8080 | Published browser port |
| `BACKEND_PORT` | 3000 | Internal API port |
| `CORS_ORIGIN` | Required | Browser origin, including scheme and port |
| `BODY_LIMIT` | 100kb | Standard JSON request limit |
| `JUDGE_SOCKET_PATH` | `/run/judgebox/judge.sock` | Shared judge socket path |
| `JUDGE_SOCKET_GID` | 10001 | Judge socket group ID used by the images |
| `JUDGE_BASE_IMAGE` | `ubuntu:24.04` | Judge image build base |

## Local development

The backend reads `backend/.env` or process environment variables. Start from `backend/.env.example`. `NODE_ENV`, `PORT`, `CORS_ORIGIN` and `BODY_LIMIT` are required. `DATABASE_URL` and `JUDGE_SOCKET_PATH` are needed for the database and judge workflows. Judge connection defaults are `JUDGE_TIMEOUT_MS=5000`, `JUDGE_CONNECT_TIMEOUT_MS=1000` and `JUDGE_CONNECT_RETRIES=2`.

The frontend reads `frontend/.env.local`. `VITE_API_URL` can be empty with the Vite proxy. `VITE_STATUS_POLL_INTERVAL_MS` defaults to 2500. Development seeding requires `NODE_ENV=development`, `SEED_STUDENT_PASSWORD` and `SEED_INSTRUCTOR_PASSWORD`.

`TEST_DATABASE_URL` is optional for ordinary backend tests. Set it to a disposable PostgreSQL database for database integration tests. Never use a production database.

The judge reads optional overrides from `config/judgebox.conf`. This file lists worker count, queue capacity, compilation and execution limits, admission sizes, compiler path and workspace root. See [configuration and job status](configuration-and-job-status.md) and [job validation](job-validation.md) for units and defaults.
