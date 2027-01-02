const { JudgeClient, JudgeCommunicationError } = require("../socket/judgeClient");
const RESOURCE_LIMIT_FIELDS = new Set(["compilation_timeout_ms", "cpu_time_seconds", "wall_time_ms", "memory_mib", "file_size_bytes", "max_file_descriptors"]);
const VERDICTS = new Set(["AC", "WA", "CE", "TLE", "RE", "IE"]);
const MAX_TEST_CASES = 100;
const LIMIT_BOUNDS = Object.freeze({ wall_time_ms: [10, 5000], memory_mib: [1, 128] });

function createEvaluationService(client) {
  if (!client) throw new TypeError("A judge client is required.");
  function validateSubmission(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Evaluation request must be an object.");
    const { submissionId, sourceCode, language = "cpp", testInput, expectedOutput, testCases, limits } = input;
    if (typeof submissionId !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(submissionId)) throw new TypeError("submissionId must be a valid stable identifier.");
    if (language !== "cpp" || typeof sourceCode !== "string" || !sourceCode.trim()) throw new TypeError("A nonempty C++ sourceCode value is required.");
    let normalizedCases;
    if (testCases !== undefined) {
      if (Object.prototype.hasOwnProperty.call(input, "testInput") || Object.prototype.hasOwnProperty.call(input, "expectedOutput")) throw new TypeError("Use either testCases or the legacy testInput/expectedOutput pair, not both.");
      if (!Array.isArray(testCases) || testCases.length < 1 || testCases.length > MAX_TEST_CASES) throw new TypeError("testCases must contain between 1 and 100 cases.");
      normalizedCases = testCases.map((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).some((key) => !["testCaseId", "input", "expectedOutput"].includes(key)) ||
            typeof item.input !== "string" || typeof item.expectedOutput !== "string" ||
            (item.testCaseId !== undefined && (typeof item.testCaseId !== "string" || !item.testCaseId.trim()))) throw new TypeError(`testCases[${index}] requires string input and expectedOutput fields, with an optional testCaseId.`);
        return { ...(item.testCaseId ? { testCaseId: item.testCaseId } : {}), input: item.input, expectedOutput: item.expectedOutput };
      });
    } else {
      if (typeof testInput !== "string" || typeof expectedOutput !== "string") throw new TypeError("testInput and expectedOutput must be strings.");
      normalizedCases = null;
    }
    if (limits !== undefined) {
      if (!limits || typeof limits !== "object" || Array.isArray(limits) || ![Object.prototype, null].includes(Object.getPrototypeOf(limits))) throw new TypeError("limits must be a plain object.");
      for (const [field, value] of Object.entries(limits)) {
        if (!RESOURCE_LIMIT_FIELDS.has(field)) throw new TypeError(`Unsupported resource limit: ${field}.`);
        if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`Invalid resource limit: ${field} must be a positive safe integer.`);
        if (LIMIT_BOUNDS[field] && (value < LIMIT_BOUNDS[field][0] || value > LIMIT_BOUNDS[field][1])) {
          throw new TypeError(`Invalid resource limit: ${field} is outside the daemon-supported bounds.`);
        }
      }
    }
    return { submissionId, sourceCode, language, ...(normalizedCases ? { testCases: normalizedCases } : { testInput, expectedOutput }), limits };
  }
  async function submit(input) {
    const request = validateSubmission(input);
    const response = await client.submit(request);
    if (response.type !== "SUBMIT_ACK" || response.status !== "ACCEPTED" || response.payload?.job_state !== "QUEUED") throw new JudgeCommunicationError("Judge daemon returned an invalid submission acknowledgement.", "INVALID_DAEMON_RESPONSE");
    return { submissionId: request.submissionId, status: response.payload.job_state };
  }
  async function getStatus(submissionId) {
    validateId(submissionId);
    const response = await client.getStatus(submissionId);
    const status = response.payload?.job_state;
    if (response.type !== "STATUS_RESPONSE" || response.status !== "SUCCESS" || !["QUEUED", "COMPILING", "RUNNING", "COMPLETED", "FAILED"].includes(status)) throw new JudgeCommunicationError("Judge daemon returned an invalid status response.", "INVALID_DAEMON_RESPONSE");
    return { submissionId, status };
  }
  async function getResult(submissionId) {
    validateId(submissionId);
    const response = await client.getResult(submissionId);
    const result = response.payload;
    if (response.type !== "RESULT_RESPONSE" || response.status !== "SUCCESS" || !result || !["COMPLETED", "FAILED"].includes(result.job_state) || !VERDICTS.has(result.verdict)) throw new JudgeCommunicationError("Judge daemon returned an invalid evaluation result.", "INVALID_DAEMON_RESPONSE");
    const cases = result.test_cases ?? [];
    if (!Array.isArray(cases) || cases.length > MAX_TEST_CASES || (result.test_case_count !== undefined && result.test_case_count !== cases.length) ||
        cases.some((item, index) => !item || item.index !== index || !VERDICTS.has(item.verdict))) throw new JudgeCommunicationError("Judge daemon returned invalid per-test results.", "INVALID_DAEMON_RESPONSE");
    return {
      submissionId, status: result.job_state, verdict: result.verdict, verdictDescription: result.verdict_description,
      compilation: { status: result.compilation_status, diagnostics: result.compiler_diagnostics, diagnosticsTruncated: result.compiler_diagnostics_truncated },
      execution: {
        stdout: result.actual_output, stderr: result.runtime_diagnostics, durationMs: result.execution_duration_ms,
        exitCode: result.exit_code, terminationSignal: result.termination_signal, cpuTimeMs: result.cpu_time_ms,
        peakMemoryBytes: result.peak_memory_bytes, wallTimeExceeded: result.wall_time_exceeded, cpuTimeExceeded: result.cpu_time_exceeded,
        stdoutTruncated: result.stdout_truncated, stderrTruncated: result.stderr_truncated, outputEncodingLoss: result.output_encoding_loss,
      },
      testCases: cases.map((item) => ({
        index: item.index, verdict: item.verdict, durationMs: item.execution_duration_ms, cpuTimeMs: item.cpu_time_ms,
        peakMemoryBytes: item.peak_memory_bytes, exitCode: item.exit_code, terminationSignal: item.termination_signal,
        wallTimeExceeded: item.wall_time_exceeded, cpuTimeExceeded: item.cpu_time_exceeded,
        // Optional on older protocol-v1 daemons. Never mistake missing output for empty stdout.
        stdout: typeof item.actual_output === "string" ? item.actual_output : null,
        stderr: typeof item.runtime_diagnostics === "string" ? item.runtime_diagnostics : null,
        stdoutTruncated: typeof item.stdout_truncated === "boolean" ? item.stdout_truncated : null,
        stderrTruncated: typeof item.stderr_truncated === "boolean" ? item.stderr_truncated : null,
      })),
      workerId: result.worker_id, totalTimeMs: result.total_time_ms,
    };
  }
  return Object.freeze({ submit, getStatus, getResult, health: () => client.health(), close: () => client.close() });
}
function validateId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) throw new TypeError("submissionId must be a valid stable identifier.");
}
module.exports = { createEvaluationService, validateId, RESOURCE_LIMIT_FIELDS, LIMIT_BOUNDS, MAX_TEST_CASES };
