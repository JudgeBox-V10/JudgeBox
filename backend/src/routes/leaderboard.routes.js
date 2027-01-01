const express = require('express');
const { requireAuth, requireRole } = require('../auth');
const { getPool } = require('../config/database');
const { createLeaderboardRepository } = require('../repositories/leaderboard.repository');
const { createLeaderboardService } = require('../services/leaderboard.service');

function createLeaderboardRouter({ pool, authenticate, service } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args) };
  const leaderboard = service || createLeaderboardService(createLeaderboardRepository(db));
  router.use(authenticate || requireAuth(db), requireRole('student'));
  router.use((req, res, next) => req.user.demo
    ? res.status(403).json({ error: { code: 'DEMO_RANKING_DISABLED', message: 'Guest attempts are not included in the classroom leaderboard.' } }) : next());
  router.get('/',  async (req, res, next) => {
    try {
      const result = await leaderboard.list(req.query, req.user.id);
      if (result.invalid) return res.status(400).json({ error: { code: 'INVALID_PAGINATION', message: 'page must be 1–1000000 and pageSize must be 1–100.' } });
      return res.json(result);
    } catch (error) { return next(error); }
  });
  router.get('/me', async (req, res, next) => {
    try {
      const entry = await leaderboard.me(req.user.id);
      if (!entry) return res.status(404).json({ error: { code: 'STUDENT_NOT_FOUND', message: 'Student not found.' } });
      return res.json({ entry });
    } catch (error) { return next(error); }
  });
  return router;
}
module.exports = createLeaderboardRouter;
