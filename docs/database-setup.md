# PostgreSQL database (TECH-31)

The database is independent of the C++ core and the Express health endpoint. Authentication and submission API routes are separate tasks. PostgreSQL 16 is the supported development target.

## Setup

From the repository root, set a local database password and start PostgreSQL:

```bash
read -rs -p 'Database password: ' POSTGRES_PASSWORD; echo
export POSTGRES_PASSWORD
docker compose -f compose.database.yml up -d --wait
cd backend
npm ci
cp -n .env.example .env
```

Set DATABASE_URL in backend/.env to a PostgreSQL URI, e.g.
`postgresql://judgebox_app:YOUR_URL_ENCODED_PASSWORD@localhost:5432/judgebox`.
Use a URL-encoded password. Do not commit .env.

```bash
npm run migrate
npm run migrate
```

The second command should report zero new migrations. Applied migration files must not be edited; add a new numbered SQL file instead. The migration runner checks SHA-256 checksums and uses a transaction and advisory lock.

For local demo data only, set NODE_ENV=development and choose unique SEED_STUDENT_PASSWORD and SEED_INSTRUCTOR_PASSWORD (12–72 bytes) in .env.

```bash
npm run seed
```

Seed data: addition problem, one public test case, student@judgebox.local and instructor@judgebox.local. Passwords are bcrypt hashes; rerunning does not reset existing passwords. Production seeding is rejected.

## Schema

| Table | Purpose |
|---|---|
| users | UUID accounts, case-insensitive unique emails and student/instructor roles |
| auth_sessions | Session identifiers, expiry and revocation for future authentication |
| problems | Unique slug, statement, time and memory limits |
| test_cases | Ordered input and expected output; empty strings valid; hidden flag |
| submissions | Source, user/problem references, C++ language, status and aggregate verdict |
| evaluation_results | Unique result per submission and test case, verdict and nullable metrics |
| schema_migrations | Applied filenames, checksums and timestamps |

Statuses and verdicts use the OS-core uppercase values. A composite foreign key prevents results from referencing a test case for another problem. API access must enforce role and ownership checks and must not expose hidden test data. UUIDs remain stable across restarts. Node pg returns bigint values as strings by default; API code should handle conversion explicitly. Application-level progress transition enforcement and aggregation belong to subsequent backend integration.

## Tests

```bash
npm test
# Create a separate empty test database and set TEST_DATABASE_URL to its URI.
npm run test:db
```

The PostgreSQL integration test creates a unique temporary schema and removes it afterward; the test account must have schema creation privileges. Without TEST_DATABASE_URL, the general test suite runs migration/validation unit checks but reports the live database check as skipped. The explicit test:db command requires the URL. Do not point tests at production.

Docker Compose here starts only PostgreSQL. Run migrations and seed scripts from the checked-out backend directory; the existing backend runtime image does not include them.
