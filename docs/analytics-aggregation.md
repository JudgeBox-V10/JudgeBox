# Analytics aggregation

The internal analytics service reads PostgreSQL through
`createAnalyticsRepository` and `createAnalyticsService`. The controller
maps each method to a response object keyed by the method name. HTTP routes
are not registered by this implementation. The methods below describe the
internal data contract.

The intended registration point is `backend/src/routes/index.js`, under the
existing `/api` mount in `backend/src/app.js`. No `/api/analytics/*` routes
are currently registered. The controllers are not reachable over HTTP.
Instructor access and visibility enforcement must be completed before
registering them.

## Controller responses

The intended GET paths are listed below. They are not registered yet.

| Path | Response property |
| --- | --- |
| `/api/analytics/overview` | `overview` |
| `/api/analytics/verdicts` | `verdicts` |
| `/api/analytics/activity` | `activity` |
| `/api/analytics/students` | `students` |
| `/api/analytics/problems` | `problems` |
| `/api/analytics/execution` | `execution` |

Each handler returns a JSON object with one property named for the method.
`overview` and `execution` contain objects. `verdicts`, `activity`,
`students` and `problems` contain arrays of objects.

Counts are numbers. Rates are numbers. IDs, names, titles, verdicts and UTC
days are strings. `averageExecutionMs` and `averageMemoryBytes` are numbers
or null. Execution minima and maxima are also numbers or null. For example, the internal overview response is

```json
{"overview":{"students":0,"problems":0,"total":0,"accepted":0,"unsuccessful":0,"acceptanceRate":0}}
```

| Method | Returned fields |
| --- | --- |
| `overview` | students, problems, total, accepted, unsuccessful, acceptanceRate |
| `verdicts` | Array of verdict and total for terminal submissions |
| `activity` | Array of UTC day and total |
| `students` | Array of id, name, total, accepted, unsuccessful, acceptanceRate |
| `problems` | Array of id, title, total, accepted, unsuccessful, acceptanceRate, attempted, solved, solveRate |
| `execution` | reached, timeouts, timeoutRate, averageExecutionMs, minExecutionMs, maxExecutionMs, averageMemoryBytes, byProblem |

`byProblem` contains id, title, averageExecutionMs, minExecutionMs and
maxExecutionMs for problems with matching evaluation results. Durations are
per-test recorded measurements in milliseconds, not whole-submission times.

## Filters

Each method accepts an optional object with `studentId`, `problemId`, `verdict`,
`from` and `to`. IDs are UUIDs. Verdicts are AC, WA, CE, TLE, RE and IE.
Dates are ISO timestamps with an offset. The lower bound is inclusive and
the upper bound is exclusive. When both are present, the lower bound must
precede the upper bound.
`startDate` and `endDate` select UTC calendar days. The end day is inclusive
and is converted to the next day's exclusive boundary. Timestamp values for
these two parameters are first reduced to their UTC day. Conflicting values
for the same boundary are rejected.

The controller returns HTTP 400 with an `INVALID_ANALYTICS_FILTER` error and
field messages when validation fails.

Filters apply to submission creation time and the submission's student,
problem and verdict. Overview student and problem totals use their respective
ID filters and are independent of submission dates and verdicts. Student and
problem lists retain entities with no matching submissions. Activity includes
only days with submissions.

## Metrics

Only submissions belonging to students are aggregated. Total includes
unfinished submissions. Accepted and unsuccessful counts use completed
submissions with AC and with WA, CE, TLE or RE respectively. Acceptance rate
is accepted divided by accepted plus unsuccessful. Failed, unfinished and IE
submissions are excluded from that denominator.

For each problem, attempted is the number of distinct students with a
completed AC, WA, CE, TLE or RE submission. Solved is the number of distinct
students with a completed AC submission. Solve rate is solved divided by
attempted.

Execution is inferred from completed AC, WA, TLE or RE verdicts. Timeout
rate is TLE divided by that count. Execution and memory averages use
nonnegative recorded per-test measurements for those submissions and
compatible result verdicts. Missing measurements produce null averages.
Rates are fractions from zero to one and return zero for a zero denominator.
No unrecorded OS-core measurements are inferred.

## Integration status

Instructor-facing HTTP endpoints, their visibility policy and API verification
remain outstanding. The aggregation methods are intended for internal use
until the applicable instructor scope is established and enforced.
