const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");

test("submits validated requests with stable IDs and maps the acknowledgement", async () => {
  let sent;
  const service = createEvaluationService({ submit: async (request) => { sent = request; return { type: "SUBMIT_ACK", status: "ACCEPTED", payload: { job_state: "QUEUED" } }; } });
  const accepted = await service.submit({ submissionId: "sub-1", sourceCode: "int main(){}", testInput: "", expectedOutput: "" });
  assert.equal(sent.submissionId, "sub-1");
  assert.deepEqual(accepted, { submissionId: "sub-1", status: "QUEUED" });
});

test("rejects invalid submission input before contacting daemon", async () => {
  const service = createEvaluationService({ submit: () => assert.fail("must not send") });
  await assert.rejects(service.submit({ submissionId: "../bad", sourceCode: "x", expectedOutput: "", testInput: "" }), /valid stable identifier/);
});

test("accepts only documented resource-limit fields and positive safe integers", async () => {
  const service = createEvaluationService({ submit: async () => ({ type: "SUBMIT_ACK", status: "ACCEPTED", payload: { job_state: "QUEUED" } }) });
  const common = { submissionId: "sub-limits", sourceCode: "int main(){}", testInput: "", expectedOutput: "" };
  await service.submit({ ...common, limits: {
    compilation_timeout_ms: 12000, cpu_time_seconds: 1, wall_time_ms: 2500,
    memory_mib: 64, file_size_bytes: 1000000, max_file_descriptors: 32,
  } });
  for (const limits of [
    { undocumented_limit: 4 },
    { wall_time_ms: 0 },
    { memory_mib: 1.5 },
    { cpu_time_seconds: Number.MAX_SAFE_INTEGER + 1 },
    null,
    [],
  ]) {
    await assert.rejects(service.submit({ ...common, limits }), /limits|resource limit/);
  }
});

test("maps daemon verdicts and preserves absent measurements", async () => {
  const service = createEvaluationService({ getResult: async () => ({ type: "RESULT_RESPONSE", status: "SUCCESS", payload: {
    job_state: "COMPLETED", verdict: "CE", verdict_description: "Compilation Error", compilation_status: "COMPILE_ERROR",
    compiler_diagnostics: "bad code", compiler_diagnostics_truncated: false, actual_output: "", runtime_diagnostics: "",
    execution_duration_ms: null, exit_code: null, termination_signal: null, cpu_time_ms: null, peak_memory_bytes: null,
    wall_time_exceeded: false, cpu_time_exceeded: false, stdout_truncated: false, stderr_truncated: false,
    output_encoding_loss: false, worker_id: null, total_time_ms: null,
  } }) });
  const result = await service.getResult("sub-2");
  assert.equal(result.verdict, "CE");
  assert.equal(result.compilation.diagnostics, "bad code");
  assert.equal(result.execution.durationMs, null);
});

test("rejects malformed daemon result structures", async () => {
  const service = createEvaluationService({ getResult: async () => ({ type: "RESULT_RESPONSE", status: "SUCCESS", payload: { job_state: "COMPLETED", verdict: "PENDING" } }) });
  await assert.rejects(service.getResult("sub-3"), (error) => error.code === "INVALID_DAEMON_RESPONSE");
});

test("forwards multiple test cases using daemon protocol field names", async () => {
  let sent;
  const service = createEvaluationService({ submit: async (request) => {
    sent = request;
    return { type: "SUBMIT_ACK", status: "ACCEPTED", payload: { job_state: "QUEUED" } };
  } });
  await service.submit({ submissionId: "sub-multi", sourceCode: "int main(){}",
    testCases: [{ input: "2", expectedOutput: "4" }, { input: "3", expectedOutput: "6" }] });
  assert.deepEqual(sent.testCases, [{ input: "2", expectedOutput: "4" }, { input: "3", expectedOutput: "6" }]);
});

test("rejects invalid multi-test requests before contacting daemon", async () => {
  const service = createEvaluationService({ submit: () => assert.fail("must not send") });
  const base = { submissionId: "sub-invalid-multi", sourceCode: "int main(){}" };
  await assert.rejects(service.submit({ ...base, testCases: [] }), /between 1 and 100/);
  await assert.rejects(service.submit({ ...base, testCases: Array.from({ length: 101 }, () => ({ input: "", expectedOutput: "" })) }), /between 1 and 100/);
  await assert.rejects(service.submit({ ...base, testCases: [{ input: "1", expectedOutput: 2 }] }), /requires string/);
  await assert.rejects(service.submit({ ...base, testInput: "", expectedOutput: "", testCases: [{ input: "", expectedOutput: "" }] }), /either testCases/);
});

test("maps ordered per-test verdicts and measurements", async () => {
  const service = createEvaluationService({ getResult: async () => ({ type: "RESULT_RESPONSE", status: "SUCCESS", payload: {
    job_state: "COMPLETED", verdict: "WA", test_case_count: 2,
    test_cases: [
      { index: 0, verdict: "AC", execution_duration_ms: 2, cpu_time_ms: 1, peak_memory_bytes: 4096, exit_code: 0, termination_signal: null, wall_time_exceeded: false, cpu_time_exceeded: false },
      { index: 1, verdict: "WA", execution_duration_ms: 3, cpu_time_ms: 1, peak_memory_bytes: 4096, exit_code: 0, termination_signal: null, wall_time_exceeded: false, cpu_time_exceeded: false },
    ],
  } }) });
  const result = await service.getResult("sub-multi-result");
  assert.equal(result.verdict, "WA");
  assert.deepEqual(result.testCases.map((item) => item.verdict), ["AC", "WA"]);
  assert.equal(result.testCases[1].durationMs, 3);
});

test("rejects inconsistent per-test result counts and indexes", async () => {
  const service = createEvaluationService({ getResult: async () => ({ type: "RESULT_RESPONSE", status: "SUCCESS", payload: {
    job_state: "COMPLETED", verdict: "AC", test_case_count: 2, test_cases: [{ index: 1, verdict: "AC" }],
  } }) });
  await assert.rejects(service.getResult("sub-bad-case-results"), (error) => error.code === "INVALID_DAEMON_RESPONSE");
});
