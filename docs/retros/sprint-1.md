# Sprint 1 — Retrospective

> **Record status:** Evidence-based retrospective draft reconstructed from the Sprint 1 plan and repository records. The repository does not contain completed stand-up comments or separate Sprint 1 retrospective minutes. The observations below are grounded in the available artifacts; they should not be represented as verbatim statements made during a team meeting.

## 1. Sprint information

| Field | Details |
|---|---|
| Project | JudgeBox |
| Course | Operating Systems Lab (CC323L) |
| Section | V10 |
| Planned duration | 2–8 December 2026 |
| Scrum Master | Emaan Binte Abbas |
| Product Owner | Haroon Waheed |
| Team | Emaan Binte Abbas, Fatima, Abdul Qavi, Ahmed Majid |
| Target deliverable | D2 — Standalone OS Core |
| Target release | v0.1 |

## 2. Sprint goal

Develop a standalone C++ judge daemon that compiles, executes and evaluates programming submissions using Linux operating-system mechanisms. The planned scope included resource limits, pipes, process management, a fixed worker pool, FIFO job scheduling, verdict generation, cleanup, a CLI, Docker and automated verification.

## 3. Sprint outcome supported by repository evidence

The Sprint 1 plan defines the intended scope, but the available GitHub history does not establish that every Sprint 1 commitment was completed by 8 December.

- [PR #47](https://github.com/JudgeBox-V10/JudgeBox/pull/47), for the Docker development environment, was opened on 4 December and later merged on 13 December. Its description records Docker build and execution checks, Valgrind verification, Linux process/pipe tests and container resource-limit checks.
- [PR #52](https://github.com/JudgeBox-V10/JudgeBox/pull/52), for GitHub Actions CI, was opened and merged on 13 December. It records a clean build, executable verification and application execution.
- [PR #54](https://github.com/JudgeBox-V10/JudgeBox/pull/54), for automatic compilation, was opened on 13 December and merged on 15 December. Its description reports 20 compiler test scenarios passing in the local Docker test harness.
- The Sprint 1 stand-up issue [#5](https://github.com/JudgeBox-V10/JudgeBox/issues/5) lists 4 and 7 December as scheduled stand-up dates, but its individual update fields remain Pending and it has no stand-up comments.

These records show work aligned with the Sprint 1 infrastructure and compilation goals, while also showing that some related PR integration occurred after the planned sprint end. They do not, by themselves, prove completion of the entire Sprint 1 backlog or a v0.1 release on 8 December.

## 4. What went well — evidence-based observations

- The sprint plan established a detailed OS-core scope, technical backlog, ownership and development workflow.
- Docker infrastructure work was submitted during the planned sprint window (PR #47), creating a reproducible Linux development environment.
- The Docker PR records verification of compilation, execution, Valgrind, process/pipe behavior and container resource limits.
- The later CI and compiler PRs provide documented automated build and compiler-test evidence (PRs #52 and #54).

## 5. What did not go well — evidence-based observations

- Sprint 1's Scrum evidence is incomplete: the stand-up issue does not contain the requested individual updates.
- The available PR history shows that the Docker work was merged after the planned sprint end, while the CI and compiler PRs were opened after that date. The planned 2–8 December delivery window and actual integration dates therefore need to be distinguished.
- The repository artifacts do not provide a complete Sprint 1 review record or a verified list of accepted, incomplete and carried-over backlog items as of 8 December.

## 6. Challenges and blockers

The Sprint 1 plan itself identifies integration conflicts, pipe deadlocks, runaway processes, zombie processes, worker failure, memory/descriptor leaks and schedule delays as project risks. These are documented risks, not confirmed incidents from Sprint 1 meeting minutes. No specific Sprint 1 blocker is attributed to a team member without supporting records.

## 7. Improvements for the next sprint

- Record each stand-up update directly in the sprint issue, including progress, next steps and blockers.
- Record sprint review outcomes and explicitly identify completed, partially completed and carried-over stories.
- Keep planned sprint dates separate from PR creation, review and merge dates.
- Agree shared interfaces before parallel implementation and verify integration against the current develop branch.
- Link each completed backlog item to its PR and test evidence.

## 8. Previous retrospective follow-up

No earlier retrospective record was located for Sprint 1.

## 9. Unfinished work and carryover

The available evidence does not provide a definitive Sprint 1 carryover list as of 8 December. The Sprint 1 planning document and the linked issues should be reviewed by the team to confirm which acceptance criteria remained open at sprint close.

## 10. Supporting evidence

- [Sprint 1 planning](../sprint-planning/sprint-1.md)
- [Sprint 1 stand-up issue #5](https://github.com/JudgeBox-V10/JudgeBox/issues/5)
- [PR #47 — Docker environment](https://github.com/JudgeBox-V10/JudgeBox/pull/47)
- [PR #52 — GitHub Actions CI](https://github.com/JudgeBox-V10/JudgeBox/pull/52)
- [PR #54 — Automatic compilation](https://github.com/JudgeBox-V10/JudgeBox/pull/54)

## 11. Conclusion

Sprint 1 established the planned foundation for the standalone JudgeBox OS core. Repository records show concrete Docker, CI and compiler work, but some integration occurred after the planned sprint end and the Scrum ceremony evidence is incomplete. The team should validate the historical meeting details and sprint-close backlog before treating this retrospective as a final account of what was discussed in the Sprint 1 review.
