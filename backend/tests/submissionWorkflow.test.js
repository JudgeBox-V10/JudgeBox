const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createSubmissionService } = require("../src/services/submission.service");
const { createSubmissionStatusService } = require("../src/services/submissionStatus.service");
const { createResultCollector } = require("../src/services/resultCollector.service");

// Service-level workflow using an in-memory store and evaluator, not PostgreSQL.
for (const verdict of ["AC", "CE", "WA", "TLE", "RE"]) {
  test(`mock workflow reaches a persisted ${verdict} result`, { timeout: 5000 }, async () => {
    const userId = randomUUID(), problemId = randomUUID();
    let submission, storedResult, finish;
    const finished = new Promise(resolve => { finish = resolve; });
    const submissions = {
      async create() {
        submission = { id: randomUUID(), problem_id: problemId, status: "QUEUED", verdict: null,
          source_code: "int main() {}", language: "cpp", evaluation_time_limit_ms: 3000, evaluation_memory_limit_bytes: 64 * 1024 * 1024 };
        return { submission, duplicate: false };
      },
      async getOwned() { return submission; },
      async findPending() { return submission && submission.status === "QUEUED" ? [submission] : []; },
      async getTrustedTestCases(id) { assert.equal(id, submission.id); return [{ id: "case-1", input: "2", expected_output: "4" }]; },
      async markDaemonAccepted() {},
      async updateStatus(_id, nextStatus) { submission.status = nextStatus; finish(); },
    };
    const results = {
      async persistFinal(id, problem, result) {
        storedResult = { id, problem, result };
        submission.status = "COMPLETED";
        submission.verdict = result.verdict;
        finish();
      },
      async listPublicForOwnedSubmission() {
        return [{ test: 1, verdict, executionTimeMs: verdict === "CE" ? null : 12, memoryBytes: null }];
      },
    };
    const evaluator = {
      async submitEvaluation(payload) { assert.deepEqual(payload.limits, { wall_time_ms: 3000, memory_mib: 64 }); },
      async getEvaluationResult() { return { status: "COMPLETED", verdict, testResults: [{ testCaseId: "case-1", verdict }] }; },
    };
    const service = createSubmissionService({ submissionRepository: submissions, evaluationService: evaluator });
    const status = createSubmissionStatusService({ submissionRepository: submissions, resultRepository: results });
    const collector = createResultCollector({ submissionRepository: submissions, resultRepository: results,
      evaluationService: evaluator, intervalMs: 60000 });
    const created = await service.submit({ userId, body: { problemId, language: "cpp", sourceCode: "int main() {}" } });
    assert.equal((await status.getResult(created.submission.id, userId)).pending, true);
    collector.start();
    try {
      await finished;
      const result = await status.getResult(created.submission.id, userId);
      assert.ok(storedResult, "evaluation result must be persisted");
      assert.equal(storedResult.id, created.submission.id);
      assert.equal(storedResult.problem, problemId);
      assert.equal(result.pending, false);
      assert.equal(result.submission.verdict, verdict);
      assert.equal(result.summary.maxExecutionTimeMs, verdict === "CE" ? null : 12);
    } finally { await collector.stop(); }
  });
}
