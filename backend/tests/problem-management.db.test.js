const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');
const { seedDevelopment } = require('../scripts/seed');
const { createProblemRepository } = require('../src/repositories/problem.repository');

const MIB = 1024 * 1024;
const migrationsDirectory = path.resolve(__dirname, '../../database/migrations');

test('TECH-46 migration upgrades existing data, persists problems and samples, and preserves hidden cases and archive history', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to a dedicated test PostgreSQL database',
  timeout: 60000,
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = `tech46_${randomUUID().replaceAll('-', '')}`;
  const oldMigrationsDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'judgebox-tech46-migrations-'));
  let pool;
  let created = false;
  try {
    const migrationNames = (await fs.readdir(migrationsDirectory)).filter((name) => name.endsWith('.sql')).sort();
    assert.equal(migrationNames.length, 8);
    for (const name of migrationNames.slice(0, 6)) {
      await fs.copyFile(path.join(migrationsDirectory, name), path.join(oldMigrationsDirectory, name));
    }

    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: `-c search_path=${schema}` });
    assert.equal(await applyMigrations(pool, oldMigrationsDirectory), 6);

    const seed = { NODE_ENV: 'development', SEED_STUDENT_PASSWORD: randomUUID(), SEED_INSTRUCTOR_PASSWORD: randomUUID() };
    await seedDevelopment(pool, seed);
    const { rows: users } = await pool.query('SELECT id, role FROM users ORDER BY role');
    const instructor = users.find((user) => user.role === 'instructor');
    const student = users.find((user) => user.role === 'student');
    const { rows: [legacyProblemBefore] } = await pool.query("SELECT id FROM problems WHERE slug = 'addition'");
    const { rows: [legacySubmission] } = await pool.query(
      "INSERT INTO submissions (user_id, problem_id, source_code) VALUES ($1, $2, 'int main(){}') RETURNING id, problem_id",
      [student.id, legacyProblemBefore.id]);

    assert.equal(await applyMigrations(pool), 2, 'migrations 007 and 008 upgrade the existing schema');
    assert.equal(await applyMigrations(pool), 0, 'all applied migrations are idempotently skipped');
    const { rows: [legacyProblemAfter] } = await pool.query(
      "SELECT id, status, difficulty, creator_id FROM problems WHERE slug = 'addition'");
    assert.equal(legacyProblemAfter.id, legacyProblemBefore.id);
    assert.equal(legacyProblemAfter.status, 'DRAFT');
    assert.equal(legacyProblemAfter.difficulty, 'Easy');
    assert.equal(legacyProblemAfter.creator_id, null, 'migration does not invent an owner for existing records');
    assert.deepEqual((await pool.query('SELECT id, problem_id FROM submissions WHERE id = $1', [legacySubmission.id])).rows,
      [legacySubmission], 'pre-existing submission history survives the upgrade');

    const repository = createProblemRepository(pool);
    const problem = await repository.create({
      title: 'TECH-46 Integration Addition', description: 'Add two integers.', difficulty: 'Easy',
      inputSpecification: 'Two integers.', outputSpecification: 'Their sum.', constraints: 'Values fit in signed 32-bit.',
      timeLimitMs: 1000, memoryLimitBytes: 32 * MIB, sampleInput: '2 3\n', sampleOutput: '5\n',
    }, instructor.id);
    assert.match(problem.id, /^[0-9a-f-]{36}$/i);
    assert.equal(problem.status, 'DRAFT');
    assert.equal(problem.createdBy, instructor.id);
    assert.deepEqual(problem.sample, { input: '2 3\n', output: '5\n' });

    const sameTitle = await repository.create({
      title: 'TECH-46 Integration Addition', description: '', difficulty: 'Easy', inputSpecification: '',
      outputSpecification: '', constraints: '', timeLimitMs: 5000, memoryLimitBytes: 128 * MIB,
    }, instructor.id);
    assert.notEqual(problem.id, sameTitle.id);
    assert.notEqual(problem.slug, sameTitle.slug, 'same-title problems receive unique slugs');
    assert.equal((await repository.get(problem.id, { creatorId: instructor.id })).createdBy, instructor.id);
    assert.equal((await repository.list({ creatorId: student.id })).length, 0, 'ownership filter excludes another creator records');

    await assert.rejects(repository.changeStatus(problem.id, instructor.id, 'PUBLISHED'), { code: 'PUBLISH_NOT_READY' });
    const { rows: [hiddenCase] } = await pool.query(`INSERT INTO test_cases (problem_id, input, expected_output, position, is_hidden)
      VALUES ($1, $2, $3, 2, TRUE) RETURNING id, input, expected_output`, [problem.id, '4 5\n', '9\n']);
    const published = await repository.changeStatus(problem.id, instructor.id, 'PUBLISHED');
    assert.equal(published.problem.status, 'PUBLISHED');
    assert.equal((await repository.get(problem.id, { publishedOnly: true })).status, 'PUBLISHED');

    const beforeUpdate = published.problem.updatedAt;
    const updated = await repository.update(problem.id, instructor.id, {
      description: 'Add the two supplied integers.', sampleInput: '7 8\n', sampleOutput: '15\n',
    });
    assert.equal(updated.title, problem.title);
    assert.equal(updated.description, 'Add the two supplied integers.');
    assert.deepEqual(updated.sample, { input: '7 8\n', output: '15\n' });
    assert.ok(new Date(updated.updatedAt) >= new Date(beforeUpdate));
    await Promise.all([
      repository.update(problem.id, instructor.id, { sampleInput: '8 9\n', sampleOutput: '17\n' }),
      repository.update(problem.id, instructor.id, { sampleInput: '9 10\n', sampleOutput: '19\n' }),
    ]);
    const afterSampleEdit = await repository.get(problem.id, { creatorId: instructor.id });
    assert.ok(new Date(afterSampleEdit.updatedAt) >= new Date(updated.updatedAt));
    assert.ok([['8 9\n', '17\n'], ['9 10\n', '19\n']].some(([input, output]) =>
      afterSampleEdit.sample.input === input && afterSampleEdit.sample.output === output));
    const { rows: samples } = await pool.query(
      'SELECT id FROM test_cases WHERE problem_id = $1 AND position = 1 AND is_hidden = FALSE', [problem.id]);
    assert.equal(samples.length, 1, 'sample edits update one public sample row');
    assert.deepEqual((await pool.query('SELECT id, input, expected_output FROM test_cases WHERE id = $1', [hiddenCase.id])).rows,
      [hiddenCase], 'editing the public sample leaves hidden evaluation data unchanged');

    const conflict = await repository.create({
      title: 'TECH-46 Sample Conflict', description: '', difficulty: 'Easy', inputSpecification: '',
      outputSpecification: '', constraints: '', timeLimitMs: 5000, memoryLimitBytes: 128 * MIB,
      sampleInput: 'original input', sampleOutput: 'original output',
    }, instructor.id);
    const { rows: [conflictingSample] } = await pool.query(
      'UPDATE test_cases SET is_hidden = TRUE WHERE problem_id = $1 AND position = 1 RETURNING id, input, expected_output, is_hidden',
      [conflict.id]);
    await assert.rejects(repository.update(conflict.id, instructor.id,
      { title: 'Should roll back', sampleInput: 'replacement', sampleOutput: 'replacement' }),
    { code: 'SAMPLE_POSITION_CONFLICT' });
    assert.equal((await repository.get(conflict.id, { creatorId: instructor.id })).title, 'TECH-46 Sample Conflict');
    assert.deepEqual((await pool.query('SELECT id, input, expected_output, is_hidden FROM test_cases WHERE id = $1',
      [conflictingSample.id])).rows, [conflictingSample], 'failed sample update rolls back and preserves the hidden row');

    const { rows: [submission] } = await pool.query(`INSERT INTO submissions (user_id, problem_id, source_code)
      VALUES ($1, $2, 'int main(){}') RETURNING id, problem_id`, [student.id, problem.id]);
    await repository.changeStatus(problem.id, instructor.id, 'ARCHIVED');
    assert.equal((await repository.get(problem.id, { publishedOnly: true })), null);
    assert.equal((await repository.get(problem.id, { creatorId: instructor.id })).status, 'ARCHIVED');
    await assert.rejects(repository.update(problem.id, instructor.id, { title: 'Changed' }), { code: 'ARCHIVED_PROBLEM' });
    await assert.rejects(repository.changeStatus(problem.id, instructor.id, 'DRAFT'), { code: 'ARCHIVED_PROBLEM' });
    assert.deepEqual((await pool.query('SELECT id, problem_id FROM submissions WHERE id = $1', [submission.id])).rows,
      [submission], 'archiving preserves historical submissions');
  } finally {
    try { if (pool) await pool.end(); }
    finally {
      try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
      finally {
        await admin.end();
        await fs.rm(oldMigrationsDirectory, { recursive: true, force: true });
      }
    }
  }
});
