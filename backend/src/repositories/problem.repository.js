function createProblemRepository(pool) {
  return {
    async listPublic() {
      const { rows } = await pool.query(`
        SELECT p.id, p.slug, p.title, p.description, p.time_limit_ms, p.memory_limit_bytes,
               sample.input AS sample_input, sample.expected_output AS sample_output
        FROM problems p
        LEFT JOIN LATERAL (
          SELECT tc.input, tc.expected_output
          FROM test_cases tc
          WHERE tc.problem_id = p.id AND tc.is_hidden = FALSE
          ORDER BY tc.position ASC
          LIMIT 1
        ) sample ON TRUE
        ORDER BY p.title ASC, p.id ASC
      `);
      return rows;
    },
  };
}
module.exports = { createProblemRepository };
