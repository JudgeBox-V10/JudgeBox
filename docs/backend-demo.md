# Backend demonstration

From the repository root, install the locked backend dependencies and run the
service-level workflow tests:

```sh
cd backend
npm ci
node --test tests/submissionWorkflow.test.js tests/submission.test.js tests/resultPersistence.test.js
```

The workflow test uses an in-memory store and evaluator. It does not verify
PostgreSQL or a running daemon. Run the separate database tests with a dedicated
disposable `TEST_DATABASE_URL` configured in the environment:

```sh
node --test tests/submissionWorkflow.db.test.js
```

The existing daemon integration suite requires `JUDGE_DAEMON_SOCKET_PATH` and
a compatible running judge. The multi-test case additionally requires
`JUDGE_DAEMON_MULTITEST=1`:

```sh
node --test tests/daemon.integration.test.js
```

For the PostgreSQL-backed real-judge workflow, configure both
`TEST_DATABASE_URL` and `JUDGE_DAEMON_SOCKET_PATH` and run
`node --test tests/submissionDaemonWorkflow.test.js`. The test uses a temporary
schema in the dedicated test database, authenticates students through the real API, verifies ownership isolation, and evaluates all-pass and mixed-pass multi-test submissions. CI runs the PostgreSQL and daemon workflows together.

Tests report skips when their required environment is absent. Configure the
backend using `backend/.env.example` and start it with `npm start` from
`backend`. See [API examples](api/examples.md) and the
[OpenAPI specification](api/openapi.yaml) for the authentication, submission and health API.
