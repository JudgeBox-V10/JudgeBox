const { getPool } = require("../config/database");

async function createTestCase(problemId, data) {
  const result = await getPool().query(
    `INSERT INTO test_cases
       (problem_id, input, expected_output, position, is_hidden)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      problemId,
      data.input,
      data.expected_output,
      data.position,
      data.is_hidden
    ]
  );

  return result.rows[0];
}

async function listTestCases(problemId, includeHidden = false) {
  const result = await getPool().query(
    `SELECT id, problem_id, input, expected_output,
            position, is_hidden, created_at
     FROM test_cases
     WHERE problem_id = $1
       AND ($2::boolean OR NOT is_hidden)
     ORDER BY position, id`,
    [problemId, includeHidden]
  );

  return result.rows;
}

async function getTestCase(id) {
  const result = await getPool().query(
    "SELECT * FROM test_cases WHERE id = $1",
    [id]
  );

  return result.rows[0] ?? null;
}

async function deleteTestCase(id) {
  const result = await getPool().query(
    "DELETE FROM test_cases WHERE id = $1 RETURNING id",
    [id]
  );

  return result.rowCount > 0;
}

async function updateTestCase(id, data) {
  const allowed = [
    "input",
    "expected_output",
    "position",
    "is_hidden"
  ];

  const fields = allowed.filter(
    key => Object.hasOwn(data, key)
  );

  if (!fields.length) {
    throw new Error("No fields to update");
  }

  const assignments = fields.map(
    (field, index) => `${field} = $${index + 2}`
  );

  const result = await getPool().query(
    `UPDATE test_cases
     SET ${assignments.join(", ")}
     WHERE id = $1
     RETURNING *`,
    [id, ...fields.map(field => data[field])]
  );

  return result.rows[0] ?? null;
}

module.exports = {
  createTestCase,
  listTestCases,
  getTestCase,
  deleteTestCase
};