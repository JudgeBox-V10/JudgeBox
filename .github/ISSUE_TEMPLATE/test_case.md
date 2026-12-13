---
name: Testing Story
about: Define test cases and verify feature correctness
title: "TEST-XX: "
labels: testing
assignees: ''
---

## Testing Story

As a JudgeBox developer,
I want to verify [feature or behaviour],
so that [correctness, reliability or robustness benefit].

## Related Feature

- Related issue: #ISSUE_NUMBER
- Feature or module:

## Test Objective

Describe what this testing story must verify.

## Test Environment

- **Operating system:**
- **Docker environment:**
- **Required tools:**
- **Preconditions:**

## Test Cases

| Test ID | Scenario | Input or Condition | Expected Result | Actual Result | Status |
|---------|----------|--------------------|-----------------|---------------|--------|
| TC-01 | Normal case | | | | Pending |
| TC-02 | Edge case | | | | Pending |
| TC-03 | Invalid input | | | | Pending |
| TC-04 | Failure condition | | | | Pending |

## Test Execution Steps

1. Prepare the required environment.
2. Provide the specified input.
3. Execute the feature or test.
4. Observe the actual output.
5. Compare the actual and expected results.
6. Record the result and supporting evidence.

## Acceptance Criteria

- [ ] Required test cases are implemented and executed.
- [ ] Actual results match expected results.
- [ ] Relevant failure conditions are tested.
- [ ] Failed tests are documented and linked to bug issues.
- [ ] Automated tests are added where applicable.

## OS Verification

Complete only the applicable checks.

- [ ] Child processes are correctly reaped.
- [ ] No zombie processes remain.
- [ ] Unused file descriptors are closed.
- [ ] Memory allocations are correctly released.
- [ ] CPU and memory limits are enforced.
- [ ] Concurrent operations behave correctly.
- [ ] Valgrind verification passes.

## Planning Details

- **Owner:** @username
- **Story Points:** [1, 2, 3, 5 or 8]
- **Priority:**
- **Sprint:**
- **Milestone:**

## Test Evidence

Attach relevant terminal output, logs, screenshots,
CI results or test reports.

## Definition of Done

- [ ] All applicable acceptance criteria are satisfied.
- [ ] Test results are documented.
- [ ] Tests pass inside Docker.
- [ ] Relevant automated tests pass in CI.
- [ ] Test-related code or documentation is reviewed.
- [ ] Changes are merged into main through an approved PR.
