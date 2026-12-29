# v1.0 release readiness

Status: **not ready to publish**. This document records the observed state during TECH-57 preparation.

| Criterion | Status | Evidence or next action |
|---|---|---|
| Setup, architecture and configuration | Documented | [README](../README.md), [configuration](release-configuration.md) |
| Deployment and recovery instructions | Documented, runtime unverified | [Deployment](release-deployment.md) |
| Sample judging workflow | Standalone verified | [Demo output](evidence/core-demo.txt); browser workflow still requires PostgreSQL and a running stack |
| Tests and timing | Partially verified | [Test results](test-results.md), [performance](performance.md) |
| Security model and independent assessment | Incomplete | Dedicated review and release sign-off remain outstanding |
| TECH-50 | Merged to develop | [PR #134](https://github.com/JudgeBox-V10/JudgeBox/pull/134) |
| TECH-51 | Closed without merge | [PR #135](https://github.com/JudgeBox-V10/JudgeBox/pull/135); worker regression coverage is present on develop, but the standalone PR was not merged |
| TECH-52 | Merged to develop | [PR #137](https://github.com/JudgeBox-V10/JudgeBox/pull/137); [follow-up #139](https://github.com/JudgeBox-V10/JudgeBox/pull/139) remains open |
| TECH-53 through TECH-56 | Open issues | [53](https://github.com/JudgeBox-V10/JudgeBox/issues/124), [54](https://github.com/JudgeBox-V10/JudgeBox/issues/125), [55](https://github.com/JudgeBox-V10/JudgeBox/issues/126), [56](https://github.com/JudgeBox-V10/JudgeBox/issues/127); completion not established |
| Main CI | Green on older main | [Run](https://github.com/JudgeBox-V10/JudgeBox/actions/runs/49948245622); develop is ahead |
| Required reviews and merge | Incomplete | [PR #138](https://github.com/JudgeBox-V10/JudgeBox/pull/138) and [PR #139](https://github.com/JudgeBox-V10/JudgeBox/pull/139) were open and reported blocked, with no submitted reviews returned. Their three reported checks succeeded. Branch-protection settings could not be read with the connected GitHub integration (403). |
| v1.0 tag and release | Not published | Wait for dependency completion, required reviews, release merge and successful checks on the release commit |

Before release, resolve the open dependencies, run the full application and recovery checks in a configured environment, obtain the required reviews, and verify the exact main commit and its checks. Do not tag or publish the candidate until those gates are satisfied.
