# Full-stack Docker Compose deployment

## Prerequisites and configuration

Install Docker Engine or Docker Desktop with the Docker Compose v2 plugin. From the repository root, create a local environment file and replace the placeholder secrets:

```sh
cp .env.example .env
```

Set `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD`. Keep `DATABASE_URL` synchronized with those values and use a `JWT_SECRET` of at least 32 bytes. `FRONTEND_PORT` is the only published application port, bound to loopback by default via `FRONTEND_BIND_ADDRESS`. Keep this private until TECH-54 is verified. `BACKEND_PORT` is internal to Compose. Keep `JUDGE_SOCKET_PATH` at `/run/judgebox/judge.sock` so it matches the mounted socket volume. `JUDGE_SOCKET_GID` must match the judge image build argument; its default is `10001`. `CORS_ORIGIN` should match the browser origin, defaulting to `http://localhost:8080`.

The frontend uses relative `/api` URLs. Nginx forwards those requests to the backend service, so no development API URL is baked into the production bundle.

The backend Dockerfile uses the repository root as its build context (`docker build -f backend/Dockerfile .`). The judge has no container network; it communicates through the shared Unix socket.

## Build and start

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
```

The `postgres` service reports healthy after `pg_isready`. The one-shot `migrate` service waits for PostgreSQL and applies the existing checksummed migrations. The judge service waits for migrations and reports healthy after its Unix socket exists. The backend waits for migrations, PostgreSQL, and the judge socket; its health check calls `/api/health/ready`, which verifies both PostgreSQL connectivity and the daemon using the existing socket protocol. The frontend waits for that backend health check.

Only the frontend port is published. PostgreSQL, backend, and judge have no host ports and use the private Compose network. PostgreSQL stores its data in the named `judgebox_postgres` volume.

## Verify connectivity

```sh
curl -fsS http://localhost:8080/
curl -fsS http://localhost:8080/api/health
curl -fsS http://localhost:8080/api/health/judge
curl -fsS http://localhost:8080/api/health/ready
docker compose exec -T postgres pg_isready -U judgebox_app -d judgebox
docker compose exec -T judge test -S /run/judgebox/judge.sock
```

The final health endpoint checks the backend-to-daemon socket protocol. The socket directory is created in the judge image, owned by the non-root `judgebox` user and group, and has mode `2750`. The daemon binds the socket with `--socket-group` (mode `0660`). The backend runs as the non-root Node user with the configured supplementary group and mounts the shared socket volume read-only.

## Submit a sample C++ program

Registration creates student accounts. For a fresh local deployment, create an instructor account by registering it first, then promote that account as the database operator. This is an explicit bootstrap step; the deployment does not ship default credentials.

```sh
curl -fsS -c instructor.cookies -H 'Content-Type: application/json' \
  -d '{"name":"Instructor","email":"instructor@example.test","password":"replace-with-a-private-password"}' \
  http://localhost:8080/api/auth/register
docker compose exec -T postgres psql -U judgebox_app -d judgebox \
  -c "UPDATE users SET role='instructor' WHERE email='instructor@example.test';"
curl -fsS -c instructor.cookies -b instructor.cookies -H 'Content-Type: application/json' \
  -d '{"email":"instructor@example.test","password":"replace-with-a-private-password"}' \
  http://localhost:8080/api/auth/login
```

Create a problem with a public sample, add a hidden case, then publish it. Keep the returned problem ID for the next step:

```sh
curl -fsS -b instructor.cookies -H 'Content-Type: application/json' \
  -d '{"title":"Compose smoke test","description":"Add two integers.","inputSpecification":"Two integers separated by whitespace.","outputSpecification":"Print their sum.","constraints":"Both integers fit in a signed 32-bit integer.","sampleInput":"2 3\n","sampleOutput":"5\n"}' \
  http://localhost:8080/api/problems
```

Copy the returned `problem.id` into `PROBLEM_ID`:

```sh
PROBLEM_ID='paste-the-returned-problem-id-here'
curl -fsS -b instructor.cookies -H 'Content-Type: application/json' \
  -d '{"input":"10 20\n","expected_output":"30\n","position":2,"is_hidden":true}' \
  "http://localhost:8080/api/problems/$PROBLEM_ID/testcases"
curl -fsS -b instructor.cookies -X PATCH -H 'Content-Type: application/json' \
  -d '{"status":"PUBLISHED"}' \
  "http://localhost:8080/api/problems/$PROBLEM_ID/status"
```

Register a separate student account, then submit the program using that account's cookie jar. The test input is `10 20` and the expected result is `30`:

```sh
PROBLEM_ID='paste-the-published-problem-id-here'
curl -fsS -c student.cookies -H 'Content-Type: application/json' \
  -d '{"name":"Student","email":"student@example.test","password":"replace-with-a-private-password"}' \
  http://localhost:8080/api/auth/register
curl -fsS -b student.cookies -H 'Content-Type: application/json' \
  -d "{\"problemId\":\"$PROBLEM_ID\",\"language\":\"cpp\",\"sourceCode\":\"#include <iostream>\\nint main(){int a,b;if(!(std::cin>>a>>b))return 1;std::cout<<a+b<<'\\\\n';}\"}" \
  http://localhost:8080/api/submissions
```

Copy the returned `submission.id` into `SUBMISSION_ID`, then poll for the result:

```sh
SUBMISSION_ID='paste-the-returned-submission-id-here'
curl -fsS -b student.cookies "http://localhost:8080/api/submissions/$SUBMISSION_ID/result"
```

Repeat the result request until its verdict is `AC`. This checks the complete frontend/Nginx/backend/database/Unix-socket/judge path.

## Persistence, restart, and rebuild

Restarting the database container preserves data in the named volume:

```sh
docker compose restart postgres
docker compose ps
```

Stop the stack while keeping persistent data:

```sh
docker compose down
```

Rebuild images and restart after changing source:

```sh
docker compose up -d --build
```

To permanently delete the database and socket volumes, run `docker compose down -v`. **This deletes persistent database data and cannot be undone.**
