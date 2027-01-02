const MIB = 1024 * 1024;
const MIN_WALL_TIME_MS = 10;
const MAX_WALL_TIME_MS = 5000;
const MIN_MEMORY_MIB = 1;
const MAX_MEMORY_MIB = 128;

function getExecutionLimits(problem) {
  const timeLimitMs = Number(problem.time_limit_ms);
  const memoryLimitBytes = Number(problem.memory_limit_bytes);
  const memoryMiB = memoryLimitBytes / MIB;
  if (!Number.isSafeInteger(timeLimitMs) || timeLimitMs < MIN_WALL_TIME_MS || timeLimitMs > MAX_WALL_TIME_MS ||
      !Number.isSafeInteger(memoryLimitBytes) || !Number.isInteger(memoryMiB) || memoryMiB < MIN_MEMORY_MIB || memoryMiB > MAX_MEMORY_MIB) {
    return null;
  }
  return { wall_time_ms: timeLimitMs, memory_mib: memoryMiB };
}

function createSubmissionRepository(pool) {
  return {
    async create({ userId, problemId, sourceCode, idempotencyKey }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (idempotencyKey) {
          const existing = await client.query("SELECT id, user_id, problem_id, source_code, status, verdict, created_at FROM submissions WHERE user_id = $1 AND idempotency_key = $2", [userId, idempotencyKey]);
          if (existing.rows.length) {
            const row = existing.rows[0];
            if (row.problem_id !== problemId || row.source_code !== sourceCode) { await client.query("ROLLBACK"); return { conflict: true }; }
            await client.query("COMMIT"); return { submission: row, duplicate: true };
          }
        }
        const problem = await client.query(
          `SELECT id, status, time_limit_ms, memory_limit_bytes FROM problems p
           WHERE id = $1 AND
             EXISTS (SELECT 1 FROM users owner WHERE owner.id=p.creator_id AND owner.demo_role='instructor')
             = EXISTS (SELECT 1 FROM users student WHERE student.id=$2 AND student.demo_role='student')
           FOR SHARE`, [problemId, userId]);
        if (!problem.rows.length) { await client.query("ROLLBACK"); return { notFound: true }; }
        if (problem.rows[0].status !== "PUBLISHED") { await client.query("ROLLBACK"); return { notPublished: true }; }
        const limits = getExecutionLimits(problem.rows[0]);
        if (!limits) { await client.query("ROLLBACK"); return { unsupportedLimits: true }; }
        const inserted = await client.query(`INSERT INTO submissions
          (user_id, problem_id, source_code, language, status, idempotency_key, evaluation_time_limit_ms, evaluation_memory_limit_bytes)
          VALUES ($1, $2, $3, 'cpp', 'QUEUED', $4, $5, $6)
          RETURNING id, user_id, problem_id, status, verdict, created_at`, [userId, problemId, sourceCode, idempotencyKey || null, problem.rows[0].time_limit_ms, problem.rows[0].memory_limit_bytes]);
        // Freeze the exact ordered cases and their visibility in the same transaction.
        const snapshot = await client.query(`INSERT INTO submission_test_cases
          (submission_id, problem_id, test_case_id, position, input, expected_output, is_hidden)
          SELECT $1, problem_id, id, position, input, expected_output, is_hidden FROM test_cases
          WHERE problem_id = $2 ORDER BY position LIMIT 101 RETURNING test_case_id`,
          [inserted.rows[0].id, problemId]);
        if (!snapshot.rows.length || snapshot.rows.length > 100) {
          await client.query("ROLLBACK"); return { unavailable: true };
        }
        await client.query("COMMIT"); return { submission: inserted.rows[0], duplicate: false, limits };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        if (error.code === "23505" && idempotencyKey) {
          const { rows } = await pool.query("SELECT id, user_id, problem_id, source_code, status, verdict, created_at FROM submissions WHERE user_id = $1 AND idempotency_key = $2", [userId, idempotencyKey]);
          if (rows[0] && rows[0].problem_id === problemId && rows[0].source_code === sourceCode) return { submission: rows[0], duplicate: true };
          if (rows[0]) return { conflict: true };
        }
        throw error;
      } finally { client.release(); }
    },
    async getOwned(submissionId, userId, { includeFeedback = false } = {}) {
      // Compilation precedes every test and has no test input. Fetch one copy
      // even for all-hidden problems, but only for the owner and only on CE.
      const feedbackFields = includeFeedback ? `, s.source_code, s.language,
        CASE WHEN s.verdict = 'CE' THEN (
          SELECT er.compiler_diagnostics FROM evaluation_results er
          WHERE er.submission_id = s.id AND er.problem_id = s.problem_id
            AND er.verdict = 'CE' AND er.compiler_diagnostics IS NOT NULL
          ORDER BY er.created_at, er.id LIMIT 1
        ) END AS compiler_feedback` : "";
      const { rows } = await pool.query(`SELECT s.id, s.user_id, s.problem_id, s.status, s.verdict, s.created_at, s.completed_at, s.passed_test_count, s.failed_test_count${feedbackFields}
        FROM submissions s WHERE s.id = $1 AND s.user_id = $2`, [submissionId, userId]);
      return rows[0] || null;
    },
    async findPending(limit) {
      // Read only the immutable limits captured when this submission was accepted.
      const { rows } = await pool.query(`SELECT id, user_id, problem_id, source_code, language, status, daemon_accepted_at,
        evaluation_time_limit_ms, evaluation_memory_limit_bytes
        FROM submissions WHERE status IN ('QUEUED', 'COMPILING', 'RUNNING')
        ORDER BY created_at ASC, id ASC LIMIT $1`, [limit]);
      return rows;
    },
    async getTrustedTestCases(submissionId) {
      const { rows } = await pool.query(`SELECT test_case_id AS id, input, expected_output, position
        FROM submission_test_cases WHERE submission_id = $1 ORDER BY position ASC`, [submissionId]);
      return rows;
    },
    async markDaemonAccepted(submissionId) {
      await pool.query("UPDATE submissions SET daemon_accepted_at = COALESCE(daemon_accepted_at, NOW()) WHERE id = $1", [submissionId]);
    },
    async updateStatus(submissionId, status) {
      if (!["QUEUED", "COMPILING", "RUNNING", "COMPLETED", "FAILED"].includes(status)) throw new Error("Unsupported submission status.");
      const { rows } = await pool.query(`UPDATE submissions SET status = $2,
        verdict = CASE WHEN $2 = 'FAILED' THEN COALESCE(verdict, 'IE') ELSE verdict END,
        completed_at = CASE WHEN $2 IN ('COMPLETED', 'FAILED') THEN NOW() ELSE completed_at END
        WHERE id = $1 AND status NOT IN ('COMPLETED', 'FAILED') RETURNING id, status, verdict`, [submissionId, status]);
      return rows[0] || null;
    },
  };
}
module.exports = { createSubmissionRepository };
