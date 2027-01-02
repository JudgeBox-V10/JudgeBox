const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createBackendEvaluationAdapter } = require("../src/services/judge.service");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");

test("adapter forwards trusted multi-test submissions to the judge service", async () => {
  let sent;
  const adapter = createBackendEvaluationAdapter({
    async submit(payload) { sent = payload; return { submissionId: payload.submissionId, status: "QUEUED" }; },
  });
  const cases = [{ testCaseId: "tc-1", input: "2", expectedOutput: "4" }];
  const accepted = await adapter.submitEvaluation({ submissionId: "sub-1", sourceCode: "int main(){}", language: "cpp", testCases: cases });
  assert.equal(accepted.status, "QUEUED");
  assert.equal(sent.testCases[0].testCaseId, "tc-1");
});

test("execution limits use daemon protocol names and reject unsupported bounds before sending", async () => {
  let sent;
  const client = { async submit(payload) {
    sent = payload;
    return { type: "SUBMIT_ACK", status: "ACCEPTED", payload: { job_state: "QUEUED" } };
  } };
  const service = createEvaluationService(client);
  const base = { submissionId: "limit-test", sourceCode: "int main(){}", testInput: "", expectedOutput: "" };
  await service.submit({ ...base, limits: { wall_time_ms: 725, memory_mib: 32 } });
  assert.deepEqual(sent.limits, { wall_time_ms: 725, memory_mib: 32 });
  await assert.rejects(service.submit({ ...base, limits: { wall_time_ms: 9 } }), /daemon-supported bounds/);
  await assert.rejects(service.submit({ ...base, limits: { wall_time_ms: 5001 } }), /daemon-supported bounds/);
  await assert.rejects(service.submit({ ...base, limits: { memory_mib: 129 } }), /daemon-supported bounds/);
  await assert.rejects(service.submit({ ...base, limits: { memory_mib: 1.5 } }), /positive safe integer/);
  assert.equal(sent.limits.wall_time_ms, 725);
});

test("adapter recovers daemon duplicate submissions after backend restart", async () => {
  const duplicate = Object.assign(new Error("already exists"), { code: "DUPLICATE_SUBMISSION" });
  const adapter = createBackendEvaluationAdapter({
    async submit() { throw duplicate; },
    async getStatus(id) { return { submissionId: id, status: "RUNNING" }; },
  });
  const accepted = await adapter.submitEvaluation({ submissionId: "sub-retry" });
  assert.deepEqual(accepted, { submissionId: "sub-retry", status: "RUNNING", duplicate: true });
});

test("adapter maps daemon per-test results to trusted PostgreSQL case IDs", async () => {
  const adapter = createBackendEvaluationAdapter({
    async getStatus() { return { status: "COMPLETED" }; },
    async getResult() {
      return {
        status: "COMPLETED", verdict: "WA", compilation: { diagnostics: "" },
        execution: { stdout: "3", stderr: "" },
        testCases: [
          { verdict: "AC", durationMs: 2, peakMemoryBytes: 4096, exitCode: 0, terminationSignal: null },
          { verdict: "WA", durationMs: 3, peakMemoryBytes: 4096, exitCode: 0, terminationSignal: null },
        ],
      };
    },
  });
  const result = await adapter.getEvaluationResult("sub-2", [
    { testCaseId: "tc-1" }, { testCaseId: "tc-2" },
  ]);
  assert.equal(result.verdict, "WA");
  assert.deepEqual(result.testResults.map((item) => item.testCaseId), ["tc-1", "tc-2"]);
  assert.deepEqual(result.testResults.map((item) => item.verdict), ["AC", "WA"]);
  assert.equal(result.testResults[0].actualOutput, "3");
  assert.equal(result.testResults[0].runtimeDiagnostics, "");
  assert.equal(result.testResults[1].executionTimeMs, 3);
  assert.equal(result.testResults[1].actualOutput, "");
  assert.equal(result.testResults[1].runtimeDiagnostics, "");
});

test("adapter maps compile errors to trusted cases when daemon has no per-test results", async () => {
  const adapter = createBackendEvaluationAdapter({
    async getStatus() { return { status: "COMPLETED" }; },
    async getResult() {
      return {
        status: "COMPLETED", verdict: "CE",
        compilation: { diagnostics: "expected ';' before '}'" },
        execution: { stdout: "", stderr: "" },
        testCases: [],
      };
    },
  });
  const result = await adapter.getEvaluationResult("sub-ce", [
    { testCaseId: "tc-1" }, { testCaseId: "tc-2" },
  ]);
  assert.equal(result.verdict, "CE");
  assert.equal(result.testResults.length, 2);
  assert.deepEqual(result.testResults.map((item) => item.verdict), ["CE", "CE"]);
  assert.ok(result.testResults.every((item) => item.compilerDiagnostics.includes("expected")));
});

test("adapter maps submission-level internal failures to trusted cases", async () => {
  const adapter = createBackendEvaluationAdapter({
    async getStatus() { return { status: "FAILED" }; },
    async getResult() {
      return {
        status: "FAILED", verdict: "IE",
        compilation: { diagnostics: "" }, execution: { stdout: "", stderr: "worker failed" },
        testCases: [],
      };
    },
  });
  const result = await adapter.getEvaluationResult("sub-ie", [
    { testCaseId: "tc-1" }, { testCaseId: "tc-2" },
  ]);
  assert.equal(result.internalFailure, true);
  assert.deepEqual(result.testResults.map((item) => item.verdict), ["IE", "IE"]);
  assert.equal(result.testResults[0].runtimeDiagnostics, "worker failed");
  assert.equal(result.testResults[1].runtimeDiagnostics, "");
});

test("adapter rejects mismatched per-test results instead of misassigning trusted IDs", async () => {
  const adapter = createBackendEvaluationAdapter({
    async getStatus() { return { status: "COMPLETED" }; },
    async getResult() { return { status: "COMPLETED", verdict: "AC", compilation: {}, execution: {}, testCases: [{ index: 0, verdict: "AC" }] }; },
  });
  await assert.rejects(adapter.getEvaluationResult("sub-3", []), (error) => error.code === "INVALID_TEST_CASE_MAPPING");
});

test("adapter returns intermediate daemon states without requesting a final result", async () => {
  let requestedResult = false;
  const adapter = createBackendEvaluationAdapter({
    async getStatus() { return { status: "COMPILING" }; },
    async getResult() { requestedResult = true; },
  });
  assert.deepEqual(await adapter.getEvaluationResult("sub-4", []), { status: "COMPILING" });
  assert.equal(requestedResult, false);
});
