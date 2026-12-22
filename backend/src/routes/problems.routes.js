const express = require('express');
const { requireAuth, requireRole } = require('../auth');
const { getPool } = require('../config/database');
const { createProblemRepository } = require('../repositories/problem.repository');
const { createProblemService } = require('../services/problem.service');
const { createProblemController } = require('../controllers/problem.controller');

function createProblemsRouter({ pool, service, authenticate } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
  const problemService = service || createProblemService(createProblemRepository(db));
  const controller = createProblemController(problemService);
  const auth = authenticate || requireAuth(db);
  const instructor = [auth, requireRole('instructor')];

  router.post('/', ...instructor, controller.create);
  router.get('/', (req, res, next) => {
    if (req.query.view !== undefined && req.query.view !== 'manage') {
      return res.status(400).json({ error: { code: 'INVALID_VIEW', message: 'View must be manage when supplied.' } });
    }
    if (req.query.view === 'manage') {
      req.problemManagement = true;
      return instructor[0](req, res, (error) => error ? next(error) : instructor[1](req, res, (roleError) => roleError ? next(roleError) : controller.list(req, res, next)));
    }
    return controller.list(req, res, next);
  });
  router.get('/:id', (req, res, next) => {
    if (req.query.view === undefined) return controller.get(req, res, next);
    if (req.query.view !== 'manage') return res.status(400).json({ error: { code: 'INVALID_VIEW', message: 'View must be manage when supplied.' } });
    req.problemManagement = true;
    return instructor[0](req, res, (error) => error ? next(error) : instructor[1](req, res, (roleError) => roleError ? next(roleError) : controller.get(req, res, next)));
  });
  router.patch('/:id/status', ...instructor, controller.changeStatus);
  router.patch('/:id', ...instructor, controller.update);
  return router;
}

module.exports = createProblemsRouter;
