const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const createProblemsRouter = require('../src/routes/problems.routes');
const { createProblemService, mapRepositoryError } = require('../src/services/problem.service');
const { createProblemRepository } = require('../src/repositories/problem.repository');
const { validateCreateProblem, validateUpdateProblem, validateProblemStatus } = require('../src/validators/problem.validator');

const uuid = '11111111-1111-4111-8111-111111111111';
const instructorId = '22222222-2222-4222-8222-222222222222';
const studentId = '33333333-3333-4333-8333-333333333333';

function validBody(overrides = {}) {
  return { title: 'Add integers', description: 'Add two integers.', difficulty: 'Easy',
    inputSpecification: 'Two integers.', outputSpecification: 'Their sum.', constraints: 'Integers fit signed 32-bit.',
    timeLimitMs: 5000, memoryLimitBytes: 128 * 1024 * 1024, sampleInput: '1 2\n', sampleOutput: '3\n', ...overrides };
}

function testApp({ service, user } = {}) {
  const app = express();
  app.use(express.json());
  const authenticate = (req, res, next) => {
    const role = req.get('x-test-role');
    if (!role) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Authentication is required.' } });
    req.user = { id: role === 'instructor' ? instructorId : studentId, role };
    return next();
  };
  app.use('/api/problems', createProblemsRouter({ service, authenticate }));
  app.use((error, _req, res, _next) => res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' } }));
  return app;
}

test('problem schemas require title, reject unsupported fields and validate limits and samples', () => {
  assert.equal(validateCreateProblem(validBody()).success, true);
  assert.equal(validateCreateProblem({ description: 'Incomplete title' }).success, false);
  assert.equal(validateCreateProblem(validBody({ difficulty: 'Impossible' })).success, false);
  assert.equal(validateCreateProblem(validBody({ timeLimitMs: 9 })).success, false);
  assert.equal(validateCreateProblem(validBody({ timeLimitMs: 5001 })).success, false);
  assert.equal(validateCreateProblem(validBody({ memoryLimitBytes: 0 })).success, false);
  assert.equal(validateCreateProblem(validBody({ memoryLimitBytes: 128 * 1024 * 1024 + 1024 * 1024 })).success, false);
  assert.equal(validateCreateProblem(validBody({ memoryLimitBytes: 1536 * 1024 })).success, false);
  assert.equal(validateCreateProblem(validBody({ creatorId: studentId })).success, false);
  const sampleWithoutOutput = validBody();
  delete sampleWithoutOutput.sampleOutput;
  assert.equal(validateCreateProblem({ ...sampleWithoutOutput, sampleInput: 'only input' }).success, false);
  assert.equal(validateUpdateProblem({ status: 'PUBLISHED' }).success, false);
  assert.equal(validateUpdateProblem({ title: ' ' }).success, false);
  assert.equal(validateProblemStatus({ status: 'PUBLISHED', creatorId: studentId }).success, false);
});

test('service derives creation identity from its authenticated argument and rejects malformed IDs', async () => {
  let creator;
  const service = createProblemService({
    create: async (_body, id) => { creator = id; return { id: uuid, status: 'DRAFT' }; },
    get: async () => null,
  });
  assert.equal((await service.create(validBody(), instructorId)).status, 'DRAFT');
  assert.equal(creator, instructorId);
  await assert.rejects(service.get('invalid'), { code: 'INVALID_PROBLEM_ID', status: 400 });
});

describe('problem API authorization and responses', () => {
  test('instructor creates a draft and client creator/status fields are rejected', async () => {
    const calls = [];
    const service = createProblemService({ create: async (data, creator) => { calls.push({ data, creator }); return { id: uuid, status: 'DRAFT' }; } });
    const app = testApp({ service });
    await request(app).post('/api/problems').send(validBody()).expect(401);
    await request(app).post('/api/problems').set('x-test-role', 'student').send(validBody()).expect(403);
    const created = await request(app).post('/api/problems').set('x-test-role', 'instructor').send(validBody()).expect(201);
    assert.equal(created.body.problem.id, uuid);
    assert.equal(created.body.problem.status, 'DRAFT');
    assert.equal(calls[0].creator, instructorId);
    await request(app).post('/api/problems').set('x-test-role', 'instructor').send(validBody({ creatorId: studentId })).expect(400);
    await request(app).post('/api/problems').set('x-test-role', 'instructor').send(validBody({ status: 'PUBLISHED' })).expect(400);
  });

  test('student listing is published-only; management listing and edit require instructor role', async () => {
    const seen = [];
    const service = createProblemService({ list: async (options) => { seen.push(options); return []; }, get: async () => null,
      update: async () => ({ id: uuid }), changeStatus: async (_id, _creatorId, status) => ({ problem: { id: uuid, status } }) });
    const app = testApp({ service });
    await request(app).get('/api/problems').expect(200);
    assert.equal(seen.at(-1).management ?? false, false);
    await request(app).get('/api/problems?view=manage').expect(401);
    await request(app).get('/api/problems?view=manage').set('x-test-role', 'student').expect(403);
    await request(app).get('/api/problems?view=manage').set('x-test-role', 'instructor').expect(200);
    assert.equal(seen.at(-1).creatorId, instructorId);
    assert.equal(seen.at(-1).publishedOnly, false);
    await request(app).patch(`/api/problems/${uuid}`).set('x-test-role', 'student').send({ title: 'Changed' }).expect(403);
    await request(app).patch(`/api/problems/${uuid}/status`).set('x-test-role', 'instructor').send({ status: 'PUBLISHED' }).expect(200);
    await request(app).patch(`/api/problems/${uuid}/status`).set('x-test-role', 'instructor').send({ status: 'UNKNOWN' }).expect(400);
  });

  test('unknown problem and unavailable database errors produce safe responses', async () => {
    const app = testApp({ service: createProblemService({ get: async () => null }) });
    await request(app).get(`/api/problems/${uuid}`).expect(404);
    await request(app).get('/api/problems/not-a-uuid').expect(400);
    const failureApp = testApp({ service: { list: async () => { throw new Error('private database detail'); } } });
    const response = await request(failureApp).get('/api/problems');
    assert.equal(response.status, 500);
    assert.deepEqual(response.body, { error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' } });
    assert.equal(JSON.stringify(response.body).includes('private database detail'), false);
  });
});

test('repository creates problem and sample atomically and rolls back on sample conflicts', async () => {
  const statements = [];
  let shouldConflict = false;
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('SELECT id, is_hidden')) return { rows: shouldConflict ? [{ id: 'case', is_hidden: true }] : [] };
      if (sql.includes('SELECT p.id, p.slug')) return { rows: [{ id: uuid, title: 'Add', status: 'DRAFT', sample_input: '1 2', sample_output: '3' }] };
      return { rows: [], rowCount: 1 };
    }, release() { statements.push('RELEASE'); },
  };
  const repository = createProblemRepository({ connect: async () => client });
  const result = await repository.create(validBody(), instructorId);
  assert.equal(result.status, 'DRAFT');
  assert.ok(statements.includes('BEGIN'));
  assert.ok(statements.includes('COMMIT'));
  assert.ok(statements.some((sql) => sql.includes('INSERT INTO test_cases')));
  statements.length = 0;
  shouldConflict = true;
  await assert.rejects(repository.create(validBody(), instructorId), { code: 'SAMPLE_POSITION_CONFLICT' });
  assert.ok(statements.includes('ROLLBACK'));
});

test('repository error mapping avoids exposing database details', () => {
  const mapped = mapRepositoryError({ code: '23505', detail: 'private detail' });
  assert.equal(mapped.status, 409);
  assert.equal(mapped.message.includes('private detail'), false);
});
