const path = require('node:path');

function loadDatabaseEnv() {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
}

function createPool(connectionString, options = {}) {
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  let url;
  try { url = new URL(connectionString); } catch { throw new Error('Invalid PostgreSQL connection URL.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('Invalid PostgreSQL connection URL.');
  }
  const { Pool } = require('pg');
  const pool = new Pool({ max: 10, connectionTimeoutMillis: 5000, ...options, connectionString });
  pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error:', error.code || error.name));
  return pool;
}

let pool;
function getPool() {
  if (!pool) {
    loadDatabaseEnv();
    pool = createPool(process.env.DATABASE_URL);
  }
  return pool;
}
async function closePool() {
  if (pool) {
    const current = pool;
    pool = undefined;
    await current.end();
  }
}
module.exports = { loadDatabaseEnv, createPool, getPool, closePool };
