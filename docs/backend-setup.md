
# JudgeBox Backend Setup

## Overview

The JudgeBox backend is built using Node.js and Express.js.

It provides the REST API foundation for future authentication,
database operations, submission management, and communication
with the JudgeBox daemon.

The backend does not compile or execute student submissions.
All submission execution must be delegated to the judge daemon.

## Prerequisites

- Node.js
- npm
- Docker Desktop (for containerized deployment)
- Git

## Project Structure

```text
backend/
├── src/
│   ├── config/
│   │   └── env.js
│   ├── controllers/
│   ├── middleware/
│   │   └── error.middleware.js
│   ├── repositories/
│   ├── routes/
│   │   ├── health.routes.js
│   │   └── index.js
│   ├── services/
│   ├── app.js
│   └── server.js
├── tests/
│   └── health.test.js
├── .env.example
├── Dockerfile
├── package.json
└── package-lock.json
```

## Installation

Navigate to the backend directory:

```bash
cd backend
```

Install dependencies:

```bash
npm install
```

## Environment Configuration

Create a local environment file:

```bash
cp .env.example .env
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
```

Configure the following variables:

| Variable | Description |
|---|---|
| NODE_ENV | Application environment |
| PORT | Backend server port |
| CORS_ORIGIN | Allowed frontend origin |
| BODY_LIMIT | Maximum request body size |
| DATABASE_URL | Future database connection |
| JUDGE_SOCKET_PATH | Unix domain socket path exposed by the judge daemon |
| JUDGE_TIMEOUT_MS | Per-request daemon response timeout (default 5000) |
| JUDGE_CONNECT_TIMEOUT_MS | Per-connection attempt timeout (default 1000) |
| JUDGE_CONNECT_RETRIES | Bounded connection-establishment retry count (default 2) |

Required environment variables must be configured before startup.

Database settings remain optional. Configure the socket path to enable daemon health checks and evaluation service operations.

Never commit the actual `.env` file.

## Running the Backend

Start the backend:

```bash
npm start
```

For development with automatic restarts:

```bash
npm run dev
```

The default server address is:

http://localhost:3000

## Health Endpoint

Endpoint:

```http
GET /api/health
```

A successful response returns HTTP 200:

```json
{
  "success": true,
  "message": "JudgeBox backend is running",
  "timestamp": "..."
}
```

## Running Automated Tests

Execute:

```bash
npm test
```

The tests cover:

- Health endpoint.
- Unknown route handling.
- Malformed JSON requests.
- Oversized request rejection.

## Docker

Build the backend image from the backend directory:

```bash
docker build -t judgebox-backend:latest .
```

Run the container:

```bash
docker run -d \
  --name judgebox-backend \
  -p 3000:3000 \
  --env-file .env \
  judgebox-backend:latest
```

Check running containers:

```bash
docker ps
```

Test the health endpoint:

http://localhost:3000/api/health

Stop the container:

```bash
docker stop judgebox-backend
```

Remove the container:

```bash
docker rm judgebox-backend
```

## Error Handling

The backend provides centralized error handling for:

- Malformed JSON requests (HTTP 400).
- Oversized request bodies (HTTP 413).
- Unknown routes (HTTP 404).
- Unexpected server errors (HTTP 500).

The daemon readiness endpoint is `GET /api/health/judge`. See
[`backend-socket-client.md`](backend-socket-client.md) for socket protocol
and client behavior.

## Architecture Notes

The backend uses a modular architecture separating:

- Routes
- Controllers
- Services
- Repositories
- Middleware
- Configuration

Future database and socket integrations will be implemented
through their respective configuration and service interfaces.

Student code execution remains the responsibility of the
JudgeBox daemon, not the Express backend.
