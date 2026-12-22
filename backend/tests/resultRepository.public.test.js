const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createResultRepository } = require("../src/repositories/result.repository");

test("public result query excludes hidden cases and preserves configured test order", async () => {
  let sql;
  const repository = createResultRepository({
    async query(query, values) {
      sql = query;
      assert.deepEqual(values, ["submission-1", "student-1"]);
      return { rows: [
        { position: 1, verdict: "AC", execution_time_ms: "12", memory_bytes: "2048" },
        { position: 3, verdict: "WA", execution_time_ms: "18", memory_bytes: "4096" },
      ] };
    },
  });
  const results = await repository.listPublicForOwnedSubmission("submission-1", "student-1");
  assert.match(sql, /tc\.is_hidden\s*=\s*FALSE/i);
  assert.match(sql, /ORDER BY tc\.position ASC/i);
  assert.deepEqual(results, [
    { test: 1, verdict: "AC", executionTimeMs: 12, memoryBytes: 2048 },
    { test: 3, verdict: "WA", executionTimeMs: 18, memoryBytes: 4096 },
  ]);
  assert.equal(JSON.stringify(results).includes("hidden"), false);
});

test("unsafe PostgreSQL bigint values are returned as unavailable metrics", async () => {
  const repository = createResultRepository({
    async query() { return { rows: [{ position: "2", verdict: "TLE", execution_time_ms: "9007199254740992", memory_bytes: null }] }; },
  });
  assert.deepEqual(await repository.listPublicForOwnedSubmission("submission-1", "student-1"), [
    { test: 2, verdict: "TLE", executionTimeMs: null, memoryBytes: null },
  ]);
});
