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
