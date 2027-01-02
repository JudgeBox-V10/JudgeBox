const { loadDatabaseEnv } = require('../src/config/database');
loadDatabaseEnv();
if (!process.env.TEST_DATABASE_URL) {
  console.error('Set TEST_DATABASE_URL to a dedicated test PostgreSQL database.');
  process.exit(2);
}
const { spawnSync } = require('node:child_process');
const result = spawnSync(process.execPath, [
  '--test',
  'tests/database.test.js',
  'tests/demo.db.test.js',
  'tests/auth.test.js',
  'tests/problem-management.db.test.js',
  'tests/testcase-management.db.test.js',
  'tests/analytics.test.js',
  'tests/tech50.integration.test.js',
  'tests/leaderboard.db.test.js',
  'tests/submissionWorkflow.db.test.js',
  'tests/submissionDaemonWorkflow.test.js',
  'tests/analytics.db.test.js',
], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
