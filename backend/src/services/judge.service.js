const env = require("../config/env");
const { JudgeClient } = require("../socket/judgeClient");
const { createEvaluationService } = require("./evaluation.service");

const client = env.judgeSocketPath
  ? new JudgeClient({ socketPath: env.judgeSocketPath, timeoutMs: env.judgeTimeoutMs, connectTimeoutMs: env.judgeConnectTimeoutMs, connectRetries: env.judgeConnectRetries })
  : null;

const evaluationService = client ? createEvaluationService(client) : null;

module.exports = {
  evaluationService,
  async health() {
    if (!evaluationService) return { ready: false, error: "JUDGE_SOCKET_PATH is not configured." };
    try {
      const response = await evaluationService.health();
      if (response.type !== "HEALTH_RESPONSE" || response.status !== "SUCCESS" || typeof response.payload?.ready !== "boolean") {
        return { ready: false, error: "Invalid health response from judge daemon." };
      }
      return { ready: response.payload.ready };
    } catch (error) {
      return { ready: false, error: error.message, code: error.code || "DAEMON_UNAVAILABLE" };
    }
  },
  close() { evaluationService?.close(); },
};
