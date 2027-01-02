const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { applyMigrations } = require('../scripts/migrate');
const { seedDevelopment } = require('../scripts/seed');
const { createPool } = require('../src/config/database');

test('migration runner commits all ten migrations and skips already applied files', async () => {
  const ledger = [];
  const calls = [];
  const client = {
    async query(sql, values) {
      calls.push(sql);
      if (sql.startsWith('SELECT filename')) return { rows: ledger };
      if (sql.startsWith('INSERT INTO schema_migrations')) ledger.push({ filename: values[0], checksum: values[1] });
      return { rows: [] };
    },
    release() { calls.push('RELEASE'); }
  };
  const pool = { connect: async () => client };
  assert.equal(await applyMigrations(pool), 10);
  assert.equal(await applyMigrations(pool), 0);
  assert.equal(ledger.length, 10);
  assert.equal(calls.filter(call => call === 'COMMIT').length, 2);
  ledger[0].checksum = 'changed';
  await assert.rejects(applyMigrations(pool), /missing or changed/);
  assert.equal(calls.at(-2), 'ROLLBACK');
  assert.equal(calls.at(-1), 'RELEASE');
});

test('invalid database URL and unsafe seed configuration fail before connecting', async () => {
  assert.throws(() => createPool(''), /required/);
  assert.throws(() => createPool('https://example.com/db'), /Invalid/);
  await assert.rejects(seedDevelopment(null, { NODE_ENV: 'production' }), /development/);
  await assert.rejects(seedDevelopment(null, { NODE_ENV: 'development' }), /passwords/);
});

test('PostgreSQL schema, seed, relationships and persistence', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL for real PostgreSQL tests',
  timeout: 60000
}, async () => {
  const url = process.env.TEST_DATABASE_URL;
  const admin = createPool(url);
  const schema = 'tech31_' + randomUUID().replaceAll('-', '');
  let pool;
  let created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    pool = createPool(url, { options: '-c search_path=' + schema });
    assert.equal(await applyMigrations(pool), 10);
    assert.equal(await applyMigrations(pool), 0);
    const { rows: columns } = await pool.query(`SELECT column_name FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'problems'`, [schema]);
    const columnNames = columns.map((row) => row.column_name);
    for (const name of ['difficulty', 'input_specification', 'output_specification', 'problem_constraints', 'creator_id', 'status', 'updated_at']) {
      assert.ok(columnNames.includes(name), `problem column ${name} exists`);
    }
    const env = { NODE_ENV: 'development', SEED_STUDENT_PASSWORD: randomUUID(), SEED_INSTRUCTOR_PASSWORD: randomUUID() };
    await seedDevelopment(pool, env);
    await seedDevelopment(pool, env);
    const { rows: users } = await pool.query('SELECT * FROM users ORDER BY role');
    assert.equal(users.length, 2);
    const student = users.find(user => user.role === 'student');
    assert.notEqual(student.password_hash, env.SEED_STUDENT_PASSWORD);
    assert.equal(await require('bcryptjs').compare(env.SEED_STUDENT_PASSWORD, student.password_hash), true);
    const { rows: [problem] } = await pool.query('SELECT * FROM problems');
    const { rows: [fixture] } = await pool.query('SELECT * FROM test_cases');
    assert.equal(fixture.input, '4 6\n');
    assert.equal(fixture.expected_output, '10\n');
    assert.equal(problem.status, 'DRAFT');
    assert.equal(problem.difficulty, 'Easy');
    await assert.rejects(pool.query("UPDATE problems SET difficulty='Impossible' WHERE id=$1", [problem.id]), { code: '23514' });
    await assert.rejects(pool.query('UPDATE problems SET time_limit_ms=9 WHERE id=$1', [problem.id]), { code: '23514' });
    await assert.rejects(pool.query('UPDATE problems SET memory_limit_bytes=1572864 WHERE id=$1', [problem.id]), { code: '23514' });
    await assert.rejects(pool.query('INSERT INTO users(name,email,password_hash,role) VALUES ($1,$2,$3,$4)',
      ['Duplicate', student.email.toUpperCase(), 'hash', 'student']), { code: '23505' });
    await assert.rejects(pool.query("INSERT INTO users(name,email,password_hash,role) VALUES ('Wrong','wrong@example.test','hash','admin')"), { code: '23514' });
    const { rows: [job] } = await pool.query('INSERT INTO submissions(user_id,problem_id,source_code) VALUES ($1,$2,$3) RETURNING *',
      [student.id, problem.id, 'int main(){}']);
    assert.equal(job.status, 'QUEUED');
    await assert.rejects(pool.query("UPDATE submissions SET status='INVALID' WHERE id=$1", [job.id]), { code: '23514' });
    await assert.rejects(pool.query('INSERT INTO submissions(user_id,problem_id,source_code) VALUES ($1,$2,$3)',
      [randomUUID(), problem.id, 'int main(){}']), { code: '23503' });
    const { rows: [other] } = await pool.query("INSERT INTO problems(slug,title,description) VALUES ('other','Other','Other') RETURNING id");
    const { rows: [otherCase] } = await pool.query("INSERT INTO test_cases(problem_id,input,expected_output,position) VALUES ($1,'','',1) RETURNING id", [other.id]);
    const insert = 'INSERT INTO evaluation_results(submission_id,test_case_id,problem_id,verdict) VALUES ($1,$2,$3,$4)';
    await assert.rejects(pool.query(insert, [job.id, otherCase.id, problem.id, 'AC']), { code: '23503' });
    await assert.rejects(pool.query(insert, [job.id, fixture.id, problem.id, 'INVALID']), { code: '23514' });
    await pool.query(insert, [job.id, fixture.id, problem.id, 'AC']);
    await assert.rejects(pool.query(insert, [job.id, fixture.id, problem.id, 'AC']), { code: '23505' });
    await pool.end();
    pool = createPool(url, { options: '-c search_path=' + schema });
    assert.equal((await pool.query('SELECT verdict FROM evaluation_results')).rows[0].verdict, 'AC');
  } finally {
    if (pool) await pool.end();
    try {
      if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally {
      await admin.end();
    }
  }
});
