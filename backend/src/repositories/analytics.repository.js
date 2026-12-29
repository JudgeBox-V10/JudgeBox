// Submission filters use creation time and a half-open interval [from, to).
const filtered = `
  WITH filtered AS (
    SELECT s.id, s.user_id, s.problem_id, s.status, s.verdict, s.created_at
    FROM submissions s JOIN users u ON u.id = s.user_id AND u.role = 'student'
    WHERE ($1::uuid IS NULL OR s.user_id = $1)
      AND ($2::uuid IS NULL OR s.problem_id = $2)
      AND ($3::text IS NULL OR s.verdict = $3)
      AND ($4::timestamptz IS NULL OR s.created_at >= $4)
      AND ($5::timestamptz IS NULL OR s.created_at < $5)
  )`;

const counts = `
  COUNT(f.id) AS total,
  COUNT(f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'AC') AS accepted,
  COUNT(f.id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict IN ('WA','CE','TLE','RE')) AS unsuccessful`;

function numbers(row, fields) {
  const result = { ...row };
  for (const field of fields) result[field] = row[field] == null ? null : Number(row[field]);
  return result;
}
function rate(numerator, denominator) {
  return denominator ? numerator / denominator : 0;
}
function withRates(row) {
  const result = numbers(row, ["total", "accepted", "unsuccessful"]);
  return { ...result, acceptanceRate: rate(result.accepted, result.accepted + result.unsuccessful) };
}

function createAnalyticsRepository(pool) {
  if (!pool || typeof pool.query !== "function") throw new TypeError("A database pool with a query function is required.");
  async function query(sql, filter) {
    const values = [filter.studentId || null, filter.problemId || null, filter.verdict || null,
      filter.from || null, filter.to || null];
    return (await pool.query(filtered + sql, values)).rows;
  }
  return {
    async overview(filter = {}) {
      const [row] = await query(` SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'student' AND ($1::uuid IS NULL OR id = $1)) AS students,
        (SELECT COUNT(*) FROM problems WHERE $2::uuid IS NULL OR id = $2) AS problems,
        ${counts} FROM filtered f`, filter);
      return withRates(numbers(row, ["students", "problems"]));
    },
    async verdicts(filter = {}) {
      const rows = await query(` SELECT verdict, COUNT(*) AS total FROM filtered
        WHERE status IN ('COMPLETED','FAILED') AND verdict IS NOT NULL
        GROUP BY verdict ORDER BY verdict`, filter);
      return rows.map(row => numbers(row, ["total"]));
    },
    async activity(filter = {}) {
      const rows = await query(` SELECT (created_at AT TIME ZONE 'UTC')::date::text AS day,
        COUNT(*) AS total FROM filtered GROUP BY 1 ORDER BY 1`, filter);
      return rows.map(row => numbers(row, ["total"]));
    },
    async students(filter = {}) {
      const rows = await query(` SELECT u.id, u.name, ${counts}
        FROM users u LEFT JOIN filtered f ON f.user_id = u.id
        WHERE u.role = 'student' AND ($1::uuid IS NULL OR u.id = $1)
        GROUP BY u.id, u.name ORDER BY u.id`, filter);
      return rows.map(withRates);
    },
    async problems(filter = {}) {
      const rows = await query(` SELECT p.id, p.title, ${counts},
        COUNT(DISTINCT f.user_id) FILTER (WHERE f.status = 'COMPLETED'
          AND f.verdict IN ('AC','WA','CE','TLE','RE')) AS attempted,
        COUNT(DISTINCT f.user_id) FILTER (WHERE f.status = 'COMPLETED' AND f.verdict = 'AC') AS solved
        FROM problems p LEFT JOIN filtered f ON f.problem_id = p.id
        WHERE $2::uuid IS NULL OR p.id = $2
        GROUP BY p.id, p.title ORDER BY p.id`, filter);
      return rows.map(row => {
        const result = withRates(numbers(row, ["attempted", "solved"]));
        return { ...result, solveRate: rate(result.solved, result.attempted) };
      });
    },
    async execution(filter = {}) {
      const [row] = await query(` SELECT
        (SELECT COUNT(*) FROM filtered WHERE status = 'COMPLETED' AND verdict IN ('AC','WA','TLE','RE')) AS reached,
        (SELECT COUNT(*) FROM filtered WHERE status = 'COMPLETED' AND verdict = 'TLE') AS timeouts,
        AVG(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS average_ms,
        MIN(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS minimum_ms,
        MAX(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS maximum_ms,
        AVG(e.memory_bytes) FILTER (WHERE e.memory_bytes >= 0) AS average_bytes
        FROM filtered f JOIN evaluation_results e ON e.submission_id = f.id
        WHERE f.status = 'COMPLETED' AND f.verdict IN ('AC','WA','TLE','RE')
          AND e.verdict IN ('AC','WA','TLE','RE')`, filter);
      const byProblem = await query(` SELECT p.id, p.title,
        AVG(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS average_ms,
        MIN(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS minimum_ms,
        MAX(e.execution_time_ms) FILTER (WHERE e.execution_time_ms >= 0) AS maximum_ms
        FROM filtered f JOIN evaluation_results e ON e.submission_id = f.id
        JOIN problems p ON p.id = f.problem_id
        WHERE f.status = 'COMPLETED' AND f.verdict IN ('AC','WA','TLE','RE')
          AND e.verdict IN ('AC','WA','TLE','RE')
        GROUP BY p.id, p.title ORDER BY p.id`, filter);
      const result = numbers(row, ["reached", "timeouts", "average_ms", "minimum_ms", "maximum_ms", "average_bytes"]);
      return { reached: result.reached, timeouts: result.timeouts,
        timeoutRate: rate(result.timeouts, result.reached),
        averageExecutionMs: result.average_ms, minExecutionMs: result.minimum_ms,
        maxExecutionMs: result.maximum_ms, averageMemoryBytes: result.average_bytes,
        byProblem: byProblem.map(row => {
          const item = numbers(row, ["average_ms", "minimum_ms", "maximum_ms"]);
          return { id: item.id, title: item.title, averageExecutionMs: item.average_ms,
            minExecutionMs: item.minimum_ms, maxExecutionMs: item.maximum_ms };
        }) };
    },
  };
}
module.exports = { createAnalyticsRepository };
