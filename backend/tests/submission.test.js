const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { createSubmissionService } = require("../src/services/submission.service");
const { createSubmissionController } = require("../src/controllers/submission.controller");
const body = { problemId: "7b6b2e5e-88f4-4d89-9b0c-9e6e57e4e6a1", language: "cpp", sourceCode: "int main(){}" };
describe("TECH-34 submission workflow", () => {
  test("valid submission is accepted as QUEUED without waiting for evaluation", async () => {
    let stored, wake = 0;
    const service = createSubmissionService({ submissionRepository: { async create(data) {
      stored = data; return { submission: { id: "f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01", problem_id: data.problemId, status: "QUEUED", created_at: new Date() }, duplicate: false };
    } }, evaluationService: { wake() { wake++; } } });
    const result = await service.submit({ userId: "verified-student", body, idempotencyKey: "req-1" });
    assert.equal(result.submission.status, "QUEUED");
    assert.equal(stored.userId, "verified-student");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(wake, 1);
  });
  test("empty, oversized and unsupported language are rejected before persistence", async () => {
    let calls = 0;
    const service = createSubmissionService({ submissionRepository: { async create() { calls++; } }, evaluationService: {} });
    assert.ok((await service.submit({ userId: "u", body: { ...body, sourceCode: "" } })).validationError);
    assert.ok((await service.submit({ userId: "u", body: { ...body, sourceCode: "x".repeat(256 * 1024 + 1) } })).validationError);
    assert.ok((await service.submit({ userId: "u", body: { ...body, language: "python" } })).validationError);
    assert.equal(calls, 0);
  });
  test("idempotent retries return the existing row", async () => {
    const existing = { id: "submission-1", status: "QUEUED" };
    const service = createSubmissionService({ submissionRepository: { async create() { return { submission: existing, duplicate: true }; } }, evaluationService: {} });
    const result = await service.submit({ userId: "u", body, idempotencyKey: "same" });
    assert.equal(result.duplicate, true); assert.equal(result.submission, existing);
  });
  test("unpublished and unsupported-limit problems do not enqueue evaluation", async () => {
    let wake = 0;
    const service = createSubmissionService({
      submissionRepository: { async create() { return { notPublished: true }; } },
      evaluationService: { wake() { wake++; } },
    });
    const result = await service.submit({ userId: "u", body });
    assert.equal(result.notPublished, true);
    assert.equal(wake, 0);
  });
  test("new submission response uses HTTP 202", async () => {
    const controller = createSubmissionController({ submissionService: { async submit() {
      return { submission: { id: "id", problem_id: "p", status: "QUEUED", created_at: "now" }, duplicate: false };
    } } });
    const res = { status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await controller.create({ get() { return null; }, user: { id: "student" }, body }, res);
    assert.equal(res.code, 202); assert.equal(res.body.submission.status, "QUEUED");
  });
});
