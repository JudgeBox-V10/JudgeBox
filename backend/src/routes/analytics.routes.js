const express = require('express');
const { requireAuth, requireRole } = require('../auth');
const { getPool } = require('../config/database');
const { createAnalyticsController } = require('../controllers/analytics.controller');
const { createAnalyticsRepository } = require('../repositories/analytics.repository');
const { createAnalyticsService } = require('../services/analytics.service');

function createAnalyticsRouter({ pool, authenticate, service, JWT_SECRET = process.env.JWT_SECRET } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args) };
  const analyticsService = service || createAnalyticsService(createAnalyticsRepository(db));
  const controller = createAnalyticsController({ service: analyticsService });
  router.use(authenticate || requireAuth(db, JWT_SECRET), requireRole('instructor'));
  for (const name of ['overview', 'verdicts', 'activity', 'students', 'problems', 'execution']) {
    router.get(`/${name}`, controller[name]);
  }
  return router;
}

module.exports = createAnalyticsRouter;
