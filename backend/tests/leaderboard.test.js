const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLeaderboardService } = require('../src/services/leaderboard.service');

test('pagination validates boundaries and returns empty pages', async () => {
  const calls = [];
  const service = createLeaderboardService({
    async list(limit, offset) { calls.push([limit, offset]); return { entries: [], total: 0 }; },
    async getStudent(id) { return { name: id, rank: null }; },
  });
  assert.deepEqual((await service.list()).pagination, { page: 1, pageSize: 20, total: 0, totalPages: 0 });
  await service.list({ page: '3', pageSize: '100' });
  assert.deepEqual(calls, [[20, 0], [100, 200]]);
  for (const query of [{ page: '0' }, { page: '-1' }, { page: '1.2' }, { page: ['1'] },
    { pageSize: '101' }, { page: '1000001' }, { page: '1e2' }]) {
    assert.equal((await service.list(query)).invalid, true);
  }
  assert.deepEqual(await service.me('student'), { name: 'student', rank: null });
});

test('leaderboard routes require student authentication and expose validated responses', async () => {
  const express = require('express');
  const request = require('supertest');
  const createRouter = require('../src/routes/leaderboard.routes');
  const app = express();
  app.use('/api/leaderboard', createRouter({
    authenticate(req, res, next) {
      if (!req.get('x-test-user')) return res.sendStatus(401);
      req.user = { id: 's1', role: req.get('x-test-user') }; next();
    },
    service: { async list(q) { return q.page === '0' ? { invalid: true } : { entries: [] }; },
      async me(id) { assert.equal(id, 's1'); return { name: 'Student', rank: null }; } },
  }));
  await request(app).get('/api/leaderboard').expect(401);
  await request(app).get('/api/leaderboard/me').set('x-test-user', 'instructor').expect(403);
  await request(app).get('/api/leaderboard?page=0').set('x-test-user', 'student').expect(400);
  const response = await request(app).get('/api/leaderboard/me').set('x-test-user', 'student').expect(200);
  assert.deepEqual(response.body, { entry: { name: 'Student', rank: null } });
});
