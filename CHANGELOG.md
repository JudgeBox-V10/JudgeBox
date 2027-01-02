# Changelog

## v1.0 — release candidate, unpublished

- Document the React, Express, PostgreSQL and C++ judge architecture and local setup.
- Describe the Compose deployment, backup and recovery procedures, and the sample judging workflow.
- Document submission history, instructor review/analytics, leaderboard, starter problems and local guest demo.
- Record full real C++ evaluation, per-case feedback, measured CPU/RSS, publication and execution limits.
- Add reproducible integration-test timing and record the available verification evidence.

### Known limitations

The release requires the outstanding integration reviews, a verified release merge and successful CI on the release commit. Full Docker and PostgreSQL checks passed for the current develop revision. Review and integrate pending PRs #138, #139 and #146, re-run all checks on the eventual main release commit, and verify independent sandbox/recovery/performance and approved cloud-host requirements before publishing. This candidate has not been tagged or published.
