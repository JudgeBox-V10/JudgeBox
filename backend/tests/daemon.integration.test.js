const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { JudgeClient } = require("../src/socket/judgeClient");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");
const judge = require("../src/services/judge.service");
const { createBackendEvaluationAdapter } = require("../src/services/judge.service");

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

test("TECH-29 multi-test integration: returns ordered per-case verdicts from the C++ engine", {
  skip: !socketPath ? "Set JUDGE_DAEMON_SOCKET_PATH to a running multi-test judge daemon socket" : process.env.JUDGE_DAEMON_MULTITEST !== "1" ? "Enable after the C++ multi-test protocol is merged into the base branch" : false,
  timeout: 60000,
}, async () => {
  const service = createEvaluationService(new JudgeClient({
    socketPath, timeoutMs: 10000, connectTimeoutMs: 1000, connectRetries: 2,
  }));
  const submissionId = `tech29-multi-${randomUUID()}`;
  try {
    const adapter = createBackendEvaluationAdapter(service);
    const trustedTestCases = [
      { testCaseId: "trusted-case-1" },
      { testCaseId: "trusted-case-2" },
      { testCaseId: "trusted-case-3" },
    ];
    const accepted = await adapter.submitEvaluation({
      submissionId,
      language: "cpp",
      sourceCode: "#include <iostream>\nint main(){int n; if(!(std::cin>>n)) return 2; std::cout << n*2;}\n",
      testCases: [
        { testCaseId: "trusted-case-1", input: "2", expectedOutput: "4" },
        { testCaseId: "trusted-case-2", input: "3", expectedOutput: "7" },
        { testCaseId: "trusted-case-3", input: "4", expectedOutput: "8" },
      ],
    });
    assert.equal(accepted.status, "QUEUED");

    const deadline = Date.now() + 45000;
    let status;
    do {
      status = await service.getStatus(submissionId);
      if (["COMPLETED", "FAILED"].includes(status.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    } while (Date.now() < deadline);
    assert.ok(status && ["COMPLETED", "FAILED"].includes(status.status), "multi-test daemon evaluation did not finish in time");

    const result = await adapter.getEvaluationResult(submissionId, trustedTestCases);
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.verdict, "WA");
    assert.deepEqual(result.testResults.map((item) => item.testCaseId), ["trusted-case-1", "trusted-case-2", "trusted-case-3"]);
    assert.deepEqual(result.testResults.map((item) => item.verdict), ["AC", "WA", "AC"]);
    // Each case must retain its own actual output, including the wrong-answer
    // case. An AC verdict on the third case must not mask the second case's WA.
    assert.deepEqual(result.testResults.map((item) => item.actualOutput), ["4", "6", "8"]);
    assert.deepEqual(result.testResults.map((item) => item.stdoutPreviewTruncated), [false, false, false]);
    for (const item of result.testResults) {
      assert.ok(Number.isSafeInteger(item.executionTimeMs) && item.executionTimeMs >= 0,
        "daemon must return measured wall-clock execution time");
      assert.ok(Number.isSafeInteger(item.cpuTimeMs) && item.cpuTimeMs >= 0,
        "daemon must return measured per-case CPU time");
      assert.ok(Number.isSafeInteger(item.memoryBytes) && item.memoryBytes > 0,
        "daemon must return measured per-case peak RSS");
    }
  } finally {
    service.close();
  }
});
