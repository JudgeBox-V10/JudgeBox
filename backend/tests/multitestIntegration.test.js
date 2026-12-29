const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createResultCollector } = require("../src/services/resultCollector.service");
const { createResultRepository } = require("../src/repositories/result.repository");

test("collector uses submission-scoped snapshots and per-job limits concurrently", async () => {
  const sent = [], saved = [];
  const jobs = ["a", "b"].map(id => ({ id, problem_id: "p", source_code: "code", language: "cpp",
    status: "QUEUED", evaluation_time_limit_ms: "1500", evaluation_memory_limit_bytes: "67108864" }));
  const submissions = {
    async findPending() { return jobs; },
    async getTrustedTestCases(id) { return [{ id: id + "1", input: id, expected_output: id }]; },
    async markDaemonAccepted() {},
    async updateStatus() { assert.fail("unexpected failure"); },
  };
  const collector = createResultCollector({ submissionRepository: submissions,
    resultRepository: { async persistFinal(id, problem, result) { saved.push([id, result.testResults[0].testCaseId]); } },
    evaluationService: {
      async submitEvaluation(request) { sent.push(request); },
      async getEvaluationResult(id, cases) { return { status: "COMPLETED", verdict: "AC", testResults: [{ testCaseId: cases[0].testCaseId, verdict: "AC" }] }; },
    }, intervalMs: 60000, concurrency: 2 });
  collector.start(); await collector.stop();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].limits, { wall_time_ms: 1500, memory_mib: 64 });
  assert.deepEqual(saved.sort(), [["a", "a1"], ["b", "b1"]]);
});

test("malformed results fail closed without persisting partial results", async () => {
  const failed = [];
  const collector = createResultCollector({
    submissionRepository: {
      async findPending() { return [{ id: "a", problem_id: "p", status: "RUNNING", daemon_accepted_at: true }]; },
      async getTrustedTestCases() { return [{ id: "x", input: "", expected_output: "" }]; },
      async updateStatus(id, status) { failed.push([id, status]); },
    },
    resultRepository: { async persistFinal() { assert.fail("must not persist"); } },
    evaluationService: { async getEvaluationResult() { throw Object.assign(new Error(), { code: "INVALID_DAEMON_RESPONSE" }); } },
    logger: { error() {} }, intervalMs: 60000,
  });
  collector.start(); await collector.stop();
  assert.deepEqual(failed, [["a", "FAILED"]]);
});

test("persistence rolls back invalid results", async () => {
  const calls = [];
  const client = { async query(sql) { calls.push(sql); return { rows: sql.includes("SELECT id, status") ? [{ status: "RUNNING" }] : [] }; }, release() {} };
  await assert.rejects(createResultRepository({ async connect() { return client; } })
    .persistFinal("a", "p", { verdict: "AC", testResults: [{ testCaseId: "x", verdict: "invalid" }] }));
  assert.ok(calls.includes("ROLLBACK"));
  assert.ok(!calls.includes("COMMIT"));
});

test("legacy pending jobs without snapshots fail explicitly, never dispatch mutable data", async () => {
  const failed = [];
  const collector = createResultCollector({
    submissionRepository: {
      async findPending() { return [{ id: "legacy", problem_id: "p", status: "QUEUED" }]; },
      async getTrustedTestCases(id) { assert.equal(id, "legacy"); return []; },
      async updateStatus(id, status) { failed.push([id, status]); },
    },
    resultRepository: { async persistFinal() { assert.fail("no result"); } },
    evaluationService: { async submitEvaluation() { assert.fail("cannot dispatch without snapshot"); } },
    intervalMs: 60000,
  });
  collector.start(); await collector.stop();
  assert.deepEqual(failed, [["legacy", "FAILED"]]);
});
