const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { parseAnalyticsQuery } = require('../src/validation/analytics.validation');
const { createAnalyticsService } = require('../src/services/analytics.service');
const { createAnalyticsRepository } = require('../src/repositories/analytics.repository');

test('analytics filters validate UUIDs, verdicts and inclusive UTC calendar dates', () => {
  const studentId = randomUUID();
  const problemId = randomUUID();
  assert.deepEqual(parseAnalyticsQuery({ studentId, problemId, verdict: 'AC', from: '2026-02-03', to: '2026-02-03' }), {
    filters: { studentId, problemId, verdict: 'AC', from: '2026-02-03T00:00:00.000Z', to: '2026-02-04T00:00:00.000Z' },
  });
  for (const query of [
    { studentId: 'bad' }, { problemId: 'bad' }, { verdict: 'PENDING' },
    { from: '2026-02-30' }, { to: '2026-02-03T12:00:00Z' },
    { from: '2026-02-04', to: '2026-02-03' }, { unexpected: 'value' },
  ]) assert.ok(parseAnalyticsQuery(query).error, JSON.stringify(query));
  assert.ok(parseAnalyticsQuery({ pageSize: '101' }, { pagination: true }).error);
  assert.ok(parseAnalyticsQuery({ page: '0' }, { pagination: true }).error);
  assert.deepEqual(parseAnalyticsQuery({ page: '2', pageSize: '10' }, { pagination: true }), {
    filters: { page: 2, pageSize: 10 },
  });
});

test('analytics service validates filters before calling PostgreSQL repository methods', async () => {
  const calls = [];
  const names = ['overview', 'verdicts', 'activity', 'students', 'problems', 'execution'];
  const repository = Object.fromEntries(names.map(name => [name, async (filter, instructorId) => { calls.push([name, filter, instructorId]); return {}; }]));
  const service = createAnalyticsService(repository);
  const instructorId = randomUUID();
  await service.overview({ studentId: 'bad' });
  assert.equal(calls.length, 0);
  await service.activity({ from: '2026-03-01', to: '2026-03-02' }, instructorId);
  assert.deepEqual(calls, [['activity', { from: '2026-03-01T00:00:00.000Z', to: '2026-03-03T00:00:00.000Z' }, instructorId]]);
});

test('analytics SQL uses bound filter values and distinct submission counts for execution metrics', async () => {
  const statements = [];
  const repository = createAnalyticsRepository({ query: async (sql, values) => {
    statements.push({ sql, values });
    return { rows: [{ timeouts: '1', runtime_errors: '0', compilation_errors: '1', reached_execution: '2',
      evaluation_records: '3', execution_time_measurements: '2', average_execution_time_ms: '12.5',
      maximum_execution_time_ms: '20', memory_measurements: '0', average_memory_bytes: null,
      maximum_memory_bytes: null, cpu_time_measurements: '0', average_cpu_time_ms: null, maximum_cpu_time_ms: null }] };
  } });
  const value = 'AC\' OR TRUE --';
  const instructorId = randomUUID();
  await repository.execution({ verdict: value, studentId: 'student' }, instructorId);
  assert.deepEqual(statements[0].values.slice(0, 3), ['student', null, value]);
  assert.equal(statements[0].values[5], instructorId);
  assert.ok(statements[0].sql.includes('p.creator_id = $6'));
  assert.ok(statements[0].sql.includes('COUNT(DISTINCT f.id)'));
  assert.ok(!statements[0].sql.includes(value));
  assert.equal((await repository.execution()).averageMemoryBytes, null);
});

test('verdict percentages remain a consistent 100 percent distribution after rounding', async () => {
  const repository = createAnalyticsRepository({ query: async () => ({ rows: [
    { verdict: 'AC', count: '1' }, { verdict: 'WA', count: '1' }, { verdict: 'RE', count: '1' },
  ] }) });
  const result = await repository.verdicts();
  assert.equal(result.total, 3);
  assert.deepEqual(result.verdicts.slice(0, 5).map(item => item.percentage), [33.34, 33.33, 0, 0, 33.33]);
  assert.equal(result.verdicts.reduce((sum, item) => sum + item.percentage, 0), 100);
});

test('all analytics routes require an instructor session and reject invalid filters', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const request = require('supertest');
  const createAnalyticsRouter = require('../src/routes/analytics.routes');
  const names = ['overview', 'verdicts', 'activity', 'students', 'problems', 'execution'];
  const secret = 'analytics-test-secret-0123456789-abcdefghijklmnopqrstuvwxyz';
  const roles = new Map([['student-id', 'student'], ['instructor-id', 'instructor']]);
  const calledWith = [];
  const pool = { async query(_sql, values) {
    const id = values[1];
    return { rows: roles.has(id) ? [{ id, name: id, role: roles.get(id) }] : [] };
  } };
  const app = express();
  app.use(cookieParser());
  app.use('/api/analytics', createAnalyticsRouter({ pool, JWT_SECRET: secret,
    service: Object.fromEntries(names.map(name => [name, async (query, instructorId) => {
      if (query.verdict === 'bad' || query.instructorId) {
        return { validationError: [{ path: [query.verdict === 'bad' ? 'verdict' : 'instructorId'], message: 'Invalid analytics filter.' }] };
      }
      calledWith.push(instructorId);
      return { ok: name };
    }])),
  }));
  function cookie(id) {
    return `judgebox_session=${jwt.sign({ sub: id, jti: randomUUID() }, secret,
      { algorithm: 'HS256', issuer: 'judgebox', expiresIn: 60 })}`;
  }
  const studentCookie = cookie('student-id');
  const instructorCookie = cookie('instructor-id');
  for (const name of names) {
    await request(app).get(`/api/analytics/${name}`).expect(401);
    await request(app).get(`/api/analytics/${name}`).set('Cookie', studentCookie).expect(403);
    await request(app).get(`/api/analytics/${name}?verdict=bad`).set('Cookie', instructorCookie).expect(400);
    await request(app).get(`/api/analytics/${name}?instructorId=student-id`).set('Cookie', instructorCookie).expect(400);
    const response = await request(app).get(`/api/analytics/${name}`).set('Cookie', instructorCookie).expect(200);
    assert.deepEqual(response.body, name === 'students' ? { ok: name } : { [name]: { ok: name } });
  }
  assert.equal(calledWith.length, names.length);
  assert.ok(calledWith.every(id => id === 'instructor-id'), 'instructor scope comes from authenticated session');
});
