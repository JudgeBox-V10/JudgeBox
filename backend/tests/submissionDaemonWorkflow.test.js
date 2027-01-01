const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const express = require("express");
const cookieParser = require("cookie-parser");
const request = require("supertest");
const { createPool } = require("../src/config/database");
const { applyMigrations } = require("../scripts/migrate");
const { createAuthRouter } = require("../src/auth");
const { createSubmissionRouter } = require("../src/routes/submission.routes");
const { createSubmissionRepository } = require("../src/repositories/submission.repository");
const { createResultRepository } = require("../src/repositories/result.repository");
const { createResultCollector } = require("../src/services/resultCollector.service");
const { JudgeClient } = require("../src/socket/judgeClient");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");

test("authenticated PostgreSQL submission workflow against the real daemon", {
  skip: (!process.env.TEST_DATABASE_URL || !process.env.JUDGE_DAEMON_SOCKET_PATH) &&
    "Set TEST_DATABASE_URL and JUDGE_DAEMON_SOCKET_PATH for the real workflow",
  timeout: 150000,
}, async () => {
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
    const { rows: [problem] } = await pool.query(
      "INSERT INTO problems(slug,title,description,status,time_limit_ms,memory_limit_bytes) VALUES ('addition','Addition','Add two integers','PUBLISHED',3000,67108864) RETURNING id");
    await pool.query("INSERT INTO test_cases(problem_id,input,expected_output,position,is_hidden) VALUES ($1,$2,$3,1,FALSE),($1,$4,$5,2,TRUE)",
      [problem.id, "2 3\n", "5\n", "7 8\n", "15\n"]);
    const submissions = createSubmissionRepository(pool);
    const results = createResultRepository(pool);
    collector = createResultCollector({ submissionRepository: submissions, resultRepository: results,
      evaluationService: evaluation, intervalMs: 200, concurrency: 1 });
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    const JWT_SECRET = randomUUID() + randomUUID();
    app.use("/api/auth", createAuthRouter(pool, JWT_SECRET));
    app.use("/api/submissions", createSubmissionRouter({ pool, evaluationService: evaluation, JWT_SECRET }));
    const student = request.agent(app);
    const other = request.agent(app);
    const password = randomUUID();
    await student.post("/api/auth/register").send({ name: "Workflow", email: "workflow@example.test", password }).expect(201);
    await student.post("/api/auth/logout").expect(200);
    await student.post("/api/auth/login").send({ email: "workflow@example.test", password }).expect(200);
    await student.get("/api/auth/me").expect(200);
    await other.post("/api/auth/register").send({ name: "Other", email: "other@example.test", password }).expect(201);
    await request(app).post("/api/submissions").send({ problemId: problem.id, language: "cpp", sourceCode: "int main(){}" }).expect(401);
    await student.post("/api/submissions").send({ problemId: problem.id, language: "python", sourceCode: "invalid" }).expect(400);
    for (const [sourceCode, verdict, passed] of [
      ["#include <iostream>\nint main(){int a,b; std::cin>>a>>b; std::cout<<a+b<<std::endl;}", "AC", 2],
      ["#include <iostream>\nint main(){std::cout<<5<<std::endl;}", "WA", 1],
    ]) {
      const response = await student.post("/api/submissions").send({ problemId: problem.id, language: "cpp", sourceCode }).expect(202);
      const id = response.body.submission.id;
      await other.get(`/api/submissions/${id}/result`).expect(404);
      await other.get(`/api/submissions/${id}`).expect(404);
      collector.start();
      const deadline = Date.now() + 60000;
      let state;
      do {
        state = (await student.get(`/api/submissions/${id}/status`).expect(200)).body.submission;
        if (["COMPLETED", "FAILED"].includes(state.status)) break;
        await sleep(200);
      } while (Date.now() < deadline);
      assert.equal(state.status, "COMPLETED", "Judge did not complete the submission in time");
      assert.equal(state.verdict, verdict);
      const { result } = (await student.get(`/api/submissions/${id}/result`).expect(200)).body;
      const { submission: detail } = (await student.get(`/api/submissions/${id}`).expect(200)).body;
      assert.equal(result.pending, false);
      assert.equal(result.summary.totalTests, 2);
      assert.equal(result.summary.passedTests, passed);
      assert.deepEqual(detail.summary, result.summary);
      assert.equal(result.testResults.length, 1);
      assert.deepEqual(detail.testResults, result.testResults);
      assert.ok(!/expectedOutput|actualOutput|runtimeDiagnostics|compilerDiagnostics/.test(JSON.stringify(result)));
      assert.equal(result.testResults[0].feedback.input, "2 3\n");
      assert.equal(result.testResults[0].feedback.expected, "5\n");
      assert.equal(result.testResults[0].feedback.actual, "5\n");
      assert.ok(result.testResults[0].memoryBytes > 0);
      assert.ok(Number.isInteger(result.testResults[0].cpuTimeMs));
      assert.equal(JSON.stringify(result).includes("7 8"), false);
      const { rows } = await pool.query("SELECT verdict FROM evaluation_results WHERE submission_id = $1 ORDER BY verdict", [id]);
      assert.deepEqual(rows.map(row => row.verdict), ["AC", verdict]);
    }
  } finally {
    if (collector) await collector.stop();
    judge.close();
    if (pool) await pool.end();
    try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await admin.end(); }
  }
});
