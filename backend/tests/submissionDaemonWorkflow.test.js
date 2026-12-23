const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { createPool } = require("../src/config/database");
const { applyMigrations } = require("../scripts/migrate");
const { createSubmissionRepository } = require("../src/repositories/submission.repository");
const { createResultRepository } = require("../src/repositories/result.repository");
const { createSubmissionService } = require("../src/services/submission.service");
const { createSubmissionStatusService } = require("../src/services/submissionStatus.service");
const { createResultCollector } = require("../src/services/resultCollector.service");
const { JudgeClient } = require("../src/socket/judgeClient");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");

test("real judge completes a PostgreSQL-backed submission", {
  skip: (!process.env.TEST_DATABASE_URL || !process.env.JUDGE_DAEMON_SOCKET_PATH) &&
    "Set TEST_DATABASE_URL and JUDGE_DAEMON_SOCKET_PATH for the real workflow",
  timeout: 90000,
}, async () => {
  // The production adapter reads the normal backend configuration on import.
  process.env.NODE_ENV ??= "test";
  process.env.PORT ??= "3000";
  process.env.CORS_ORIGIN ??= "http://localhost:3000";
  process.env.BODY_LIMIT ??= "100kb";
  const { createBackendEvaluationAdapter } = require("../src/services/judge.service");
  const judge = createEvaluationService(new JudgeClient({ socketPath: process.env.JUDGE_DAEMON_SOCKET_PATH }));
  const evaluation = createBackendEvaluationAdapter(judge);
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = "tech36_" + randomUUID().replaceAll("-", "");
  let pool, collector, created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    await applyMigrations(pool);
    const { rows: [student] } = await pool.query(
      "INSERT INTO users(name,email,password_hash,role) VALUES ('Workflow','workflow@example.test','fixture','student') RETURNING id");
    const { rows: [problem] } = await pool.query(
      "INSERT INTO problems(slug,title,description) VALUES ('addition','Addition','Add two integers') RETURNING id");
    await pool.query("INSERT INTO test_cases(problem_id,input,expected_output,position) VALUES ($1,$2,$3,1)",
      [problem.id, "2 3\n", "5\n"]);
    const submissions = createSubmissionRepository(pool);
    const results = createResultRepository(pool);
    const service = createSubmissionService({ submissionRepository: submissions, evaluationService: evaluation });
    const status = createSubmissionStatusService({ submissionRepository: submissions, resultRepository: results });
    collector = createResultCollector({ submissionRepository: submissions, resultRepository: results,
      evaluationService: evaluation, intervalMs: 1000, concurrency: 1 });
    const submission = await service.submit({ userId: student.id, body: { problemId: problem.id, language: "cpp",
      sourceCode: "#include <iostream>\nint main() { int a, b; std::cin >> a >> b; std::cout << a + b << '\\n'; }\n" } });
    const id = submission.submission.id;
    assert.equal((await status.getResult(id, student.id)).pending, true);
    collector.start();
    const deadline = Date.now() + 60000;
    let state;
    do {
      state = await status.getStatus(id, student.id);
      if (["COMPLETED", "FAILED"].includes(state.status)) break;
      await sleep(200);
    } while (Date.now() < deadline);
    assert.equal(state.status, "COMPLETED", "Judge did not complete the submission in time");
    assert.equal(state.verdict, "AC");
    const result = await status.getResult(id, student.id);
    assert.equal(result.pending, false);
    assert.equal(result.summary.passedTests, 1);
    const { rows } = await pool.query("SELECT verdict FROM evaluation_results WHERE submission_id = $1", [id]);
    assert.deepEqual(rows, [{ verdict: "AC" }]);
  } finally {
    if (collector) await collector.stop();
    judge.close();
    if (pool) await pool.end();
    try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await admin.end(); }
  }
});
