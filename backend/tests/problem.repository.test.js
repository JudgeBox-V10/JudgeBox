const test = require("node:test");
const assert = require("node:assert/strict");
const { createProblemRepository } = require("../src/repositories/problem.repository");
const { createProblemController } = require("../src/controllers/problem.controller");

test("public problems query only selects a non-hidden sample test case", async () => {
  let sql;
  const repository = createProblemRepository({ query: async (query) => { sql = query; return { rows: [{ id: "p", sample_input: "1 2", sample_output: "3" }] }; } });
  const rows = await repository.listPublic();
  assert.match(sql, /is_hidden\s*=\s*FALSE/i);
  assert.match(sql, /ORDER BY tc\.position ASC\s+LIMIT 1/i);
  assert.equal(rows.length, 1);
});

test("problem API response exposes only one public sample", async () => {
  const controller = createProblemController({ listPublic: async () => [{ id: "p", title: "Sum", description: "Add", time_limit_ms: 1000, memory_limit_bytes: 2048, sample_input: "1 2", sample_output: "3", hidden_input: "secret" }] });
  let response;
  await controller.list({}, { json: (value) => { response = value; } }, (error) => { throw error; });
  assert.deepEqual(response.problems[0].sample, { input: "1 2", output: "3" });
  assert.equal("hidden_input" in response.problems[0], false);
});
