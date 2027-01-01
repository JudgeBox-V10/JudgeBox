# TECH-42 — Instructor Analytics API

All six endpoints require an authenticated instructor session in the existing `judgebox_session` cookie. Missing or invalid sessions return `401`; a student session returns `403`. Student IDs and roles come from persisted sessions, never query parameters. Submission and problem performance aggregates are limited to problems created by the authenticated instructor, matching the existing problem-management ownership policy. Responses contain aggregate data and student display names only; they do not return email addresses, source, passwords, sessions, or test-case content.

## Filters and reporting rules

The optional filters are supported by each endpoint:

| Parameter | Validation and meaning |
| --- | --- |
| `studentId` | Student UUID. Filters submissions to that student. |
| `problemId` | Problem UUID. Filters submissions to that problem. |
| `verdict` | One of `AC`, `WA`, `CE`, `TLE`, `RE`, `IE`. |
| `from` | Strict `YYYY-MM-DD` calendar date, inclusive. |
| `to` | Strict `YYYY-MM-DD` calendar date, inclusive. |

Dates use UTC calendar boundaries: `from=2026-01-01&to=2026-01-31` means `created_at >= 2026-01-01T00:00:00Z` and `created_at < 2026-02-01T00:00:00Z`. All filter dates apply to submission creation time. `from` must be on or before `to`. Invalid or unknown parameters return `400` with `error.code=INVALID_ANALYTICS_FILTER` and field details.

Completed student-facing outcomes are `AC`, `WA`, `CE`, `TLE`, and `RE` on `COMPLETED` submissions. Accepted submissions are `AC`; unsuccessful submissions are `WA`, `CE`, `TLE`, and `RE`. Pending submissions and `IE` are excluded from acceptance-rate denominators. Verdict distribution includes persisted non-null verdicts for `COMPLETED` and `FAILED` submissions, so `IE` remains visible there. Rates are percentages from 0 through 100, rounded to two decimal places, and are zero when the denominator is zero.

## Overview

`GET /api/analytics/overview`

Example: `GET /api/analytics/overview?from=2026-01-01&to=2026-01-31`

`totalStudents` counts registered student accounts (instructors are excluded); it is a population count and does not expose student identities. `totalProblems` counts only problems created by the authenticated instructor and is narrowed by `problemId` when supplied. Submission metrics use all supplied filters and are restricted to that instructor's problems.

```json
{
  "overview": {
    "totalStudents": 12,
    "totalProblems": 8,
    "totalSubmissions": 50,
    "acceptedSubmissions": 20,
    "unsuccessfulSubmissions": 25,
    "eligibleCompletedSubmissions": 45,
    "internalErrorSubmissions": 2,
    "acceptanceRatePercent": 44.44
  }
}
```

`totalSubmissions` includes pending and internal-error submissions for the instructor's problems in the filtered creation-time scope. Acceptance rate is `acceptedSubmissions / eligibleCompletedSubmissions * 100`; `IE` and unfinished submissions are excluded. Instructor accounts are not students.

## Verdict distribution

`GET /api/analytics/verdicts`

Example: `GET /api/analytics/verdicts?problemId=9b1636c5-c4ad-46ca-85f2-d918db432328`

```json
{
  "verdicts": {
    "total": 8,
    "verdicts": [
      { "verdict": "AC", "count": 3, "percentage": 37.5 },
      { "verdict": "WA", "count": 1, "percentage": 12.5 },
      { "verdict": "CE", "count": 1, "percentage": 12.5 },
      { "verdict": "TLE", "count": 1, "percentage": 12.5 },
      { "verdict": "RE", "count": 1, "percentage": 12.5 },
      { "verdict": "IE", "count": 1, "percentage": 12.5 }
    ]
  }
}
```

All six supported verdicts are returned, including zero-count entries. Percentages use all persisted final verdicts in scope, including `IE`; pending submissions without a verdict are excluded. Empty scope returns total and percentages as zero.

## Submission activity

`GET /api/analytics/activity`

Example: `GET /api/analytics/activity?from=2026-01-01&to=2026-01-07`

```json
{
  "activity": {
    "timezone": "UTC",
    "groupedBy": "submission created date",
    "days": [
      { "date": "2026-01-01", "count": 4 },
      { "date": "2026-01-03", "count": 2 }
    ]
  }
}
```

Counts include submissions in every lifecycle status. Dates with no submissions are omitted; an empty range returns an empty `days` array.

## Student performance

`GET /api/analytics/students?page=1&pageSize=20`

Pagination defaults to page 1 and 20 students; page size is limited to 100 and page to 1,000,000. Only students with eligible completed outcomes in the filtered scope are included. Rows are ordered by latest eligible submission timestamp descending, then student UUID for stable pagination.

```json
{
  "students": [
    {
      "studentId": "a2512cee-7afb-45fb-8d0a-dc41eb2b46ef",
      "name": "Ada",
      "totalAttempts": 5,
      "acceptedSubmissions": 3,
      "unsuccessfulSubmissions": 2,
      "acceptanceRatePercent": 60,
      "problemsSolved": 2,
      "lastSubmissionAt": "2026-01-31T12:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 }
}
```

`problemsSolved` counts distinct problems with at least one accepted submission. Attempts and rate use only eligible completed outcomes, so internal errors and unfinished submissions do not affect them. Empty results return an empty list and zero pagination totals. Email, source and session information are never returned.

## Problem performance

`GET /api/analytics/problems?studentId=...&verdict=AC`

Only problems created by the authenticated instructor are returned, unless `problemId` narrows the list. Problems with no eligible matching attempts have zero counts and zero rates. An ID belonging to another instructor returns an empty list.

```json
{
  "problems": [
    {
      "problemId": "9b1636c5-c4ad-46ca-85f2-d918db432328",
      "title": "Two Sum",
      "difficulty": "Easy",
      "totalAttempts": 5,
      "acceptedSubmissions": 3,
      "unsuccessfulSubmissions": 2,
      "acceptanceRatePercent": 60,
      "distinctStudentsAttempted": 4,
      "distinctStudentsSolved": 3,
      "solveRatePercent": 75
    }
  ]
}
```

Attempts and acceptance rate use eligible completed outcomes. `distinctStudentsAttempted` counts students with at least one eligible attempt. `distinctStudentsSolved` counts students with at least one accepted attempt; repeated accepted submissions by one student count once. Solve rate is distinct students solved divided by distinct students attempted. No test-case data or source is included.

## Execution statistics

`GET /api/analytics/execution?from=2026-01-01&to=2026-01-31`

```json
{
  "execution": {
    "measurementScope": "evaluation_results rows are per-test-case execution records; submission counts below are distinct persisted submissions.",
    "reachedExecutionSubmissions": 30,
    "timeLimitExceededSubmissions": 3,
    "runtimeErrorSubmissions": 2,
    "compilationErrorSubmissions": 4,
    "timeoutRatePercent": 10,
    "evaluationRecordCount": 72,
    "executionTimeMeasurementCount": 68,
    "executionDurationSubmissionCount": 30,
    "averageExecutionTimeMs": 22.5,
    "maximumExecutionTimeMs": 93,
    "memoryMeasurementCount": 68,
    "averageMemoryBytes": 1200000,
    "maximumMemoryBytes": 4000000,
    "cpuTimeMeasurementCount": 40,
    "averageCpuTimeMs": 8.2,
    "maximumCpuTimeMs": 35
  }
}
```

Execution records are per-test-case rows. `evaluationRecordCount`, memory statistics, and CPU statistics count valid per-case records; their measurement counts use non-null values for the corresponding field. Their averages and maxima are per-case measurements. `executionTimeMeasurementCount` is the number of non-null per-case duration measurements. For the US-14 average execution duration, valid per-case durations are summed per submission and `averageExecutionTimeMs` is averaged over submissions with at least one duration; `executionDurationSubmissionCount` is that denominator. `maximumExecutionTimeMs` is the maximum per-submission sum. Missing values remain `null` and are not treated as zero. Measurements from valid completed cases are retained even if another case made the overall submission fail internally; IE case rows themselves are excluded. TLE, RE and CE counts are distinct completed submission counts. Timeout rate is completed TLE submissions divided by completed `AC`, `WA`, `TLE`, and `RE` submissions. The schema does not store compilation duration or process-level metrics, so those are not reported.

## Errors

Invalid query filters return HTTP `400`:

```json
{
  "error": {
    "code": "INVALID_ANALYTICS_FILTER",
    "message": "Check the analytics query parameters.",
    "fields": [{ "field": "verdict", "message": "Invalid option: expected one of ..." }]
  }
}
```

Missing or invalid sessions return `401`; an authenticated non-instructor returns `403`. Unexpected database failures use the existing centralized `500` response.
