const { getPool } = require("../config/database");

async function createTestCase(problemId, data) {
  const { rows } = await getPool().query(
    `INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, problem_id, input, expected_output, position, is_hidden, created_at`,
    [problemId, data.input, data.expected_output, data.position, data.is_hidden ?? false]
  );
  return rows[0];
}

async function listTestCases(problemId, includeHidden = false) {
  const { rows } = await getPool().query(
    `SELECT id, problem_id, input, expected_output, position, is_hidden, created_at
     FROM test_cases
     WHERE problem_id = $1 AND ($2::boolean OR NOT is_hidden)
     ORDER BY position, id`,
    [problemId, includeHidden]
  );
  return rows;
}

async function getTestCase(id) {
  const { rows } = await getPool().query(
    "SELECT id, problem_id, input, expected_output, position, is_hidden, created_at FROM test_cases WHERE id = $1",
    [id]
  );
  return rows[0] ?? null;
}

async function updateTestCase(id, data) {
  const allowed = ["input", "expected_output", "position", "is_hidden"];
  const fields = allowed.filter(key => Object.hasOwn(data, key));
  if (!fields.length) {
    const error = new Error("Provide at least one field to update.");
    error.code = "INVALID_TEST_CASE";
    throw error;
  }
  const assignments = fields.map((field, index) => `${field} = $${index + 2}`);
  const { rows } = await getPool().query(
    `UPDATE test_cases SET ${assignments.join(", ")} WHERE id = $1
     RETURNING id, problem_id, input, expected_output, position, is_hidden, created_at`,
    [id, ...fields.map(field => data[field])]
  );
  return rows[0] ?? null;
}

async function deleteTestCase(id) {
  const { rowCount } = await getPool().query(
    "DELETE FROM test_cases WHERE id = $1",
    [id]
  );
  return rowCount > 0;
}

module.exports = { createTestCase, listTestCases, getTestCase, updateTestCase, deleteTestCase };
