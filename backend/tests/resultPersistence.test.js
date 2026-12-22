const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createResultRepository } = require("../src/repositories/result.repository");
const { createResultCollector } = require("../src/services/resultCollector.service");
test("final result persistence uses a transaction and idempotent terminal guard", async () => {
  const calls = [];
  const client = { async query(sql) { calls.push(sql); if (sql.includes("SELECT id, status")) return { rows: [{ id: "s1", status: "RUNNING" }] }; return { rows: [] }; }, release() {} };
  const repo = createResultRepository({ connect: async () => client });
  await repo.persistFinal("s1", "p1", { verdict: "AC", testResults: [] });
  assert.ok(calls.includes("COMMIT"));
  assert.ok(calls.some(sql => sql.includes("status = $3")));
});
test("collector submits trusted DB test cases and has bounded batch settings", async () => {
  let request;
  const repository = {
    async findPending() { return [{ id: "s1", problem_id: "p1", source_code: "int main(){}", language: "cpp", status: "QUEUED" }]; },
    async getTrustedTestCases() { return [{ id: "tc1", input: "1", expected_output: "1" }]; },
    async updateStatus() {},
  };
  const collector = createResultCollector({ submissionRepository: repository, resultRepository: { async persistFinal() {} },
    evaluationService: { async submitEvaluation(payload) { request = payload; }, async getEvaluationResult(id, trustedCases) { assert.equal(id, "s1"); assert.equal(trustedCases[0].testCaseId, "tc1"); return null; } },
    intervalMs: 60000, batchSize: 5, concurrency: 1, logger: { error() {} } });
  collector.start(); await new Promise(resolve => setTimeout(resolve, 20)); await collector.stop();
  assert.equal(request.testCases[0].expectedOutput, "1");
  assert.throws(() => createResultCollector({ submissionRepository: repository, resultRepository: {}, evaluationService: {}, batchSize: 101 }), /batchSize/);
});
