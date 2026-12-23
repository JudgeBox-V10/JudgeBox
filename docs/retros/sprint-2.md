# Sprint 2 — Retrospective

## 1. Sprint information

| Field | Details |
|---|---|
| Project | JudgeBox |
| Course | Operating Systems Lab (CC323L) |
| Section | V10 |
| Sprint | Sprint 2 |
| Scrum Master | Fatima |
| Team | Emaan Binte Abbas, Fatima, Abdul Qavi, Ahmed Majid |
| Review and retrospective date | 16 December 2026 |
| Follow-up recorded | 17 December 2026 |

## 2. Sprint goal

Connect the C++ judge core with the application backend, set up the database and build the foundation for an online code-evaluation system. The sprint also included authentication, frontend setup and automated testing.

The objectives were to establish a socket protocol, maintain job status, prepare a REST API and persistent database, introduce secure user access and verify integrated work through automated tests.

## 3. Sprint outcome

The core, socket layer, backend foundation, database and authentication were integrated. The complete student submission workflow was not finished. Remaining API, persistence and result-retrieval work carries forward to Sprint 3.

The Sprint 2 release is an integrated development milestone, not a feature-complete application.

## 4. What went well

- The team established the main JudgeBox architecture and connected the OS core to the backend communication layer.
- Database migrations, authentication, role-based access and frontend setup provided a foundation for the next sprint.
- Automated tests helped identify integration problems before release.
- The Node.js socket test targets passed.
- Release PR #94 was merged into main, and CI run #102 completed successfully.

## 5. What did not go well

- Incorrect PR target branches increased integration effort. PR #92 was merged into the TECH-25 feature branch instead of develop; the combined changes needed to be integrated through PR #91.
- Overlapping changes to shared OS-core modules caused compatibility problems.
- PR #66 introduced a separate daemon and an incompatible submission protocol, so it was excluded from the release.
- Backend CI required correction because the database CLI test runner was being discovered as a unit test.
- Dependencies between database, authentication and submission features, along with unfinished assigned tasks, affected completion of the full workflow.

## 6. What the team learned

- Code compiling or passing an earlier CI run does not prove that it works with the latest integrated architecture.
- Shared interfaces should be agreed before parallel development.
- PR base branches must be checked before changes are merged.
- Database-dependent tests must run in the correct environment.
- Existing modules should be reused rather than duplicated.
- Unfinished work should be recorded openly and carried forward.

## 7. Improvements for Sprint 3

- Review all carryover issues and dependencies at the start of Sprint 3.
- Fatima should prioritize TECH-34 and TECH-35, reusing the existing authentication, database and daemon interfaces.
- Review Ahmed's outstanding tasks against their acceptance criteria.
- Each member should update the project board and report blockers during stand-ups.
- Before every merge, check the target branch, review changes against develop, run relevant tests and confirm CI.
- Complete TECH-36 workflow testing and documentation after the submission API and result retrieval are integrated.

## 8. Previous retrospective follow-up

This is the Sprint 2 retrospective. The source progress report does not provide a completed Sprint 1 retrospective action-item tracker, so no Sprint 1 follow-up is claimed here.

## 9. Work carried forward to Sprint 3

| Task | Remaining work |
|---|---|
| TECH-34 (#76) | Submission API, asynchronous evaluation, database result persistence and recovery. |
| TECH-35 (#77) | The issue body places this work in Sprint 3: complete the authentication interface, protected navigation, status/result APIs and ownership checks. **Repository discrepancy:** GitHub currently marks #77 closed even though its body lists it as Sprint 3 backlog and its Definition of Done remains unchecked; confirm the issue status with the team. |
| US-04 (#16) | Complete end-to-end submission workflow; PR #66 was excluded from this release. |
| Ahmed's pending tasks | Complete outstanding pipe I/O, descriptor management and daemon-worker IPC tasks, and reconcile remaining work on the project board. |

## 10. Supporting evidence

- [PR #79 — Express backend foundation](https://github.com/JudgeBox-V10/JudgeBox/pull/79)
- [PR #86 — Authentication and role-based access](https://github.com/JudgeBox-V10/JudgeBox/pull/86)
- [PR #89 — PostgreSQL schema and migrations](https://github.com/JudgeBox-V10/JudgeBox/pull/89)
- [PR #90 — Core integration and process cleanup](https://github.com/JudgeBox-V10/JudgeBox/pull/90)
- [PR #91 — Unix domain socket server](https://github.com/JudgeBox-V10/JudgeBox/pull/91)
- [PR #92 — Socket connection handling](https://github.com/JudgeBox-V10/JudgeBox/pull/92)
- [PR #93 — Daemon and socket integration](https://github.com/JudgeBox-V10/JudgeBox/pull/93)
- [PR #94 — Sprint 2 release merge](https://github.com/JudgeBox-V10/JudgeBox/pull/94)
- [Issue #16 — US-04](https://github.com/JudgeBox-V10/JudgeBox/issues/16)
- [Issue #76 — TECH-34](https://github.com/JudgeBox-V10/JudgeBox/issues/76)
- [Issue #77 — TECH-35](https://github.com/JudgeBox-V10/JudgeBox/issues/77)
- [CI run #102](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/49947492663)

## 11. Conclusion

Sprint 2 established the main technical foundation of JudgeBox. The integrated release provides the OS core, socket communication, backend, database and authentication foundation. The next sprint must complete the student submission workflow, frontend integration and end-to-end testing.
