// Only completed, non-infrastructure verdicts contribute to rankings.
const RANKED = `WITH stats AS (
  SELECT s.user_id,
    COUNT(DISTINCT s.problem_id) FILTER (WHERE s.verdict = 'AC') AS solved,
    COUNT(*) FILTER (WHERE s.verdict = 'AC') AS accepted,
    COUNT(*) AS attempts
  FROM submissions s
  JOIN users u ON u.id = s.user_id AND u.role = 'student' AND u.demo_role IS NULL
  WHERE s.status = 'COMPLETED' AND s.verdict IN ('AC','WA','CE','TLE','RE')
  GROUP BY s.user_id
), ranked AS (
  SELECT stats.*, u.name, accepted::numeric / attempts AS rate,
    DENSE_RANK() OVER (ORDER BY solved DESC, accepted::numeric / attempts DESC, attempts ASC) AS rank
  FROM stats JOIN users u ON u.id = stats.user_id
)`;

function publicEntry(row) {
  return {
    name: row.name, rank: row.rank == null ? null : Number(row.rank),
    solved: Number(row.solved || 0), accepted: Number(row.accepted || 0),
    attempts: Number(row.attempts || 0),
    acceptanceRate: Number(row.attempts || 0) ? Number(row.accepted) / Number(row.attempts) : 0,
  };
}

function createLeaderboardRepository(pool) {
  return {
    async list(limit, offset, currentUserId) {
      // The left join retains the total even when the requested page is empty.
      const { rows } = await pool.query(`${RANKED}
        SELECT totals.total, page.name, page.rank, page.solved, page.accepted, page.attempts, page.user_id = $3 AS is_current
        FROM (SELECT COUNT(*) AS total FROM ranked) totals
        LEFT JOIN LATERAL (
          SELECT * FROM ranked ORDER BY rank ASC, user_id ASC LIMIT $1 OFFSET $2
        ) page ON TRUE
        ORDER BY page.rank ASC, page.user_id ASC`, [limit, offset, currentUserId]);
      return { total: Number(rows[0]?.total || 0), entries: rows.filter(row => row.name != null).map(row => ({ ...publicEntry(row), isCurrent: row.is_current === true })) };
    },
    async getStudent(userId) {
      const { rows } = await pool.query(`${RANKED}
        SELECT u.name, r.rank, r.solved, r.accepted, r.attempts
        FROM users u LEFT JOIN ranked r ON r.user_id = u.id
        WHERE u.id = $1 AND u.role = 'student' AND u.demo_role IS NULL`, [userId]);
      return rows[0] ? publicEntry(rows[0]) : null;
    },
  };
}
module.exports = { createLeaderboardRepository };
