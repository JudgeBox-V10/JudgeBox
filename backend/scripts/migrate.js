const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { getPool, closePool, loadDatabaseEnv } = require('../src/config/database');

async function applyMigrations(pool, directory = path.resolve(__dirname, '../../database/migrations')) {
  const files = (await fs.readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  if (!files.length || files.some(name => !/^\d{3}_[a-z_]+\.sql$/.test(name))) {
    throw new Error('Invalid migration directory or filenames.');
  }
  const migrations = await Promise.all(files.map(async name => {
    const sql = await fs.readFile(path.join(directory, name), 'utf8');
    return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(731031)');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY, checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT filename, checksum FROM schema_migrations');
    const applied = new Map(rows.map(row => [row.filename, row.checksum]));
    for (const [name, checksum] of applied) {
      if (!migrations.some(migration => migration.name === name && migration.checksum === checksum)) {
        throw new Error('Applied migration is missing or changed: ' + name);
      }
    }
    let count = 0;
    for (const migration of migrations) {
      if (applied.has(migration.name)) continue;
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations(filename, checksum) VALUES ($1, $2)',
        [migration.name, migration.checksum]);
      count++;
    }
    await client.query('COMMIT');
    return count;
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
      try { require('../src/config/deployment').validateProductionConfig(); }
      catch (error) { console.error('Migration configuration:', error.message); process.exitCode = 1; return; }
      console.log('Migrations applied:', await applyMigrations(getPool()));
    } catch (error) {
      console.error('Migration failed:', error.code || error.name);
      process.exitCode = 1;
    } finally {
      await closePool();
    }
  })().catch(() => { process.exitCode = 1; });
}
module.exports = { applyMigrations };
