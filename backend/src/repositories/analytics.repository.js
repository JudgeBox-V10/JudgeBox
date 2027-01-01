const VERDICTS = ['AC', 'WA', 'CE', 'TLE', 'RE', 'IE'];
const ELIGIBLE = "status = 'COMPLETED' AND verdict IN ('AC','WA','CE','TLE','RE')";
const REACHED_EXECUTION = "f.status = 'COMPLETED' AND f.verdict IN ('AC','WA','TLE','RE')";

const FILTERED = `WITH filtered AS (
  SELECT s.id, s.user_id, s.problem_id, s.status, s.verdict, s.created_at, s.completed_at
  FROM submissions s
  JOIN users u ON u.id = s.user_id AND u.role = 'student'
  JOIN problems p ON p.id = s.problem_id AND p.creator_id = $6
  WHERE ($1::uuid IS NULL OR s.user_id = $1)
    AND ($2::uuid IS NULL OR s.problem_id = $2)
    AND ($3::text IS NULL OR s.verdict = $3)
    AND ($4::timestamptz IS NULL OR s.created_at >= $4)
    AND ($5::timestamptz IS NULL OR s.created_at < $5)
)`;

function valuesFor(filter = {}, instructorId) {
  return [filter.studentId || null, filter.problemId || null, filter.verdict || null,
    filter.from || null, filter.to || null, instructorId || null];
}

function numeric(row, field) {
  return row[field] == null ? null : Number(row[field]);
}

function percent(part, whole) {
  return whole ? Math.round(part / whole * 10000) / 100 : 0;
}

function distributionPercentages(counts, total) {
  if (!total) return counts.map(() => 0);
  const exactBasisPoints = counts.map(count => count * 10000 / total);
  const basisPoints = exactBasisPoints.map(Math.floor);
  let remaining = 10000 - basisPoints.reduce((sum, value) => sum + value, 0);
  const order = exactBasisPoints.map((value, index) => ({ index, remainder: value - basisPoints[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < remaining; i++) basisPoints[order[i % order.length].index]++;
  return basisPoints.map(value => value / 100);
}

function createAnalyticsRepository(pool) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('A database pool with a query function is required.');

  async function filtered(sql, filter, instructorId, extraValues = []) {
    return pool.query(`${FILTERED} ${sql}`, [...valuesFor(filter, instructorId), ...extraValues]);
  }

  return {
    async overview(filter = {}, instructorId) {
      const { rows: [row] } = await filtered(`SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'student' AND (demo_role IS NOT NULL) = EXISTS (SELECT 1 FROM users WHERE id=$6 AND demo_role='instructor') AND ($1::uuid IS NULL OR id = $1)) AS total_students,
        (SELECT COUNT(*) FROM problems WHERE creator_id = $6 AND ($2::uuid IS NULL OR id = $2)) AS total_problems,
        COUNT(f.id) AS total_submissions,
        COUNT(f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'AC') AS accepted,
        COUNT(f.id) FILTER (WHERE f.${ELIGIBLE} AND f.verdict <> 'AC') AS unsuccessful,
        COUNT(f.id) FILTER (WHERE f.${ELIGIBLE}) AS eligible_completed,
        COUNT(f.id) FILTER (WHERE f.status IN ('COMPLETED','FAILED') AND f.verdict = 'IE') AS internal_errors
        FROM filtered f`, filter, instructorId);
      const accepted = numeric(row, 'accepted');
      const unsuccessful = numeric(row, 'unsuccessful');
      return {
        totalStudents: numeric(row, 'total_students'),
        totalProblems: numeric(row, 'total_problems'),
        totalSubmissions: numeric(row, 'total_submissions'),
        acceptedSubmissions: accepted,
        unsuccessfulSubmissions: unsuccessful,
        eligibleCompletedSubmissions: numeric(row, 'eligible_completed'),
        internalErrorSubmissions: numeric(row, 'internal_errors'),
        acceptanceRatePercent: percent(accepted, accepted + unsuccessful),
      };
    },

    async verdicts(filter = {}, instructorId) {
      const { rows } = await filtered(`SELECT f.verdict, COUNT(*) AS count
        FROM filtered f
        WHERE f.status IN ('COMPLETED','FAILED') AND f.verdict IS NOT NULL
        GROUP BY f.verdict`, filter, instructorId);
      const counts = new Map(rows.map(row => [row.verdict, numeric(row, 'count')]));
      const values = VERDICTS.map(verdict => counts.get(verdict) || 0);
      const total = values.reduce((sum, count) => sum + count, 0);
      const percentages = distributionPercentages(values, total);
      return {
        total,
        verdicts: VERDICTS.map((verdict, index) => ({ verdict, count: values[index], percentage: percentages[index] })),
      };
    },

    async activity(filter = {}, instructorId) {
      const { rows } = await filtered(`SELECT (f.created_at AT TIME ZONE 'UTC')::date::text AS date,
          COUNT(*) AS count
        FROM filtered f
        GROUP BY 1
        ORDER BY 1`, filter, instructorId);
      return { timezone: 'UTC', groupedBy: 'submission created date',
        days: rows.map(row => ({ date: row.date, count: numeric(row, 'count') })) };
    },

    async students(filter = {}, instructorId) {
      const page = filter.page || 1;
      const pageSize = filter.pageSize || 20;
      const offset = (page - 1) * pageSize;
      const { rows } = await filtered(`, eligible AS (
          SELECT * FROM filtered WHERE ${ELIGIBLE}
        ), student_stats AS (
          SELECT e.user_id,
            COUNT(*) AS attempts,
            COUNT(*) FILTER (WHERE e.verdict = 'AC') AS accepted,
            COUNT(*) FILTER (WHERE e.verdict <> 'AC') AS unsuccessful,
            COUNT(DISTINCT e.problem_id) FILTER (WHERE e.verdict = 'AC') AS solved,
            MAX(e.created_at) AS last_submission_at
          FROM eligible e
          GROUP BY e.user_id
        )
        SELECT totals.total, page.id, page.name, page.attempts, page.accepted,
          page.unsuccessful, page.solved, page.last_submission_at
        FROM (SELECT COUNT(*) AS total FROM student_stats) totals
        LEFT JOIN LATERAL (
          SELECT ss.*, u.id, u.name
          FROM student_stats ss JOIN users u ON u.id = ss.user_id
          WHERE u.role = 'student'
          ORDER BY ss.last_submission_at DESC, u.id
          LIMIT $7 OFFSET $8
        ) page ON TRUE`, filter, instructorId, [pageSize, offset]);
      const total = numeric(rows[0] || {}, 'total') || 0;
      return {
        students: rows.filter(row => row.id !== null).map(row => {
          const attempts = numeric(row, 'attempts');
          const accepted = numeric(row, 'accepted');
          return {
            studentId: row.id,
            name: row.name,
            totalAttempts: attempts,
            acceptedSubmissions: accepted,
            unsuccessfulSubmissions: numeric(row, 'unsuccessful'),
            acceptanceRatePercent: percent(accepted, attempts),
            problemsSolved: numeric(row, 'solved'),
            lastSubmissionAt: row.last_submission_at,
          };
        }),
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async problems(filter = {}, instructorId) {
      const { rows } = await filtered(`, eligible AS (
          SELECT * FROM filtered WHERE ${ELIGIBLE}
        )
        SELECT p.id, p.title, p.difficulty,
          COUNT(e.id) AS attempts,
          COUNT(e.id) FILTER (WHERE e.verdict = 'AC') AS accepted,
          COUNT(e.id) FILTER (WHERE e.verdict <> 'AC') AS unsuccessful,
          COUNT(DISTINCT e.user_id) AS attempted_students,
          COUNT(DISTINCT e.user_id) FILTER (WHERE e.verdict = 'AC') AS solved_students
        FROM problems p LEFT JOIN eligible e ON e.problem_id = p.id
        WHERE p.creator_id = $6 AND ($2::uuid IS NULL OR p.id = $2)
        GROUP BY p.id, p.title, p.difficulty
        ORDER BY p.title, p.id`, filter, instructorId);
      return rows.map(row => {
        const attempts = numeric(row, 'attempts');
        const accepted = numeric(row, 'accepted');
        const attemptedStudents = numeric(row, 'attempted_students');
        const solvedStudents = numeric(row, 'solved_students');
        return {
          problemId: row.id,
          title: row.title,
          difficulty: row.difficulty,
          totalAttempts: attempts,
          acceptedSubmissions: accepted,
          unsuccessfulSubmissions: numeric(row, 'unsuccessful'),
          acceptanceRatePercent: percent(accepted, attempts),
          distinctStudentsAttempted: attemptedStudents,
          distinctStudentsSolved: solvedStudents,
          solveRatePercent: percent(solvedStudents, attemptedStudents),
        };
      });
    },

    async execution(filter = {}, instructorId) {
      const { rows: [row] } = await filtered(`, measured_cases AS (
          SELECT f.id AS submission_id, er.id AS evaluation_id, er.execution_time_ms,
            er.memory_bytes, er.cpu_time_ms
          FROM filtered f
          JOIN evaluation_results er ON er.submission_id = f.id
          WHERE f.status IN ('COMPLETED','FAILED')
            AND er.verdict IN ('AC','WA','TLE','RE')
        ), submission_durations AS (
          SELECT submission_id, SUM(execution_time_ms) AS total_execution_time_ms
          FROM measured_cases
          WHERE execution_time_ms IS NOT NULL
          GROUP BY submission_id
        )
        SELECT
        COUNT(DISTINCT f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'TLE') AS timeouts,
        COUNT(DISTINCT f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'RE') AS runtime_errors,
        COUNT(DISTINCT f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'CE') AS compilation_errors,
        COUNT(DISTINCT f.id) FILTER (WHERE ${REACHED_EXECUTION}) AS reached_execution,
        COUNT(mc.evaluation_id) AS evaluation_records,
        COUNT(mc.execution_time_ms) AS execution_time_measurements,
        (SELECT COUNT(*) FROM submission_durations) AS execution_duration_submissions,
        (SELECT AVG(total_execution_time_ms) FROM submission_durations) AS average_execution_time_ms,
        (SELECT MAX(total_execution_time_ms) FROM submission_durations) AS maximum_execution_time_ms,
        COUNT(mc.memory_bytes) AS memory_measurements,
        AVG(mc.memory_bytes) AS average_memory_bytes,
        MAX(mc.memory_bytes) AS maximum_memory_bytes,
        COUNT(mc.cpu_time_ms) AS cpu_time_measurements,
        AVG(mc.cpu_time_ms) AS average_cpu_time_ms,
        MAX(mc.cpu_time_ms) AS maximum_cpu_time_ms
        FROM filtered f
        LEFT JOIN measured_cases mc ON mc.submission_id = f.id`, filter, instructorId);
      const reached = numeric(row, 'reached_execution');
      const timeouts = numeric(row, 'timeouts');
      return {
        measurementScope: 'evaluation_results rows are per-test-case execution records; submission counts below are distinct persisted submissions.',
        reachedExecutionSubmissions: reached,
        timeLimitExceededSubmissions: timeouts,
        runtimeErrorSubmissions: numeric(row, 'runtime_errors'),
        compilationErrorSubmissions: numeric(row, 'compilation_errors'),
        timeoutRatePercent: percent(timeouts, reached),
        evaluationRecordCount: numeric(row, 'evaluation_records'),
        executionTimeMeasurementCount: numeric(row, 'execution_time_measurements'),
        executionDurationSubmissionCount: numeric(row, 'execution_duration_submissions'),
        averageExecutionTimeMs: numeric(row, 'average_execution_time_ms'),
        maximumExecutionTimeMs: numeric(row, 'maximum_execution_time_ms'),
        memoryMeasurementCount: numeric(row, 'memory_measurements'),
        averageMemoryBytes: numeric(row, 'average_memory_bytes'),
        maximumMemoryBytes: numeric(row, 'maximum_memory_bytes'),
        cpuTimeMeasurementCount: numeric(row, 'cpu_time_measurements'),
        averageCpuTimeMs: numeric(row, 'average_cpu_time_ms'),
        maximumCpuTimeMs: numeric(row, 'maximum_cpu_time_ms'),
      };
    },
  };
}

module.exports = { createAnalyticsRepository };
