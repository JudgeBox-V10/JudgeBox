const fs = require('node:fs/promises');
const path = require('node:path');
const { getPool, closePool, loadDatabaseEnv } = require('../src/config/database');

async function seedDevelopment(pool, env = process.env) {
  if (env.NODE_ENV !== 'development') throw new Error('Development seeding requires NODE_ENV=development.');
  const accounts = [
    ['Sample Student', 'student@judgebox.local', 'student', env.SEED_STUDENT_PASSWORD],
    ['Sample Instructor', 'instructor@judgebox.local', 'instructor', env.SEED_INSTRUCTOR_PASSWORD]
  ];
  for (const account of accounts) {
    const password = account[3];
    if (typeof password !== 'string' || Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      throw new Error('Seed passwords must be 12–72 bytes.');
    }
  }
  const bcrypt = require('bcryptjs');
  const hashes = await Promise.all(accounts.map(account => bcrypt.hash(account[3], 12)));
  const sql = await fs.readFile(path.resolve(__dirname, '../../database/seeds/development.sql'), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [i, [name, email, role]] of accounts.entries()) {
      await client.query(
        'INSERT INTO users(name,email,role,password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (lower(email)) DO NOTHING',
        [name, email, role, hashes[i]]);
      const { rows } = await client.query('SELECT role FROM users WHERE lower(email) = $1', [email]);
      if (rows[0]?.role !== role) throw new Error('Seed account role conflicts with existing data.');
    }
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
if (require.main === module) {
  (async () => {
    try {
      loadDatabaseEnv();
      await seedDevelopment(getPool());
      console.log('Development seed completed.');
    } catch (error) {
      console.error('Seed failed:', error.code || error.name);
      process.exitCode = 1;
    } finally {
      await closePool();
    }
  })().catch(() => { process.exitCode = 1; });
}
module.exports = { seedDevelopment };
