const env = require("../config/env");
const { JudgeClient } = require("../socket/judgeClient");
const { createEvaluationService } = require("./judgeEvaluation.service");

const client = env.judgeSocketPath
  ? new JudgeClient({ socketPath: env.judgeSocketPath, timeoutMs: env.judgeTimeoutMs, connectTimeoutMs: env.judgeConnectTimeoutMs, connectRetries: env.judgeConnectRetries })
  : null;
const judge = client ? createEvaluationService(client) : null;

// Adapter contract consumed by the backend submission result collector.
const evaluationService = judge ? Object.freeze({
  wake() {},
  submitEvaluation(payload) {
    return judge.submit(payload);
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
}) : null;

module.exports = {
  evaluationService,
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
