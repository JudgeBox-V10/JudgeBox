function createSubmissionRepository(pool) {
  return {
    async create({ userId, problemId, sourceCode, idempotencyKey }) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const problem = await client.query("SELECT id FROM problems WHERE id = $1", [problemId]);
        if (!problem.rows.length) { await client.query("ROLLBACK"); return { notFound: true }; }
        if (idempotencyKey) {
          const existing = await client.query("SELECT id, user_id, problem_id, source_code, status, verdict, created_at FROM submissions WHERE user_id = $1 AND idempotency_key = $2", [userId, idempotencyKey]);
          if (existing.rows.length) {
            const row = existing.rows[0];
            if (row.problem_id !== problemId || row.source_code !== sourceCode) { await client.query("ROLLBACK"); return { conflict: true }; }
            await client.query("COMMIT"); return { submission: row, duplicate: true };
          }
        }
        const inserted = await client.query(`INSERT INTO submissions (user_id, problem_id, source_code, language, status, idempotency_key)
          VALUES ($1, $2, $3, 'cpp', 'QUEUED', $4)
          RETURNING id, user_id, problem_id, status, verdict, created_at`, [userId, problemId, sourceCode, idempotencyKey || null]);
        await client.query("COMMIT"); return { submission: inserted.rows[0], duplicate: false };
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
    async getOwned(submissionId, userId) {
      const { rows } = await pool.query("SELECT id, user_id, problem_id, status, verdict, created_at, completed_at FROM submissions WHERE id = $1 AND user_id = $2", [submissionId, userId]);
      return rows[0] || null;
    },
    async findPending(limit) {
      const { rows } = await pool.query(`SELECT id, user_id, problem_id, source_code, language, status, daemon_accepted_at
        FROM submissions WHERE status IN ('QUEUED', 'COMPILING', 'RUNNING')
        ORDER BY created_at ASC LIMIT $1`, [limit]);
      return rows;
    },
    async getTrustedTestCases(problemId) {
      const { rows } = await pool.query("SELECT id, input, expected_output, position FROM test_cases WHERE problem_id = $1 ORDER BY position ASC", [problemId]);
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
