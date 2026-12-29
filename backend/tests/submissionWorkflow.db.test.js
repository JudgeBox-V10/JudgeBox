const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createPool } = require("../src/config/database");
const { applyMigrations } = require("../scripts/migrate");
const { createSubmissionRepository } = require("../src/repositories/submission.repository");
const { createResultRepository } = require("../src/repositories/result.repository");
const { createSubmissionService } = require("../src/services/submission.service");
const { createSubmissionStatusService } = require("../src/services/submissionStatus.service");

test("submission and evaluation results persist in PostgreSQL", {
  skip: !process.env.TEST_DATABASE_URL && "Set TEST_DATABASE_URL to a dedicated test database",
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = "tech36_" + randomUUID().replaceAll("-", "");
  let pool, created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    await applyMigrations(pool);
    const { rows: [student] } = await pool.query(
      "INSERT INTO users(name,email,password_hash,role) VALUES ('Workflow','workflow@example.test','fixture','student') RETURNING id");
    const { rows: [problem] } = await pool.query(
      "INSERT INTO problems(slug,title,description,status) VALUES ('addition','Addition','Add two integers','PUBLISHED') RETURNING id");
    const { rows: [testCase] } = await pool.query(
      "INSERT INTO test_cases(problem_id,input,expected_output,position) VALUES ($1,'2 3','5',1) RETURNING id", [problem.id]);
    const submissions = createSubmissionRepository(pool);
    const results = createResultRepository(pool);
    const service = createSubmissionService({ submissionRepository: submissions, evaluationService: {} });
    const status = createSubmissionStatusService({ submissionRepository: submissions, resultRepository: results });
    const outcome = await service.submit({ userId: student.id, body: {
      problemId: problem.id, language: "cpp", sourceCode: "int main() { return 0; }",
    } });
    const id = outcome.submission.id;
    assert.equal((await status.getResult(id, student.id)).pending, true);
    await results.persistFinal(id, problem.id, { verdict: "AC", testResults: [
      { testCaseId: testCase.id, verdict: "AC", executionTimeMs: 12, memoryBytes: 1024 },
    ] });
    assert.equal((await status.getStatus(id, student.id)).status, "COMPLETED");
    const result = await status.getResult(id, student.id);
    assert.equal(result.pending, false);
    assert.equal(result.submission.verdict, "AC");
    assert.equal(result.summary.maxExecutionTimeMs, 12);
    const { rows } = await pool.query("SELECT verdict FROM evaluation_results WHERE submission_id = $1", [id]);
    assert.deepEqual(rows, [{ verdict: "AC" }]);
  } finally {
    if (pool) await pool.end();
    try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await admin.end(); }
  }
});
