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
      if (!Array.isArray(trustedTestCases) || trustedTestCases.length !== result.testCases.length ||
          trustedTestCases.some((item) => typeof item.testCaseId !== "string" || !item.testCaseId.trim())) {
        const error = new Error("Trusted test-case identifiers do not match the daemon result.");
        error.code = "INVALID_TEST_CASE_MAPPING";
        throw error;
      }
      return {
        status: result.status,
        verdict: result.verdict,
        internalFailure: result.verdict === "IE",
        testResults: result.testCases.map((item, index) => ({
          testCaseId: trustedTestCases[index].testCaseId,
          verdict: item.verdict,
          executionTimeMs: item.durationMs,
          memoryBytes: item.peakMemoryBytes,
          exitCode: item.exitCode,
          terminationSignal: item.terminationSignal,
          compilerDiagnostics: result.compilation.diagnostics,
        })),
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
