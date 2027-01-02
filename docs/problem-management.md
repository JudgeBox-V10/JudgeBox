# US-02 problem management

## Pending database dependency

This consolidated TECH-47/48/49 branch depends on TECH-46 PR [#115](https://github.com/JudgeBox-V10/JudgeBox/pull/115), which is open and unmerged. PR #115 owns migration 006 and `backend/src/repositories/problem.repository.js`; this branch intentionally does not copy or recreate either file. Merge PR #115 before deploying or exercising database-backed problem management. The backend route constructs that repository lazily, so API and frontend tests can run on current `develop` without substituting another persistence layer. The PostgreSQL problem-management integration test skips with an explicit prerequisite message until both TECH-46 files are present.

## Data model

After PR #115 merges, its migration `006_problem_management.sql` extends the existing `problems` table without changing IDs, slugs, or prior migrations. It adds `difficulty`, `input_specification`, `output_specification`, `problem_constraints` (exposed by the API as `constraints`), `creator_id`, `status`, and `updated_at`, with checks, an instructor foreign key, supported resource-limit checks, indexes, and an update timestamp trigger. Existing problems remain drafts with NULL creator IDs and are not assigned to an instructor; new API-created problems always use the authenticated instructor as creator.

The public sample remains a row in `test_cases`: position 1, `is_hidden = FALSE`. Create and edit write the problem and sample in one transaction. Repeated edits update the same sample row. Position 1 is reserved for the public sample; US-03 evaluation cases use later positions. The API rejects a hidden case occupying position 1 instead of rewriting hidden data. Archiving changes status only. There is no delete endpoint, and the submissions foreign key continues to preserve history.

## HTTP API

Successful problem responses use `{ problem }` or `{ problems }`. Validation and authorization errors use `{ error: { code, message, fields? } }`. Unexpected internal errors continue through the existing centralized middleware, which returns its established generic `{ success: false, message }` response without database details.

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/problems` | Instructor | Create a DRAFT. Creator ID and slug are server generated. |
| `GET /api/problems` | Guest, student, instructor | Public list of PUBLISHED problems only. |
| `GET /api/problems?view=manage&status=DRAFT&difficulty=Easy` | Owning instructor | Management list, optionally filtered by status/difficulty. |
| `GET /api/problems/:id` | Guest, student, instructor | Retrieve a PUBLISHED problem and public sample. |
| `GET /api/problems/:id?view=manage` | Owning instructor | Retrieve an owned draft, published, or archived problem. |
| `PATCH /api/problems/:id` | Owning instructor | Partial field and sample update. `status`, `creatorId`, and unknown fields are rejected. |
| `PATCH /api/problems/:id/status` | Owning instructor | Set DRAFT, PUBLISHED, or ARCHIVED. |

Example create request (status is always DRAFT on create):

```json
{
  "title": "Add two numbers",
  "description": "Read two integers and print their sum.",
  "difficulty": "Easy",
  "inputSpecification": "Two integers on one line.",
  "outputSpecification": "Print their sum.",
  "constraints": "Values fit signed 32-bit integers.",
  "timeLimitMs": 1000,
  "memoryLimitBytes": 33554432,
  "sampleInput": "2 3\n",
  "sampleOutput": "5\n"
}
```

Successful creation returns HTTP 201:

```json
{
  "problem": {
    "id": "generated UUID",
    "slug": "add-two-numbers-generated-suffix",
    "title": "Add two numbers",
    "description": "Read two integers and print their sum.",
    "difficulty": "Easy",
    "inputSpecification": "Two integers on one line.",
    "outputSpecification": "Print their sum.",
    "constraints": "Values fit signed 32-bit integers.",
    "timeLimitMs": 1000,
    "memoryLimitBytes": 33554432,
    "createdBy": "authenticated instructor UUID",
    "status": "DRAFT",
    "createdAt": "timestamp",
    "updatedAt": "timestamp",
    "sample": { "input": "2 3\n", "output": "5\n" }
  }
}
```

## Visibility and lifecycle

Unauthenticated visitors and students only receive PUBLISHED records. Drafts and archived records are not retrievable through student routes, including by UUID. Instructor management routes require the authenticated instructor role and are scoped to `creator_id` ownership. The backend enforces these rules; UI hiding is not an authorization boundary.

Drafts may omit description, specifications, constraints, and sample cases, but a title is required. Publication checks all statement fields, the database resource constraints, a public sample at position 1, and at least one hidden evaluation case. This last condition depends on US-03 test-case management. A failure returns a 409 readiness error with missing items. Published problems can return to DRAFT or be archived. Archived problems are immutable and cannot be reactivated through this API.

## Resource limits and OS-core mapping

The existing daemon has `ResourceLimits` with separate CPU soft/hard seconds, `wallTimeMs`, and `memoryBytes`. The existing socket protocol accepts `wall_time_ms` in milliseconds (not below the 10 ms watchdog interval and not above the default 5000 ms), and `memory_mib` as an integer no larger than the default 128 MiB. US-02 `timeLimitMs` maps to `wall_time_ms`; `memoryLimitBytes` is stored in bytes but must be an exact whole MiB in the range 1–128 MiB before mapping to `memory_mib`. The database and API enforce those default-daemon limits and reject conversion overflow or fractional MiB.

US-02's requested data contract has one time limit, so CPU seconds remain at the daemon's existing default (2 s soft / 3 s hard). Compilation timeout and other resource ceilings also remain daemon configured. No new CPU field or parallel resource format is invented. The current TECH-34 submission branch loads test cases but does not yet pass problem-specific time/memory limits to the daemon and checks problem existence rather than PUBLISHED status. That branch needs a coordinated follow-up before the full problem-to-submission integration and direct-API draft protection can be claimed complete.

## US-03 dependency

US-02 does not implement test-case CRUD or multi-test evaluation. It persists only the position-1 public sample and checks for a separate hidden evaluation test before publication. The US-03 issue is open and no US-03 implementation branch is currently available. Until that work lands, instructors can save drafts and edit the public sample, but cannot make a problem publishable through the API unless a hidden test case is inserted by the existing test-case workflow/database.

## Local checks

From the repository root, start PostgreSQL with `docker compose -f compose.database.yml up -d --wait`, configure a dedicated `TEST_DATABASE_URL` in `backend/.env`, then run migrations from `backend/` with `npm run migrate`. The new migration is `006_problem_management.sql`; rerunning the migration command skips already applied files by checksum.

Run API and frontend checks:

```sh
cd backend && npm test
cd frontend && npm test
cd frontend && npm run lint
cd frontend && npm run build
```

After PR #115 is merged, run the PostgreSQL integration suite from `backend/` with a dedicated `TEST_DATABASE_URL` using `npm run test:db`. The US-02 PostgreSQL integration test creates a unique temporary schema and drops only that schema. Never point it at production. Docker and PostgreSQL integration checks must be recorded only after they actually run.
