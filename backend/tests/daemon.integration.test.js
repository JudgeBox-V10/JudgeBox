const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { JudgeClient } = require("../src/socket/judgeClient");
const { createEvaluationService } = require("../src/services/evaluation.service");
const judge = require("../src/services/judge.service");

const socketPath = process.env.JUDGE_DAEMON_SOCKET_PATH;

test("TECH-25/26/27 integration: submits and retrieves a real C++ daemon result", {
  skip: !socketPath ? "Set JUDGE_DAEMON_SOCKET_PATH to a running TECH-25/26/27 daemon socket" : false,
  timeout: 60000,
}, async () => {
  const service = createEvaluationService(new JudgeClient({
    socketPath,
    timeoutMs: 5000,
    connectTimeoutMs: 1000,
    connectRetries: 2,
  }));
  const submissionId = `tech29-${randomUUID()}`;
  try {
    const runtimeHealth = await judge.health();
    assert.equal(runtimeHealth.ready, true, "JUDGE_SOCKET_PATH must configure the production judge service");

    const health = await service.health();
    assert.equal(health.type, "HEALTH_RESPONSE");
    assert.equal(health.status, "SUCCESS");
    assert.equal(health.payload.ready, true);

    const accepted = await service.submit({
      submissionId,
      language: "cpp",
      sourceCode: '#include <iostream>\nint main() { std::cout << "TECH29_OK"; }\n',
      testInput: "",
      expectedOutput: "TECH29_OK",
    });
    assert.equal(accepted.status, "QUEUED");

    const deadline = Date.now() + 45000;
    let status;
    do {
      status = await service.getStatus(submissionId);
      if (["COMPLETED", "FAILED"].includes(status.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    } while (Date.now() < deadline);
    assert.ok(status && ["COMPLETED", "FAILED"].includes(status.status), "daemon did not finish the controlled evaluation in time");

    const result = await service.getResult(submissionId);
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.verdict, "AC");
    assert.equal(result.execution.stdout, "TECH29_OK");
  } finally {
    service.close();
    judge.close();
  }
});
