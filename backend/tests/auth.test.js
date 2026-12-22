const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { createAuthRouter, requireAuth, requireRole } = require('../src/auth');
const { createPool } = require('../src/config/database');
const { applyMigrations } = require('../scripts/migrate');

function testApp(pool, secret) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', createAuthRouter(pool, secret));
  app.get('/api/instructor/dashboard', requireAuth(pool, secret), requireRole('instructor'),
    (_req, res) => res.json({ success: true }));
  return app;
}

test('invalid input, unavailable authentication and unauthorized access are handled', async () => {
  const secret = randomUUID();
  const failPool = { query: async () => { throw new Error('unavailable'); } };
  const app = testApp(failPool, secret);
  await request(app).get('/api/auth/me').expect(401);
  await request(app).get('/api/instructor/dashboard').expect(401);
  await request(app).post('/api/auth/register').send({ name: 'Student', email: 's@example.test', password: 'valid-password', role: 'instructor' }).expect(400);
  await request(app).post('/api/auth/login').send({ email: 's@example.test', password: 'a'.repeat(73) }).expect(400);
  await request(app).post('/api/auth/login').send({ email: 's@example.test', password: 'valid-password' }).expect(503);
  await request(testApp(failPool, '')).post('/api/auth/login').send({}).expect(503);
});

test('real PostgreSQL registration, login, role enforcement and session revocation', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL for live authentication tests',
  timeout: 60000
}, async () => {
  const admin = createPool(process.env.TEST_DATABASE_URL);
  const schema = 'auth_' + randomUUID().replaceAll('-', '');
  let pool, created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    pool = createPool(process.env.TEST_DATABASE_URL, { options: '-c search_path=' + schema });
    await applyMigrations(pool);
    const secret = randomUUID();
    const app = testApp(pool, secret);
    const agent = request.agent(app);
    const password = randomUUID();
    const email = 'student@example.test';
    const registered = await agent.post('/api/auth/register').send({ name: 'Student', email, password }).expect(201);
    assert.equal(registered.body.user.role, 'student');
    assert.equal(registered.body.user.password_hash, undefined);
    const cookie = registered.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const { rows: [user] } = await pool.query('SELECT * FROM users WHERE id=$1', [registered.body.user.id]);
    assert.equal(await bcrypt.compare(password, user.password_hash), true);
    await agent.get('/api/auth/me').expect(200);
    await agent.get('/api/instructor/dashboard').expect(403);
    await request(app).post('/api/auth/register').send({ name: 'Duplicate', email: email.toUpperCase(), password }).expect(409);
    await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' }).expect(401);
    await agent.post('/api/auth/logout').expect(200);
    await request(app).get('/api/auth/me').set('Cookie', cookie.split(';')[0]).expect(401);
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    await pool.query("UPDATE users SET role='instructor' WHERE id=$1", [user.id]);
    await agent.get('/api/instructor/dashboard').expect(200);
    const expired = jwt.sign({ sub: user.id, jti: randomUUID() }, secret, { algorithm: 'HS256', issuer: 'judgebox', expiresIn: -1 });
    await request(app).get('/api/auth/me').set('Cookie', 'judgebox_session=' + expired).expect(401);
  } finally {
    try {
      if (pool) await pool.end();
      if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    } finally { await admin.end(); }
  }
});
