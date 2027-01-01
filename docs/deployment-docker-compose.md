# Full-stack Docker Compose deployment

## Prerequisites and configuration

Install Docker Engine or Docker Desktop with the Docker Compose v2 plugin. From the repository root, create a local environment file and replace the placeholder secrets:

```sh
test -e .env || cp .env.example .env
chmod 600 .env
openssl rand -hex 24 # use this as POSTGRES_PASSWORD and in DATABASE_URL
openssl rand -hex 32 # use this as JWT_SECRET
```

Edit `.env` with a text editor; keep each variable on one line. Production startup rejects unchanged example secrets and checks that the migration connection matches the PostgreSQL settings. Set `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD`. Keep `DATABASE_URL` synchronized with those values and use a `JWT_SECRET` of at least 32 bytes. `FRONTEND_PORT` is the only published application port. `BACKEND_PORT` is internal to Compose. Keep `JUDGE_SOCKET_PATH` at `/run/judgebox/judge.sock` so it matches the mounted socket volume. `JUDGE_SOCKET_GID` must match the judge image build argument; its default is `10001`. `CORS_ORIGIN` should match the browser origin, defaulting to `http://localhost:8080`.

The frontend uses relative `/api` URLs. Nginx forwards those requests to the backend service, so no development API URL is baked into the production bundle.

## Build and start

```sh
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
```

The `postgres` service reports healthy after `pg_isready`. The one-shot `migrate` service waits for PostgreSQL and applies the existing checksummed migrations. The judge service waits for migrations and reports healthy after its Unix socket exists. The backend waits for migrations, PostgreSQL, and the judge socket; its health check calls `/api/health/ready`, which verifies PostgreSQL and the daemon using the existing socket protocol. The frontend waits for that backend health check.

Only the frontend port is published. PostgreSQL and backend have no host ports and use the private Compose network; the judge has no network at all. The frontend binds to loopback by default. Nginx resolves the backend service again after a container restart, overwrites forwarded IPs and passes them to the private backend; the backend trusts only the one configured frontend proxy. PostgreSQL stores its data in the named `judgebox_postgres` volume.

## Verify connectivity

```sh
curl -fsS http://localhost:8080/
curl -fsS http://localhost:8080/api/health
curl -fsS http://localhost:8080/api/health/judge
curl -fsS http://localhost:8080/api/health/ready
docker compose exec -T postgres pg_isready -U judgebox_app -d judgebox
docker compose exec -T judge test -S /run/judgebox/judge.sock
```

The judge endpoint checks the socket protocol; readiness additionally requires a database query. The socket directory is created in the judge image, owned by the non-root `judgebox` user and group, and has mode `2750`. The daemon binds the socket with `--socket-group` (mode `0660`). The backend runs as the non-root Node user with the configured supplementary group and mounts the shared socket volume read-only.

## Local classroom demonstration (no password required)

For a teacher demonstrating JudgeBox on the Linux machine running Docker,
keep the existing `.env` and start the stack with demo mode enabled:

```sh
sudo env JUDGEBOX_DEMO_MODE=true docker compose up -d --build
```

Open **http://localhost:8080** in a browser on that machine (or inside the
Ubuntu VM). If already signed in, log out first. On the sign-in screen:

1. Click **Continue as guest student**. Six published beginner C++ problems
   are automatically created: Sum of Two Numbers, Count Even Numbers, Find
   the Maximum, Sum of an Array, Count Vowels, and Even or Odd.
2. Choose Sum of Two Numbers and submit this C++ solution:

   ```cpp
   #include <iostream>
   int main() {
       int a, b;
       std::cin >> a >> b;
       std::cout << a + b << '\n';
   }
   ```

   The real judge daemon runs the public sample and hidden tests. Inspect
   the result and submission history.
3. Click **Exit demo**, then **Open demo instructor workspace**. Open
   **Submission review** to inspect the guest's code, verdict, elapsed time,
   memory and per-test results. Refresh if judging is still in progress.
4. In **Problem management**, create a problem, enter its statement and
   sample, save it, add hidden cases and publish it. Exit the instructor
   demo and open a new guest session to try the new problem.

Guest sessions have separate accounts and their submissions remain in
the demonstration set. They do not appear on the ordinary leaderboard.
Each newly opened guest session has a fresh identity; the demo instructor
can still review prior guest submissions. Demo data persists in the
existing PostgreSQL volume. Regular instructors use the separate
**Instructor sign-in** and can click **Load starter problems** to populate
their own problem library; reloading the starter set never overwrites
existing problems.

Password-free instructor access is deliberately disabled by default.
Enable it only for a trusted, local demonstration; never expose it to a
public network or reverse proxy. Compose binds the frontend to
`127.0.0.1` by default, and the demo API also checks that its configured
bind address and CORS origin are loopback. To disable demo access again:

```sh
sudo env JUDGEBOX_DEMO_MODE=false docker compose up -d
```

For an intentional network/cloud deployment, leave demo mode disabled and
configure a suitable frontend bind address and HTTPS origin.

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

For the five-verdict smoke test, evaluation feedback details, and remaining D1
acceptance checks, see [Evaluation and D1 verification](evaluation-verification.md).

## Troubleshooting migration authentication

If the migration logs report PostgreSQL error `28P01`, confirm that `POSTGRES_PASSWORD` and the password embedded in `DATABASE_URL` match. An existing named volume retains the password it was initialized with; changing `.env` does not change that database account. Recover the original credentials or rotate the role password using an authenticated database administrator. Do not delete the volume to fix authentication unless it is deliberately disposable. Back up existing data first.

The CI workflow generates fresh disposable credentials, runs five real verdict submissions through the frontend, restarts PostgreSQL and backend, checks readiness again and verifies that the stored completed submissions persist.
