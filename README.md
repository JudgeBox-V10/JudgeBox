# JudgeBox

JudgeBox is a concurrent C++ submission judging application. Students browse published problems, submit C++ solutions and inspect results and history. Instructors manage problems, hidden tests, limits, submission review and analytics. The local-only guest and instructor demo includes six beginner exercises. The Linux judge compiles and evaluates submissions using a worker pool.

## Architecture

```mermaid
flowchart LR
  Browser --> Frontend[React / Nginx]
  Frontend --> API[Express API]
  API <--> DB[(PostgreSQL)]
  API <-->|Unix socket| Judge[C++ judge daemon]
  Judge --> Queue[FIFO queue and dispatcher]
  Queue --> Workers[Worker processes]
  Workers --> Pipeline[Workspace, compilation, execution and verdict]
```

The backend stores submissions and evaluation results in PostgreSQL. Its collector communicates with the judge over a Unix domain socket. The judge assigns jobs to workers and returns evaluation results. See [architecture](docs/architecture.md), [socket protocol](docs/socket-protocol.md) and [multi-test integration](docs/multi-test-evaluation.md).

## Prerequisites

For the container deployment, install Docker Engine or Docker Desktop with Compose v2. The Compose configuration builds the application and starts PostgreSQL. Until the final release is merged, existing team checkouts should use the reviewed develop branch (`git switch develop` and `git pull --ff-only origin develop`); main still holds an earlier release.

For a local build, use Linux or an Ubuntu WSL environment with a C++17 compiler, GNU Make and standard POSIX tools. The web projects require Node.js 24 and npm, and the backend requires PostgreSQL. The cross-language socket-pair test also uses Python 3. See [local backend setup](docs/backend-setup.md) and [frontend setup](docs/frontend-setup.md).

## Quick start with Compose

```sh
git clone https://github.com/JudgeBox-V10/JudgeBox.git
cd JudgeBox
test -e .env || cp .env.example .env
chmod 600 .env
```

Edit `.env` using the [deployment guide](docs/deployment-docker-compose.md), then run:

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
```

Open http://localhost:8080, or the port configured in `FRONTEND_PORT`. During development, use the approved, tested `develop` revision; `main` receives the full release only after the [release gates](docs/release-readiness.md) pass. Follow the [demo guide](docs/demo-guide.md) to use the password-free local demonstration or publish a sample problem as a regular instructor. Keep demo mode off and the frontend bound to loopback unless the team has independently verified a secure deployment. Stop the stack with `docker compose down`, which retains named volumes. See [deployment and recovery](docs/release-deployment.md) for operations and backup procedures.

## Local development

```sh
make
make check
make test
```

The standalone CLI runs with `./judgebox`. Run `./judgebox --help` for options and see [CLI usage](docs/cli-usage.md). For the web application, configure PostgreSQL and the judge socket using the [backend setup guide](docs/backend-setup.md). Copy `backend/.env.example` to `backend/.env` and configure the local values before running:

```sh
npm ci --prefix backend
npm run migrate --prefix backend
npm run start --prefix backend
```

In another terminal, start the judge with `./judgebox --socket /path/to/judge.sock` using the same socket path as `JUDGE_SOCKET_PATH`, and start the frontend:

```sh
npm ci --prefix frontend
npm run dev --prefix frontend
```

Open the Vite URL printed in the terminal. Stop foreground processes with Ctrl+C. Development seeding is described in [database setup](docs/database-setup.md).

## Configuration and verification

Compose reads `.env.example`-based settings for database connection, ports, browser origin, request size and socket location. Backend-specific settings are listed in [configuration](docs/release-configuration.md). Judge defaults and optional overrides are in `config/judgebox.conf`.

```sh
npm test --prefix backend
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
```

See the [security model](docs/security-model.md), [evaluation verification](docs/evaluation-verification.md), [API examples](docs/api/examples.md), [OpenAPI](docs/api/openapi.yaml), [test results](docs/test-results.md), [performance](docs/performance.md) and [release notes](CHANGELOG.md) for details and current verification limits.
