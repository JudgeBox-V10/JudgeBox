const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createEvaluationService } = require("../src/services/evaluation.service");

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
