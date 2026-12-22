const { JudgeClient, JudgeCommunicationError } = require("../socket/judgeClient");

const RESOURCE_LIMIT_FIELDS = new Set([
  "compilation_timeout_ms", "cpu_time_seconds", "wall_time_ms",
  "memory_mib", "file_size_bytes", "max_file_descriptors",
]);

function createEvaluationService(client) {
  if (!client) throw new TypeError("A judge client is required.");

  function validateSubmission(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Evaluation request must be an object.");
    const { submissionId, sourceCode, language = "cpp", testInput = "", expectedOutput, limits } = input;
    if (typeof submissionId !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(submissionId)) throw new TypeError("submissionId must be a valid stable identifier.");
    if (language !== "cpp" || typeof sourceCode !== "string" || !sourceCode.trim()) throw new TypeError("A nonempty C++ sourceCode value is required.");
    if (typeof testInput !== "string" || typeof expectedOutput !== "string") throw new TypeError("testInput and expectedOutput must be strings.");
    if (limits !== undefined) {
      if (!limits || typeof limits !== "object" || Array.isArray(limits) ||
          ![Object.prototype, null].includes(Object.getPrototypeOf(limits))) throw new TypeError("limits must be a plain object.");
      for (const [field, value] of Object.entries(limits)) {
        if (!RESOURCE_LIMIT_FIELDS.has(field)) throw new TypeError(`Unsupported resource limit: ${field}.`);
        if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError(`Invalid resource limit: ${field} must be a positive safe integer.`);
      }
    }
    return { submissionId, sourceCode, language, testInput, expectedOutput, limits };
  }

  async function submit(input) {
    const request = validateSubmission(input);
    const response = await client.submit(request);
    if (response.type !== "SUBMIT_ACK" || response.status !== "ACCEPTED" || response.payload?.job_state !== "QUEUED") {
      throw new JudgeCommunicationError("Judge daemon returned an invalid submission acknowledgement.", "INVALID_DAEMON_RESPONSE");
    }
    return { submissionId: request.submissionId, status: response.payload.job_state };
  }

  async function getStatus(submissionId) {
    validateId(submissionId);
    const response = await client.getStatus(submissionId);
    const status = response.payload?.job_state;
    if (response.type !== "STATUS_RESPONSE" || response.status !== "SUCCESS" || !["QUEUED", "COMPILING", "RUNNING", "COMPLETED", "FAILED"].includes(status)) {
      throw new JudgeCommunicationError("Judge daemon returned an invalid status response.", "INVALID_DAEMON_RESPONSE");
    }
    return { submissionId, status };
  }

  async function getResult(submissionId) {
    validateId(submissionId);
    const response = await client.getResult(submissionId);
    const result = response.payload;
    const verdicts = ["AC", "WA", "CE", "TLE", "RE", "IE"];
    if (response.type !== "RESULT_RESPONSE" || response.status !== "SUCCESS" || !result ||
        !["COMPLETED", "FAILED"].includes(result.job_state) || !verdicts.includes(result.verdict)) {
      throw new JudgeCommunicationError("Judge daemon returned an invalid evaluation result.", "INVALID_DAEMON_RESPONSE");
    }
    return {
      submissionId,
      status: result.job_state,
      verdict: result.verdict,
      verdictDescription: result.verdict_description,
      compilation: {
        status: result.compilation_status,
        diagnostics: result.compiler_diagnostics,
        diagnosticsTruncated: result.compiler_diagnostics_truncated,
      },
      execution: {
        stdout: result.actual_output,
        stderr: result.runtime_diagnostics,
        durationMs: result.execution_duration_ms,
        exitCode: result.exit_code,
        terminationSignal: result.termination_signal,
        cpuTimeMs: result.cpu_time_ms,
        peakMemoryBytes: result.peak_memory_bytes,
        wallTimeExceeded: result.wall_time_exceeded,
        cpuTimeExceeded: result.cpu_time_exceeded,
        stdoutTruncated: result.stdout_truncated,
        stderrTruncated: result.stderr_truncated,
        outputEncodingLoss: result.output_encoding_loss,
      },
      workerId: result.worker_id,
      totalTimeMs: result.total_time_ms,
    };
  }

  return Object.freeze({ submit, getStatus, getResult, health: () => client.health(), close: () => client.close() });
}

function validateId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) throw new TypeError("submissionId must be a valid stable identifier.");
}

module.exports = { createEvaluationService, validateId, RESOURCE_LIMIT_FIELDS };
