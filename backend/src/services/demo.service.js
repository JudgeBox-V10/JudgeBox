const { randomUUID } = require('node:crypto');
const { insertStarterProblems } = require('./starterProblems');

// This account owns only the local demonstration's problem set.
const DEMO_INSTRUCTOR_ID = '17bfebf8-f1fd-45c3-a9e1-294949ccf146';
function demoEnabled(env = process.env) {
  if (env.JUDGEBOX_DEMO_MODE !== 'true') return false;
  if (!['127.0.0.1', '::1'].includes(env.FRONTEND_BIND_ADDRESS || '127.0.0.1')) return false;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.CORS_ORIGIN).hostname);
  } catch { return false; }
}
async function createDemoUser(client, role) {
  // The unusable password marker is never accepted by password login.
  await client.query(
    `INSERT INTO users (id,name,email,password_hash,role,demo_role)
     VALUES ($1,'Demo instructor','instructor@demo.judgebox.invalid','!demo-disabled','instructor','instructor')
     ON CONFLICT (id) DO NOTHING`, [DEMO_INSTRUCTOR_ID]);
  const { rows: [teacher] } = await client.query(
    'SELECT id,name,email,role,demo_role FROM users WHERE id=$1 AND demo_role=\'instructor\' AND role=\'instructor\'',
    [DEMO_INSTRUCTOR_ID]);
  if (!teacher) throw new Error('Demo instructor identity unavailable.');
  await insertStarterProblems(client, teacher.id);
  if (role === 'instructor') return teacher;
  const id = randomUUID();
  const { rows: [student] } = await client.query(
    `INSERT INTO users (id,name,email,password_hash,role,demo_role)
     VALUES ($1,$2,$3,'!demo-disabled','student','student')
     RETURNING id,name,email,role,demo_role`,
    [id, `Guest ${id.slice(0,8)}`, `${id}@demo.judgebox.invalid`]);
  return student;
}
module.exports = { demoEnabled, createDemoUser, DEMO_INSTRUCTOR_ID };
