# Verification results

Results below are from the isolated TECH-57 checkout. Evidence excerpts are in [evidence](evidence/). No cloud deployment or release was performed.

| Test | Expected | Actual | Status |
|---|---|---|---|
| `make clean && make -j4 && make check && make test` | Build and core suite succeed | Exit 0 on Ubuntu 24.04 WSL | Passed |
| `make test` (repeat) | Core suite succeeds | Exit 0; see [summary](evidence/core-test-summary.txt) | Passed |
| `python3 scripts/demo-core.py` | Addition gets AC | First attempt failed because the Windows-mounted workspace was unsuitable; temporary Linux workspace succeeded with AC | Passed after fix |
| `npm test --prefix frontend` | Frontend tests pass | 11 files, 43 tests passed, 0 failed | Passed |
| `npm run lint --prefix frontend` | Lint succeeds | Exit 0, 7 existing warnings | Passed with warnings |
| `npm run build --prefix frontend` | Production build succeeds | Exit 0 | Passed |
| Selected backend tests, first run | Functional tests pass | 27 passed, 1 failed, 1 skipped; `NODE_ENV` was missing and the database test lacked `TEST_DATABASE_URL` | Failed / skipped |
| `node --test tests/health.test.js tests/evaluation.service.test.js tests/submissionWorkflow.test.js` | Functional tests pass | 18 passed, 0 failed, 0 skipped after setting the required test environment | Passed |
| PostgreSQL integration | Live database tests pass | `TEST_DATABASE_URL` not configured | Blocked |
| `docker compose --env-file .env.example config --quiet` | Compose parses | Exit 0 | Passed |
| Compose build, startup and recovery | Services run and recover | Docker engine unavailable | Not verified |
| Browser-to-database-to-judge demonstration | Published problem receives AC | No local PostgreSQL or running Compose stack | Not verified |
| Full backend suite and independent security assessment | All release checks verified | Only selected functional backend tests were run locally | Not verified |

The first selected backend command was `node --test tests/health.test.js tests/evaluation.service.test.js tests/problem-management.test.js tests/submission.test.js tests/submissionWorkflow.test.js tests/tech50.integration.test.js tests/leaderboard.test.js`. The successful rerun set `NODE_ENV=test`, `PORT=3000`, `CORS_ORIGIN=http://localhost:5173` and `BODY_LIMIT=100kb`.

GitHub Actions reports a successful [develop run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/52578529837) for `5978a39` and a successful [main run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/49948245622) for the older `f21ac8b`. These are separate revisions. The feature branch has not inherited a successful CI result merely by being based on develop.
