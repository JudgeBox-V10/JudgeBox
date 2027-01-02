# Verification results

## Current integrated develop evidence

GitHub Actions [run 53216316552](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53216316552), push for `b5029c9843c588e01dbcb93e3ef2eb27619321d5`, completed successfully. This is actual automated execution, not just a code inspection.

| Test | Observed result |
|---|---|
| C++ build and module checks, core automated tests | Passed; all core test suites passed |
| Docker Compose validate and build | Passed |
| Full real Docker classroom demonstration | AC 5/5, WA 1/5, CE 0/5, RE 0/5, TLE 0/5; student/instructor feedback and measured resources agree |
| Backend automated tests | 88 passed, 0 failed, 10 skipped (live DB tests run separately) |
| Live PostgreSQL + real daemon integration | 19 passed, 0 failed, 0 skipped |
| Frontend tests | 17 files, 69 tests passed |
| Frontend lint/build | 0 lint errors (11 warnings); production bundle built |

The subsequent [PR #146 CI run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53217609151) also passed all three jobs and verified updated source/line highlighting and runtime feedback; its 73 frontend tests passed. It is a separate unmerged change, not part of the develop evidence above. The updated [#138 reliability CI](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53218511682) and [#139 deployment CI](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53218692668) both passed all jobs on their respective branches. #139 additionally generated fresh secrets and verified PostgreSQL/backend restart readiness and submission persistence. These follow-ups must be reviewed and tested together with #146 before the release.

## Historical TECH-57 checkout evidence

Original evidence in [evidence](evidence/) is preserved as historical, rather than relabeled as current:

- Ubuntu 24.04 WSL core tests and standalone addition demo succeeded; initial demo workspace failed because the Windows-mounted location had unsafe permissions.
- Earlier frontend run: 11 files / 43 tests passed; selected backend run: 18 passed after required environment setup.
- Historical three-run core integration timing and cumulative child RSS: see [performance](performance.md).
- Earlier local Docker and PostgreSQL execution were unavailable; the current CI run now verifies them.

## Remaining verification

The automated smoke runs through HTTP/Nginx/backend/PostgreSQL/Unix socket/real C++; it is not a recording of the teacher using the browser. Team-side interactive acceptance, independent isolation tests for resource abuse and workspace/network access, cloud HTTPS deployment, recovery/restore drills and current sequential/concurrent benchmarks remain unverified. See [release readiness](release-readiness.md).
