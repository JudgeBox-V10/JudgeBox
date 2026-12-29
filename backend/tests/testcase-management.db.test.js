const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const request = require('supertest');
const errorMiddleware = require('../src/middleware/error.middleware');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { seedDevelopment } = require('../scripts/seed');
const { createProblemRepository } = require('../src/repositories/problem.repository');
const { createSubmissionRepository } = require('../src/repositories/submission.repository');
const { createProblemService } = require('../src/services/problem.service');
const createProblemsRouter = require('../src/routes/problems.routes');
const { createTestCaseRouter } = require('../src/routes/testcase.routes');

const MIB = 1024 * 1024;

function createTestApp(pool, users) {
  const app = express();
  const standardJson = express.json({ limit: '100kb' });
  const isTestCaseWrite = (req) => ['POST', 'PATCH'].includes(req.method)
    && /^\/api\/(?:problems\/[^/]+\/testcases|testcases\/[^/]+)$/.test(req.path);
  app.use((req, res, next) => isTestCaseWrite(req) ? next() : standardJson(req, res, next));
  const authenticate = (req, res, next) => {
    const user = users.get(req.get('x-test-user'));
    if (!user) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Authentication is required.' } });
    req.user = user;
    return next();
  };
  const problemService = createProblemService(createProblemRepository(pool));
  app.use('/api/problems', createProblemsRouter({ pool, service: problemService, authenticate }));
  app.use('/api', createTestCaseRouter({ pool, authenticate }));
  app.use(errorMiddleware);
  return app;
}

function problemBody(title) {
  return {
    title,
    description: 'Add two supplied integers.',
    difficulty: 'Easy',
    inputSpecification: 'Two integers on one line.',
    outputSpecification: 'Their sum.',
    constraints: 'Values fit in signed 32-bit integers.',
    timeLimitMs: 750,
    memoryLimitBytes: 32 * MIB,
    sampleInput: '2 3\n',
    sampleOutput: '5\n',
  };
}

test('TECH-37 PostgreSQL-backed test-case API authorization, validation, lifecycle and constraints', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a dedicated test PostgreSQL database',
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = `tech37_${randomUUID().replaceAll('-', '')}`;
  let pool;
  let schemaCreated = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    assert.equal(await applyMigrations(pool), 7);

    await seedDevelopment(pool, {
      NODE_ENV: 'development',
      SEED_STUDENT_PASSWORD: randomUUID(),
      SEED_INSTRUCTOR_PASSWORD: randomUUID(),
    });
    const { rows: seededUsers } = await pool.query('SELECT id, name, role FROM users ORDER BY role');
    const student = seededUsers.find(user => user.role === 'student');
    const owner = seededUsers.find(user => user.role === 'instructor');
    const { rows: [otherInstructor] } = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Other Instructor', $1, 'test-hash', 'instructor') RETURNING id, name, role`,
      [`other-${randomUUID()}@judgebox.local`]);
    const users = new Map([student, owner, otherInstructor].map(user => [user.id, user]));
    const app = createTestApp(pool, users);
    const asUser = user => ({ 'x-test-user': user.id });

    const created = await request(app).post('/api/problems').set(asUser(owner))
      .send(problemBody('TECH-37 Publishable Test Case Problem')).expect(201);
    const problem = created.body.problem;
    assert.equal(problem.status, 'DRAFT');
    await request(app).post(`/api/problems/${problem.id}/testcases`)
      .set('Content-Type', 'application/json').send('{"input":').expect(401);
    await request(app).post(`/api/problems/${problem.id}/testcases`).set('x-test-user', student.id)
      .set('Content-Type', 'application/json').send('{"input":').expect(403);
    await request(app).patch('/api/testcases/not-a-uuid').set('x-test-user', student.id)
      .set('Content-Type', 'application/json').send('{"input":').expect(403);
    await request(app).get('/api/problems/not-a-uuid/testcases').set(asUser(student))
      .expect(400).expect(response => assert.equal(response.body.error.code, 'INVALID_ID'));
    await request(app).get(`/api/problems/${problem.id}/testcases`).set(asUser(student))
      .expect(404).expect(response => assert.equal(response.body.error.code, 'PROBLEM_NOT_FOUND'));

    const publicCase = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: '4 6\n', expected_output: '10\n', position: 2, is_hidden: false }).expect(201);
    const notReady = await request(app).patch(`/api/problems/${problem.id}/status`).set(asUser(owner))
      .send({ status: 'PUBLISHED' }).expect(409);
    assert.equal(notReady.body.error.code, 'PUBLISH_NOT_READY');
    assert.ok(JSON.stringify(notReady.body).includes('hidden evaluation test case'));
    const hiddenCase = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: 'hidden-secret-input', expected_output: 'hidden-secret-output', position: 3, is_hidden: true }).expect(201);
    const publicId = publicCase.body.testCase.id;
    const hiddenId = hiddenCase.body.testCase.id;

    const invalidPositions = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: '', expected_output: '', position: 0 }).expect(400);
    assert.equal(invalidPositions.body.error.code, 'INVALID_INPUT');
    await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: '', expected_output: '', position: 4, unexpected: true }).expect(400);
    await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .set('Content-Type', 'application/json').send('{"input":').expect(400);
    const oversized = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: 'x'.repeat(MIB + 1), expected_output: '', position: 4 }).expect(400);
    assert.equal(oversized.body.error.code, 'INVALID_INPUT');
    const oversizedOutput = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: '', expected_output: 'y'.repeat(MIB + 1), position: 4 }).expect(400);
    assert.equal(oversizedOutput.body.error.code, 'INVALID_INPUT');
    const duplicate = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: 'duplicate', expected_output: 'duplicate', position: 2 }).expect(409);
    assert.equal(duplicate.body.error.code, 'TEST_CASE_POSITION_EXISTS');

    const exactBoundaryInput = 'i'.repeat(MIB);
    const exactBoundaryOutput = 'o'.repeat(MIB);
    const boundary = await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(owner))
      .send({ input: exactBoundaryInput, expected_output: exactBoundaryOutput, position: 4, is_hidden: true }).expect(201);
    assert.equal(Buffer.byteLength(boundary.body.testCase.input, 'utf8'), MIB);
    assert.equal(Buffer.byteLength(boundary.body.testCase.expected_output, 'utf8'), MIB);

    const ownerCases = await request(app).get(`/api/problems/${problem.id}/testcases`).set(asUser(owner)).expect(200);
    assert.deepEqual(ownerCases.body.testCases.map(item => item.position), [1, 2, 3, 4]);
    assert.equal(ownerCases.body.testCases.some(item => item.id === hiddenId && item.is_hidden), true);
    await request(app).get(`/api/problems/${problem.id}/testcases`).set(asUser(student)).expect(404);

    await request(app).patch('/api/testcases/not-a-uuid').set(asUser(owner)).send({ position: 5 })
      .expect(400).expect(response => assert.equal(response.body.error.code, 'INVALID_ID'));
    await request(app).post(`/api/problems/${problem.id}/testcases`).set(asUser(student))
      .send({ input: 'x', expected_output: 'y', position: 5 }).expect(403);
    await request(app).patch(`/api/testcases/${hiddenId}`).set(asUser(student))
      .send({ input: 'student-secret-attempt' }).expect(403);
    await request(app).delete(`/api/testcases/${hiddenId}`).set(asUser(student)).expect(403);
    const updatedHidden = await request(app).patch(`/api/testcases/${hiddenId}`).set(asUser(owner))
      .send({ input: 'hidden-secret-updated-input' }).expect(200);
    assert.equal(updatedHidden.body.testCase.is_hidden, true);
    assert.equal(updatedHidden.body.testCase.input, 'hidden-secret-updated-input');
    const ownerConflict = await request(app).patch(`/api/testcases/${publicId}`).set(asUser(owner))
      .send({ position: 3 }).expect(409);
    assert.equal(ownerConflict.body.error.code, 'TEST_CASE_POSITION_EXISTS');
    const updated = await request(app).patch(`/api/testcases/${publicId}`).set(asUser(owner))
      .send({ input: 'updated public case', position: 5 }).expect(200);
    assert.equal(updated.body.testCase.input, 'updated public case');
    assert.equal(updated.body.testCase.position, 5);

    await request(app).patch(`/api/problems/${problem.id}`).set(asUser(owner))
      .send({ sampleInput: '8 9\n', sampleOutput: '17\n' }).expect(200);
    const { rows: [hiddenAfterSampleEdit] } = await pool.query(
      'SELECT input, expected_output, is_hidden FROM test_cases WHERE id = $1', [hiddenId]);
    assert.deepEqual(hiddenAfterSampleEdit, {
      input: 'hidden-secret-updated-input', expected_output: 'hidden-secret-output', is_hidden: true,
    });
    const published = await request(app).patch(`/api/problems/${problem.id}/status`).set(asUser(owner))
      .send({ status: 'PUBLISHED' }).expect(200);
    assert.equal(published.body.problem.status, 'PUBLISHED');
    const publishedStudentCases = await request(app).get(`/api/problems/${problem.id}/testcases`).set(asUser(student)).expect(200);
    assert.deepEqual(publishedStudentCases.body.testCases.map(item => item.position), [1, 5]);
    assert.equal(JSON.stringify(publishedStudentCases.body).includes('hidden-secret'), false);
    assert.equal(JSON.stringify(publishedStudentCases.body).includes(exactBoundaryInput), false);
    const trustedCases = await createSubmissionRepository(pool).getTrustedTestCases(problem.id);
    assert.equal(trustedCases.some(item => item.id === hiddenId && item.input === 'hidden-secret-updated-input'), true);
    assert.equal(trustedCases.some(item => item.id === boundary.body.testCase.id), true);
    assert.equal(publishedStudentCases.body.testCases.some(item => item.id === hiddenId), false);

    const secondOwnerProblem = (await request(app).post('/api/problems').set(asUser(otherInstructor))
      .send(problemBody('Other Instructor Draft')).expect(201)).body.problem;
    const otherHidden = (await request(app).post(`/api/problems/${secondOwnerProblem.id}/testcases`).set(asUser(otherInstructor))
      .send({ input: 'other-hidden-input', expected_output: 'other-hidden-output', position: 2, is_hidden: true }).expect(201)).body.testCase;
    await request(app).get(`/api/problems/${secondOwnerProblem.id}/testcases`).set(asUser(student)).expect(404);
    await request(app).get(`/api/problems/${secondOwnerProblem.id}/testcases`).set(asUser(owner)).expect(404);
    const foreignCreate = await request(app).post(`/api/problems/${secondOwnerProblem.id}/testcases`).set(asUser(owner))
      .send({ input: 'unauthorized', expected_output: 'unauthorized', position: 3 }).expect(404);
    assert.equal(JSON.stringify(foreignCreate.body).includes('other-hidden'), false);
    await request(app).patch(`/api/testcases/${otherHidden.id}`).set(asUser(owner))
      .send({ input: 'unauthorized' }).expect(404);
    await request(app).delete(`/api/testcases/${otherHidden.id}`).set(asUser(owner)).expect(404);
    const otherOwnerCases = await request(app).get(`/api/problems/${secondOwnerProblem.id}/testcases`)
      .set(asUser(otherInstructor)).expect(200);
    assert.equal(otherOwnerCases.body.testCases.some(item => item.id === otherHidden.id && item.is_hidden), true);

    const archivedProblem = (await request(app).post('/api/problems').set(asUser(owner))
      .send(problemBody('TECH-37 Archived Visibility Problem')).expect(201)).body.problem;
    const archivedHidden = (await request(app).post(`/api/problems/${archivedProblem.id}/testcases`).set(asUser(owner))
      .send({ input: 'archive-secret', expected_output: 'archive-secret', position: 2, is_hidden: true }).expect(201)).body.testCase;
    await request(app).patch(`/api/problems/${archivedProblem.id}/status`).set(asUser(owner))
      .send({ status: 'ARCHIVED' }).expect(200);
    const archivedCreate = await request(app).post(`/api/problems/${archivedProblem.id}/testcases`).set(asUser(owner))
      .send({ input: 'archive-create', expected_output: 'archive-create', position: 3 }).expect(409);
    assert.equal(archivedCreate.body.error.code, 'ARCHIVED_PROBLEM');
    await request(app).get(`/api/problems/${archivedProblem.id}/testcases`).set(asUser(student)).expect(404);
    const archivedOwnerCases = await request(app).get(`/api/problems/${archivedProblem.id}/testcases`).set(asUser(owner)).expect(200);
    assert.equal(archivedOwnerCases.body.testCases.some(item => item.id === archivedHidden.id), true);
    const archivedEdit = await request(app).patch(`/api/testcases/${archivedHidden.id}`).set(asUser(owner))
      .send({ input: 'archived change' }).expect(409);
    assert.equal(archivedEdit.body.error.code, 'ARCHIVED_PROBLEM');
    await request(app).delete(`/api/testcases/${archivedHidden.id}`).set(asUser(owner)).expect(409);

    await request(app).delete(`/api/testcases/${publicId}`).set(asUser(owner)).expect(204);
    await request(app).delete(`/api/testcases/${boundary.body.testCase.id}`).set(asUser(owner)).expect(204);
    const afterDelete = await request(app).get(`/api/problems/${problem.id}/testcases`).set(asUser(owner)).expect(200);
    assert.equal(afterDelete.body.testCases.some(item => item.id === publicId), false);
    assert.equal(afterDelete.body.testCases.some(item => item.id === hiddenId), true);

    const { rows: constraints } = await pool.query(`
      SELECT conname, contype, pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid = 'test_cases'::regclass`);
    assert.equal(constraints.some(item => item.contype === 'f' && item.definition.includes('FOREIGN KEY (problem_id)')), true);
    assert.equal(constraints.some(item => item.contype === 'u'
      && /unique\s*\(problem_id,\s*"?position"?\)/i.test(item.definition)), true);
    await assert.rejects(pool.query(
      'INSERT INTO test_cases (problem_id, input, expected_output, position) VALUES ($1, $2, $3, $4)',
      [randomUUID(), 'fk', 'fk', 1]), { code: '23503' });
    await assert.rejects(pool.query(
      'INSERT INTO test_cases (problem_id, input, expected_output, position) VALUES ($1, $2, $3, $4)',
      [problem.id, 'unique', 'unique', 3]), { code: '23505' });
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      try { if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
      finally { await admin.end(); }
    }
  }
});
