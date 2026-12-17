# Sprint 2 — Scrum Meeting Minutes

## Sprint information

| Field | Details |
|---|---|
| Project | JudgeBox |
| Course | Operating Systems Lab (CC323L) |
| Section | V10 |
| Sprint | Sprint 2 |
| Scrum Master | Fatima |
| Team | Emaan Binte Abbas, Fatima, Abdul Qavi, Ahmed Majid |
| Source | JudgeBox Sprint 2 Progress Report |

## Meeting 1 — Sprint planning

**Date:** 10 December 2026  
**Attendees:** Emaan Binte Abbas, Fatima, Abdul Qavi and Ahmed Majid.

**Agenda:** Review the Sprint 1 OS core, pending tasks, Sprint 2 objectives and dependencies between the daemon, backend and database.

**Discussion summary:** The team reviewed the existing compiler, executor, resource limits and worker pool. The next priority was to connect these modules to the backend rather than build a second execution engine. Unix domain sockets were selected for communication. The team also discussed unfinished pipe redirection, non-blocking I/O and worker IPC tasks, and the need to distinguish existing core functionality from incomplete assigned issues.

**Action items:**
- Emaan: focus on core integration and socket communication.
- Abdul Qavi: work on database and authentication.
- Fatima: coordinate the sprint and submission-related work.
- Ahmed: continue assigned pending tasks.
- Use feature branches from develop, keep the project board updated and review changes before merging.

## Meeting 2 — Progress meeting

**Date:** 12 December 2026  
**Attendees:** Emaan Binte Abbas, Fatima, Abdul Qavi and Ahmed Majid.

**Agenda:** Check individual progress, review open PRs, identify blocked work and discuss build and integration difficulties.

**Discussion summary:** Work on the daemon, queue, worker availability and job status had to use shared interfaces. Changes to these interfaces could affect other branches, so integration order was important. Some tasks were still incomplete and could not be marked Done simply because related functionality existed elsewhere. The team reviewed the need for reproducible Docker builds and consistent CI checks.

**Action items:**
- Compare changes against the latest develop branch.
- Resolve conflicts without removing working modules.
- Test each component before integration.
- Report blockers during stand-ups.
- Keep unfinished issues open and avoid duplicate code.

## Meeting 3 — Integration and testing

**Date:** 14 December 2026  
**Attendees:** Emaan Binte Abbas, Fatima, Abdul Qavi and Ahmed Majid.

**Agenda:** Review socket communication, backend setup, database dependencies and readiness of authentication and submission features.

**Discussion summary:** The C++ daemon and Node.js backend needed a consistent socket protocol for requests, status and results. The backend required a working Node.js environment and PostgreSQL schema before higher-level features could be integrated. The team identified the need to test socket connections, worker dispatch and error handling separately before testing the full application.

**Action items:**
- Verify socket protocol compatibility.
- Run core and backend tests.
- Check database migrations and authentication.
- Review CI results.
- Ensure backend services communicate with the existing daemon rather than execute student code directly.

## Meeting 4 — Sprint review and retrospective

**Date:** 16 December 2026  
**Attendees:** Emaan Binte Abbas, Fatima, Abdul Qavi and Ahmed Majid.

**Agenda:** Review completed work, remaining tasks, integration risks and the scope of the Sprint 2 release.

**Discussion summary:** The review focused on the integrated OS core, socket communication, backend, database and authentication foundation. The complete submission workflow and some of Ahmed's assigned tasks remained unfinished. The team agreed that incomplete work should not be included merely to meet the sprint deadline. The release would represent integrated progress rather than a feature-complete application.

**Action items:**
- Carry TECH-34 and TECH-35 and outstanding assigned tasks into Sprint 3.
- Keep US-04 open until submission and result retrieval work end to end.
- Prepare the develop-to-main release PR, verify CI and preserve the existing contribution history.

## Post-review follow-up — 17 December 2026

The progress report records the following follow-up:
- PR #89 (database) and PR #86 (authentication and authorization) were integrated.
- PR #66 was reviewed and excluded because it contained duplicate OS-core changes and incompatible interfaces.
- Socket tests passed after Node.js setup.
- Release PR #94 merged into main and CI run #102 passed.

## Supporting evidence

The meeting details above are transcribed from the team's Sprint 2 Progress Report. Repository evidence linked from that report includes:
- [PR #86 — Authentication and authorization](https://github.com/JudgeBox-V10/JudgeBox/pull/86)
- [PR #89 — PostgreSQL schema and migrations](https://github.com/JudgeBox-V10/JudgeBox/pull/89)
- [PR #94 — Sprint 2 release merge](https://github.com/JudgeBox-V10/JudgeBox/pull/94)
- [CI run #102](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/49947492663)
- [Issue #76 — TECH-34](https://github.com/JudgeBox-V10/JudgeBox/issues/76)
- [Issue #77 — TECH-35](https://github.com/JudgeBox-V10/JudgeBox/issues/77)
