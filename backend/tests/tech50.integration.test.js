const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const request = require('supertest');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { seedDevelopment } = require('../scripts/seed');
const { createSubmissionRepository } = require('../src/repositories/submission.repository');
const { createSubmissionService } = require('../src/services/submission.service');
const { createResultCollector } = require('../src/services/resultCollector.service');
const { createResultRepository } = require('../src/repositories/result.repository');
const { createSubmissionStatusService } = require('../src/services/submissionStatus.service');
const { createSubmissionHistoryRepository } = require('../src/repositories/submissionHistory.repository');
const { createSubmissionHistoryService } = require('../src/services/submissionHistory.service');
const { createSubmissionController } = require('../src/controllers/submission.controller');
const { createTestCaseRouter } = require('../src/routes/testcase.routes');

const MIB = 1024 * 1024;

test('TECH-50 published submissions, execution limits and hidden evaluation cases integrate with PostgreSQL', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a dedicated test PostgreSQL database',
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = `tech50_${randomUUID().replaceAll('-', '')}`;
  let pool;
  let schemaCreated = false;
  let collector;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    assert.equal(await applyMigrations(pool), 10);
    await seedDevelopment(pool, {
      NODE_ENV: 'development',
      SEED_STUDENT_PASSWORD: randomUUID(),
      SEED_INSTRUCTOR_PASSWORD: randomUUID(),
    });
    const { rows: users } = await pool.query('SELECT id, role FROM users');
    const student = users.find(user => user.role === 'student');

    async function problem(status, slug, limits = [725, 32 * MIB]) {
      const { rows: [row] } = await pool.query(`INSERT INTO problems
        (slug, title, description, time_limit_ms, memory_limit_bytes, status)
        VALUES ($1, $2, 'Integration problem', $3, $4, $5) RETURNING id`,
      [slug, slug, limits[0], limits[1], status]);
      await pool.query(`INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden)
        VALUES ($1, 'sample-input', 'sample-output', 1, FALSE),
               ($1, 'hidden-input-secret', 'hidden-output-secret', 2, TRUE)`, [row.id]);
      return row.id;
    }

    const draftId = await problem('DRAFT', 'tech50-draft');
    const archivedId = await problem('ARCHIVED', 'tech50-archived');
    const publishedId = await problem('PUBLISHED', 'tech50-published');
    let wakeCount = 0;
    let daemonPayload;
    const evaluationService = {
      wake() { wakeCount++; },
      async submitEvaluation(payload) { daemonPayload = payload; },
      async getEvaluationResult() { return { status: 'RUNNING' }; },
    };
    const submissionRepository = createSubmissionRepository(pool);
    const submissionService = createSubmissionService({ submissionRepository, evaluationService });
    const controller = createSubmissionController({ submissionService });
    const app = express();
    app.use(express.json());
    const authenticate = (req, res, next) => {
      const user = users.find(candidate => candidate.id === req.get('x-test-user'));
      if (!user) return res.status(401).json({ error: { code: 'AUTH_REQUIRED' } });
      req.user = user;
      return next();
    };
    app.use('/api', createTestCaseRouter({ pool, authenticate }));
    app.post('/api/submissions', (req, _res, next) => { req.user = { id: student.id }; next(); }, controller.create);
    app.use((error, _req, res, _next) => res.status(500).json({ error: { code: 'INTERNAL_ERROR' } }));
    const submit = problemId => request(app).post('/api/submissions').send({
      problemId, language: 'cpp', sourceCode: 'int main() { return 0; }',
    });

    await submit(draftId).expect(409).expect(response => assert.equal(response.body.error.code, 'PROBLEM_NOT_PUBLISHED'));
    await submit(archivedId).expect(409).expect(response => assert.equal(response.body.error.code, 'PROBLEM_NOT_PUBLISHED'));
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM submissions')).rows[0].count, 0);
    assert.equal(wakeCount, 0);

    const accepted = await submit(publishedId).expect(202);
    assert.equal(accepted.body.submission.status, 'QUEUED');
    assert.equal(wakeCount, 1);
    const stored = await pool.query('SELECT id, status FROM submissions WHERE problem_id = $1', [publishedId]);
    assert.equal(stored.rows.length, 1);
    // Editing the current problem after admission must not change the admitted job.
    await pool.query("UPDATE problems SET time_limit_ms = 3000, memory_limit_bytes = $2 WHERE id = $1", [publishedId, 64 * MIB]);

    collector = createResultCollector({
      submissionRepository,
      resultRepository: { async persistFinal() {} },
      evaluationService,
      intervalMs: 60000,
      batchSize: 5,
      concurrency: 1,
      logger: { error() {} },
    });
    collector.start();
    collector.wake();
    const deadline = Date.now() + 1500;
    while (!daemonPayload && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(daemonPayload, 'published submission reached the trusted evaluation service');
    assert.deepEqual(daemonPayload.limits, { wall_time_ms: 725, memory_mib: 32 });
    assert.ok(daemonPayload.testCases.some(item => item.input === 'hidden-input-secret'));
    assert.ok(daemonPayload.testCases.some(item => item.input === 'sample-input'));
    await collector.stop();

    const trusted = await submissionRepository.getTrustedTestCases(stored.rows[0].id);
    assert.ok(trusted.some(item => item.input === 'hidden-input-secret'));
    const studentResponse = await request(app).get(`/api/problems/${publishedId}/testcases`)
      .set('x-test-user', student.id).expect(200);
    assert.deepEqual(studentResponse.body.testCases.map(item => item.input), ['sample-input']);
    assert.equal(JSON.stringify(studentResponse.body).includes('hidden-input-secret'), false);
    assert.equal(JSON.stringify(studentResponse.body).includes('hidden-output-secret'), false);

    // Even after editing position and visibility, the historical public result
    // keeps its original position and hidden-at-admission metrics stay private.
    const [sample, hidden] = trusted;
    await pool.query("UPDATE test_cases SET position = 4, input = 'edited-public' WHERE id = $1", [sample.id]);
    await pool.query("UPDATE test_cases SET is_hidden = FALSE WHERE id = $1", [hidden.id]);
    const frozen = await submissionRepository.getTrustedTestCases(stored.rows[0].id);
    assert.deepEqual(frozen, trusted);
    const resultRepository = createResultRepository(pool);
    await resultRepository.persistFinal(stored.rows[0].id, publishedId, {
      verdict: 'WA', testResults: [
        { testCaseId: sample.id, verdict: 'AC', executionTimeMs: 12, memoryBytes: 1024 },
        { testCaseId: hidden.id, verdict: 'WA', executionTimeMs: 99, memoryBytes: 4096 },
      ],
    });
    const statusService = createSubmissionStatusService({ submissionRepository, resultRepository });
    const historyService = createSubmissionHistoryService({ repository: createSubmissionHistoryRepository(pool) });
    const result = await statusService.getResult(stored.rows[0].id, student.id);
    const detail = await historyService.detail(stored.rows[0].id, student.id);
    assert.deepEqual(result.summary, { totalTests: 2, passedTests: 1, failedTests: 1, maxExecutionTimeMs: 12, maxMemoryBytes: 1024 });
    assert.deepEqual(detail.summary, result.summary);
    assert.deepEqual(detail.testResults, result.testResults);
    assert.deepEqual(result.testResults.map(item => item.test), [1]);
    assert.equal(await historyService.detail(stored.rows[0].id, randomUUID()), null);
    await assert.rejects(pool.query("DELETE FROM test_cases WHERE id = $1", [hidden.id]), { code: '23503' });

    // Existing rows remain readable if an instructor later archives their problem.
    await pool.query("UPDATE problems SET status = 'ARCHIVED' WHERE id = $1", [publishedId]);
    assert.ok(await submissionRepository.getOwned(stored.rows[0].id, student.id));
  } finally {
    if (collector) await collector.stop();
    try { if (pool) await pool.end(); }
    finally {
      try { if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
      finally { await admin.end(); }
    }
  }
});
