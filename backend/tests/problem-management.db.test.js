const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { seedDevelopment } = require('../scripts/seed');
const { createProblemService } = require('../src/services/problem.service');

const MIB = 1024 * 1024;
const tech46Available = fs.existsSync(path.resolve(__dirname, '../src/repositories/problem.repository.js'))
  && fs.existsSync(path.resolve(__dirname, '../../database/migrations/006_problem_management.sql'));
test('US-02 migration, problem lifecycle, sample synchronization, ownership and archive persistence', {
  skip: !process.env.TEST_DATABASE_URL
    ? 'Set TEST_DATABASE_URL to a dedicated test PostgreSQL database'
    : !tech46Available && 'Requires TECH-46 PR #115 migration and repository to be merged first',
  timeout: 60000,
}, async () => {
  const { createProblemRepository } = require('../src/repositories/problem.repository');
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = `us02_${randomUUID().replaceAll('-', '')}`;
  let pool;
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    assert.equal(await applyMigrations(pool), 6);
    assert.equal(await applyMigrations(pool), 0);
    const seed = { NODE_ENV: 'development', SEED_STUDENT_PASSWORD: randomUUID(), SEED_INSTRUCTOR_PASSWORD: randomUUID() };
    await seedDevelopment(pool, seed);
    const { rows: users } = await pool.query("SELECT id, role FROM users ORDER BY role");
    const instructor = users.find((user) => user.role === 'instructor');
    const student = users.find((user) => user.role === 'student');
    const service = createProblemService(createProblemRepository(pool));
    const problem = await service.create({
      title: 'US02 Integration Addition', description: 'Add two integers.', difficulty: 'Easy',
      inputSpecification: 'Two integers.', outputSpecification: 'Their sum.', constraints: 'Values fit in signed 32-bit.',
      timeLimitMs: 1000, memoryLimitBytes: 32 * MIB, sampleInput: '2 3\n', sampleOutput: '5\n',
    }, instructor.id);
    assert.match(problem.id, /^[0-9a-f-]{36}$/i);
    assert.equal(problem.status, 'DRAFT');
    assert.equal(problem.createdBy, instructor.id);
    assert.deepEqual(problem.sample, { input: '2 3\n', output: '5\n' });
    const sameTitle = await service.create({
      title: 'US02 Integration Addition', description: '', difficulty: 'Easy', inputSpecification: '',
      outputSpecification: '', constraints: '', timeLimitMs: 5000, memoryLimitBytes: 128 * MIB,
    }, instructor.id);
    assert.notEqual(problem.slug, sameTitle.slug, 'same-title problems receive unique slugs');
    assert.equal(await service.get(problem.id, { creatorId: instructor.id, management: true }) !== null, true);
    assert.equal(await service.get(problem.id), null, 'student/public route cannot retrieve a draft');
    assert.equal((await service.list({ creatorId: student.id, management: true })).length, 0, 'instructor ownership hides another creator records');

    await assert.rejects(service.changeStatus(problem.id, instructor.id, { status: 'PUBLISHED' }), { code: 'PUBLISH_NOT_READY' });
    await pool.query(`INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden)
      VALUES ($1, $2, $3, 2, TRUE)`, [problem.id, '4 5\n', '9\n']);
    const published = await service.changeStatus(problem.id, instructor.id, { status: 'PUBLISHED' });
    assert.equal(published.problem.status, 'PUBLISHED');
    assert.equal((await service.list()).some((item) => item.id === problem.id), true);
    const publicProblem = await service.get(problem.id);
    assert.deepEqual(publicProblem.sample, { input: '2 3\n', output: '5\n' });
    assert.equal('is_hidden' in publicProblem, false);

    const beforeUpdate = published.problem.updatedAt;
    const updated = await service.update(problem.id, instructor.id, { description: 'Add the two supplied integers.', sampleInput: '7 8\n', sampleOutput: '15\n' });
    assert.equal(updated.title, problem.title);
    assert.equal(updated.description, 'Add the two supplied integers.');
    assert.deepEqual(updated.sample, { input: '7 8\n', output: '15\n' });
    assert.ok(new Date(updated.updatedAt) >= new Date(beforeUpdate));
    await Promise.all([
      service.update(problem.id, instructor.id, { sampleInput: '8 9\n', sampleOutput: '17\n' }),
      service.update(problem.id, instructor.id, { sampleInput: '9 10\n', sampleOutput: '19\n' }),
    ]);
    const afterSampleEdit = await service.get(problem.id, { creatorId: instructor.id, management: true });
    assert.ok(new Date(afterSampleEdit.updatedAt) >= new Date(updated.updatedAt));
    assert.ok([['8 9\n', '17\n'], ['9 10\n', '19\n']].some(([input, output]) => afterSampleEdit.sample.input === input && afterSampleEdit.sample.output === output));
    const { rows: samples } = await pool.query('SELECT id FROM test_cases WHERE problem_id = $1 AND position = 1 AND is_hidden = FALSE', [problem.id]);
    assert.equal(samples.length, 1, 'repeated edits update one sample row');

    const { rows: [submission] } = await pool.query(`INSERT INTO submissions (user_id, problem_id, source_code)
      VALUES ($1, $2, 'int main(){}') RETURNING id`, [student.id, problem.id]);
    await service.changeStatus(problem.id, instructor.id, { status: 'ARCHIVED' });
    assert.equal(await service.get(problem.id), null, 'archived problem is hidden from public routes');
    const archived = await service.get(problem.id, { creatorId: instructor.id, management: true });
    assert.equal(archived.status, 'ARCHIVED');
    await assert.rejects(service.update(problem.id, instructor.id, { title: 'Changed' }), { code: 'ARCHIVED_PROBLEM' });
    const { rows: history } = await pool.query('SELECT id, problem_id FROM submissions WHERE id = $1', [submission.id]);
    assert.deepEqual(history, [{ id: submission.id, problem_id: problem.id }]);

    await assert.rejects(pool.query('UPDATE problems SET creator_id = $2 WHERE id = $1', [problem.id, randomUUID()]), { code: '23503' });
    const { rows: [legacy] } = await pool.query("SELECT status, creator_id FROM problems WHERE slug = 'addition'");
    assert.equal(legacy.status, 'DRAFT');
    assert.equal(legacy.creator_id, null, 'existing sample problem data remains intact without inventing ownership');
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  }
});
