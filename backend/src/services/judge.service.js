const env = require("../config/env");
const { JudgeClient } = require("../socket/judgeClient");
const { createEvaluationService } = require("./judgeEvaluation.service");

function createBackendEvaluationAdapter(judge) {
  if (!judge) throw new TypeError("A concrete judge evaluation service is required.");
  return Object.freeze({
    wake() {},
    async submitEvaluation(payload) {
      try {
        return await judge.submit(payload);
      } catch (error) {
        // Recover safely if the daemon accepted the job but the backend crashed
        // before persisting daemon_accepted_at.
        if (error.code !== "DUPLICATE_SUBMISSION") throw error;
        const existing = await judge.getStatus(payload.submissionId);
        return { submissionId: payload.submissionId, status: existing.status, duplicate: true };
      }
    },
    async getEvaluationResult(submissionId, trustedTestCases) {
      const status = await judge.getStatus(submissionId);
      if (!["COMPLETED", "FAILED"].includes(status.status)) return { status: status.status };

      const result = await judge.getResult(submissionId);
      if (!Array.isArray(trustedTestCases) ||
          trustedTestCases.some((item) => typeof item.testCaseId !== "string" || !item.testCaseId.trim())) {
        const error = new Error("Trusted test-case identifiers are invalid.");
        error.code = "INVALID_TEST_CASE_MAPPING";
        throw error;
      }

      // Compilation failures happen before any test case executes. The daemon
      // correctly returns an empty test_cases array with a CE verdict; persist
      // that submission-level verdict against each trusted case instead of
      // leaving the submission queued forever.
      const compilationFailed = result.verdict === "CE" && result.testCases.length === 0;
      const internalFailureWithoutCaseResults = result.verdict === "IE" && result.testCases.length === 0;
      if (result.testCases.length !== trustedTestCases.length &&
          !compilationFailed && !internalFailureWithoutCaseResults) {
        const error = new Error("Trusted test-case identifiers do not match the daemon result.");
        error.code = "INVALID_TEST_CASE_MAPPING";
        throw error;
      }

      if (!compilationFailed && !internalFailureWithoutCaseResults) {
        const precedence = ["AC", "WA", "RE", "TLE", "CE", "IE"];
        const aggregate = result.testCases.reduce((worst, item) =>
          precedence.indexOf(item.verdict) > precedence.indexOf(worst) ? item.verdict : worst, "AC");
        if (!result.testCases.length || aggregate !== result.verdict ||
            result.testCases.some(item => !precedence.includes(item.verdict))) {
          const error = new Error("Inconsistent aggregate evaluation verdict.");
          error.code = "INVALID_TEST_CASE_MAPPING";
          throw error;
        }
      }
      const testResults = compilationFailed || internalFailureWithoutCaseResults
        ? trustedTestCases.map((item, index) => ({
            testCaseId: item.testCaseId,
            verdict: result.verdict,
            executionTimeMs: null,
            memoryBytes: null,
            exitCode: null,
            terminationSignal: null,
            compilerDiagnostics: result.compilation.diagnostics,
            actualOutput: "",
            // A submission-level failure has no per-test stderr. Keep its
            // diagnostic on the first row only to avoid duplicating it.
            runtimeDiagnostics: index === 0 ? result.execution.stderr : "",
          }))
        : result.testCases.map((item, index) => ({
            testCaseId: trustedTestCases[index].testCaseId,
            verdict: item.verdict,
            executionTimeMs: item.durationMs,
            memoryBytes: item.peakMemoryBytes,
            cpuTimeMs: item.cpuTimeMs,
            exitCode: item.exitCode,
            terminationSignal: item.terminationSignal,
            compilerDiagnostics: result.compilation.diagnostics,
            // New daemons return bounded previews for every test. Keep legacy
            // first-case output for older daemons, but do not mark an unknown
            // preview as an actual empty output.
            actualOutput: typeof item.stdout === "string" ? item.stdout : index === 0 ? result.execution.stdout : "",
            runtimeDiagnostics: typeof item.stderr === "string" ? item.stderr : index === 0 ? result.execution.stderr : "",
            stdoutPreviewTruncated: typeof item.stdout === "string" && typeof item.stdoutTruncated === "boolean" ? item.stdoutTruncated : null,
            stderrPreviewTruncated: typeof item.stderr === "string" && typeof item.stderrTruncated === "boolean" ? item.stderrTruncated : null,
          }));

      return {
        status: result.status,
        verdict: result.verdict,
        internalFailure: result.verdict === "IE",
        testResults,
      };
    },
  });
}

const client = env.judgeSocketPath
  ? new JudgeClient({ socketPath: env.judgeSocketPath, timeoutMs: env.judgeTimeoutMs, connectTimeoutMs: env.judgeConnectTimeoutMs, connectRetries: env.judgeConnectRetries })
  : null;
const judge = client ? createEvaluationService(client) : null;
const evaluationService = judge ? createBackendEvaluationAdapter(judge) : null;

module.exports = {
  evaluationService,
  createBackendEvaluationAdapter,
  async health() {
    if (!judge) return { ready: false, error: "JUDGE_SOCKET_PATH is not configured." };
    try {
      const response = await judge.health();
      if (response.type !== "HEALTH_RESPONSE" || response.status !== "SUCCESS" || typeof response.payload?.ready !== "boolean") {
        return { ready: false, error: "Invalid health response from judge daemon." };
      }
      return { ready: response.payload.ready };
    } catch (error) {
      return { ready: false, error: error.message, code: error.code || "DAEMON_UNAVAILABLE" };
    }
  },
  close() { judge?.close(); },
};
