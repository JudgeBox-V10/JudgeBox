const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createSubmissionStatusService } = require("../src/services/submissionStatus.service");
const { createSubmissionStatusController } = require("../src/controllers/submissionStatus.controller");
const id = "f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01";
const row = { id, user_id: "student-1", problem_id: "problem-1", status: "RUNNING", verdict: null, created_at: new Date(), completed_at: null };
function setup(submission = row, testResults = []) {
  return createSubmissionStatusService({
    submissionRepository: { async getOwned(submissionId, userId) { return userId === "student-1" && submissionId === id ? submission : null; } },
    resultRepository: { async listPublicForOwnedSubmission() { return testResults; } },
  });
}
describe("TECH-35 submission status and result", () => {
  test("returns pending lifecycle status for the owner", async () => {
    assert.equal((await setup().getStatus(id, "student-1")).status, "RUNNING");
  });
  test("returns pending result without details while evaluation runs", async () => {
    const result = await setup().getResult(id, "student-1");
    assert.equal(result.pending, true);
    assert.equal(result.submission.status, "RUNNING");
  });
  test("returns completed result summary and safe measurements", async () => {
    const result = await setup({ ...row, status: "COMPLETED", verdict: "AC", completed_at: new Date() },
      [{ test: 1, verdict: "AC", executionTimeMs: 12, memoryBytes: 1024 }]).getResult(id, "student-1");
    assert.equal(result.pending, false);
    assert.equal(result.summary.passedTests, 1);
    assert.equal("actualOutput" in result.testResults[0], false);
  });
  test("does not expose hidden test data, outputs or diagnostics", async () => {
    const result = await setup({ ...row, status: "COMPLETED", verdict: "WA", completed_at: new Date() },
      [{ test: 1, verdict: "WA", executionTimeMs: 10, memoryBytes: 512, input: "hidden-secret", expectedOutput: "hidden-secret", actualOutput: "hidden-secret", compilerDiagnostics: "/private/path" }]).getResult(id, "student-1");
    assert.equal(JSON.stringify(result).includes("hidden-secret"), false);
    assert.equal(JSON.stringify(result).includes("/private/path"), false);
  });
  test("unknown, malformed and another student's submissions are not found", async () => {
    const service = setup();
    assert.equal(await service.getStatus("not-an-id", "student-1"), null);
    assert.equal(await service.getStatus(id, "student-2"), null);
    assert.equal(await service.getResult(id, "student-2"), null);
  });
  test("controller returns a consistent not-found response", async () => {
    const controller = createSubmissionStatusController({ submissionStatusService: { async getStatus() { return null; } } });
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await controller.status({ params: { id }, user: { id: "student-1" } }, res, error => { throw error; });
    assert.equal(res.code, 404);
    assert.equal(res.body.error.code, "SUBMISSION_NOT_FOUND");
  });
});

test("public result repository excludes hidden cases and preserves configured test order", async () => {
  const { createResultRepository } = require("../src/repositories/result.repository");
  let sql;
  const repository = {
    async query(query, values) {
      sql = query;
      assert.deepEqual(values, [id, "student-1"]);
      return { rows: [
        { position: 1, verdict: "AC", execution_time_ms: "12", memory_bytes: "2048" },
        { position: 3, verdict: "WA", execution_time_ms: "18", memory_bytes: "4096" },
      ] };
    },
  };
  const results = await createResultRepository(repository).listPublicForOwnedSubmission(id, "student-1");
  assert.ok(sql.includes("tc.is_hidden = FALSE"));
  assert.ok(sql.includes("COALESCE(stc.is_hidden, tc.is_hidden) = FALSE"));
  assert.ok(sql.includes("ORDER BY COALESCE(stc.position, tc.position) ASC"));
  assert.deepEqual(results, [
    { test: 1, verdict: "AC", executionTimeMs: 12, memoryBytes: 2048 },
    { test: 3, verdict: "WA", executionTimeMs: 18, memoryBytes: 4096 },
  ]);
});

test("public result repository rejects unsafe PostgreSQL bigint metrics", async () => {
  const { createResultRepository } = require("../src/repositories/result.repository");
  const repository = { async query() {
    return { rows: [{ position: "2", verdict: "TLE", execution_time_ms: "9007199254740992", memory_bytes: null }] };
  } };
  assert.deepEqual(await createResultRepository(repository).listPublicForOwnedSubmission(id, "student-1"), [
    { test: 2, verdict: "TLE", executionTimeMs: null, memoryBytes: null },
  ]);
});

test("terminal owner receives immutable source and compilation feedback even with no public cases", async () => {
  const source = "int main() {\nmissing_name;\n}";
  const service = setup({ ...row, status: "COMPLETED", verdict: "CE", source_code: source, language: "cpp",
    passed_test_count: 0, failed_test_count: 3,
    compiler_feedback: "/tmp/private/source.cpp:2:1: error: missing_name was not declared\n/private/header.h:1: error: secret" });
  const result = await service.getResult(id, "student-1");
  assert.equal(result.submission.sourceCode, source);
  assert.equal(result.compilationFeedback, "Line 2:1: missing_name was not declared");
  assert.deepEqual(result.testResults, []);
  assert.equal(result.summary.totalTests, 3);
  assert.ok(!JSON.stringify(result).includes("/tmp/private"));
  assert.equal(await service.getResult(id, "student-2"), null);
  assert.equal("sourceCode" in await service.getStatus(id, "student-1"), false);
});

test("owner result forwards only explicitly selected bounded public stderr", async () => {
  const { publicTestResult } = require("../src/services/evaluationFeedback");
  const selected = publicTestResult({ position: 1, verdict: "RE", public_runtime_feedback: "bad input at /tmp/private/file",
    public_runtime_truncated: true, runtime_diagnostics: "hidden secret" });
  const result = await setup({ ...row, status: "COMPLETED", verdict: "RE" }, [selected]).getResult(id, "student-1");
  assert.equal(result.testResults[0].runtimeFeedback, "bad input at [path]");
  assert.equal(result.testResults[0].runtimeFeedbackTruncated, true);
  assert.ok(!JSON.stringify(result).includes("hidden secret"));
  assert.ok(!("runtimeFeedback" in publicTestResult({position: 2, verdict: "RE", public_runtime_feedback: "legacy ambiguous stderr"})));
});
