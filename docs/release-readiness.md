# v1.0 release readiness

**Release candidate — not ready to publish.** Evidence below refers to the exact merged develop commit `b5029c9843c588e01dbcb93e3ef2eb27619321d5`, unless explicitly noted. This branch incorporates that integrated revision and keeps the documentation work; open follow-up PRs must still be integrated before the final release.

| Criterion | Status | Evidence / remaining action |
|---|---|---|
| Setup, architecture, configuration, recovery | Documented | [README](../README.md), [configuration](release-configuration.md), [deployment](release-deployment.md) |
| Sample judging workflow | CI verified on develop | [Full stack run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53216316552): five real verdicts, guest and instructor feedback. Capture interactive instructor demo on the team VM. |
| Automated regression | CI verified on develop | Build, OS-core, backend, database and frontend; [test evidence](test-results.md). |
| Security / isolation | Partial, public release blocked | [Security model](security-model.md); per-job filesystem/process boundaries and independent hostile workload/recovery checks remain outstanding. |
| Performance | Preliminary historical results | [Performance](performance.md); current workload queue latency, throughput, concurrency and resource benchmark evidence still required for TECH-56. |
| TECH-50 | Implementation merged to develop | [PR #134](https://github.com/JudgeBox-V10/JudgeBox/pull/134); issue #114 remains open for acceptance. |
| TECH-51 | CI green on current develop and #138 | [PR #135](https://github.com/JudgeBox-V10/JudgeBox/pull/135) was closed without merging; review worker recovery/regression evidence; [follow-up #138 CI](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53218511682) is green on its updated head. Issue #122 remains open. |
| TECH-52 | Integrated local Compose; follow-up pending review | [PR #137](https://github.com/JudgeBox-V10/JudgeBox/pull/137), [PR #139](https://github.com/JudgeBox-V10/JudgeBox/pull/139). [Follow-up #139 CI](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/53218692668) passed combined readiness, restart persistence and secret validation on its own head; recheck after merge. |
| TECH-53–56 | Open | [Cloud #124](https://github.com/JudgeBox-V10/JudgeBox/issues/124), [sandbox #125](https://github.com/JudgeBox-V10/JudgeBox/issues/125), [system checks #126](https://github.com/JudgeBox-V10/JudgeBox/issues/126), [performance #127](https://github.com/JudgeBox-V10/JudgeBox/issues/127). Team/instructor must confirm approved host/access/cost; no HTTPS URL or cloud deployment claimed. |
| Remaining PRs | Review and integration required | [#138](https://github.com/JudgeBox-V10/JudgeBox/pull/138), [#139](https://github.com/JudgeBox-V10/JudgeBox/pull/139), [#146](https://github.com/JudgeBox-V10/JudgeBox/pull/146) (evaluation interface CI green on its own head). |
| Main | Older release code and CI | [Previous main run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/49948245622); do not use it as evidence for the new candidate. |
| v1.0 tag and release | Not published | Gate on approved security, host/recovery, performance and review, then merge the latest integrated branch into main, verify main CI and publish release notes. |

## Final rehearsal checklist (team completes)

- [ ] Merge and review all intended follow-up PRs into develop, then rerun the integrated CI and full Compose smoke.
- [ ] Run the local demo with the instructor and capture real verdict, resource and review screenshots, plus controlled resource-limit/recovery evidence.
- [ ] Confirm hosting and cost, verify the isolation boundary and HTTPS deployment, record backup/restore and restart evidence.
- [ ] Measure sequential/concurrent workload performance as specified in TECH-56.
- [ ] Bring the release PR up to the final develop head, review the exact main merge, wait for its successful CI, and only then tag/publish v1.0.

No unchecked item is represented as completed.
