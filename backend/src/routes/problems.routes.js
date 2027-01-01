const express = require('express');
const { requireAuth, requireRole } = require('../auth');
const { getPool } = require('../config/database');
const { createProblemService } = require('../services/problem.service');
const { createProblemController } = require('../controllers/problem.controller');

function createProblemsRouter({ pool, service, authenticate } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
  let controller;
  function getController() {
    if (!controller) {
      if (service) controller = createProblemController(service);
      else {
        const { createProblemRepository } = require('../repositories/problem.repository');
        controller = createProblemController(createProblemService(createProblemRepository(db)));
      }
    }
    return controller;
  }
  const auth = authenticate || requireAuth(db);
  const instructor = [auth, requireRole('instructor')];

  function demoView(req, res, next) {
    return auth(req, res, error => {
      if (error) return next(error);
      if (!req.user.demo || req.user.role !== "student") return res.status(403).json({ error: { code: "DEMO_REQUIRED", message: "A guest student session is required." } });
      req.problemDemo = true;
      return next();
    });
  }
  router.post('/', ...instructor, (req, res, next) => getController().create(req, res, next));
  router.get('/', (req, res, next) => {
    if (req.query.view === 'demo') return demoView(req, res, error => error ? next(error) : getController().list(req, res, next));
    if (req.query.view !== undefined && req.query.view !== 'manage') {
      return res.status(400).json({ error: { code: 'INVALID_VIEW', message: 'View must be manage or demo when supplied.' } });
    }
    if (req.query.view === 'manage') {
      req.problemManagement = true;
      return instructor[0](req, res, (error) => error ? next(error) : instructor[1](req, res, (roleError) => roleError ? next(roleError) : getController().list(req, res, next)));
    }
    return getController().list(req, res, next);
  });
  router.get('/:id', (req, res, next) => {
    if (req.query.view === undefined) return getController().get(req, res, next);
    if (req.query.view === 'demo') return demoView(req, res, error => error ? next(error) : getController().get(req, res, next));
    if (req.query.view !== 'manage') return res.status(400).json({ error: { code: 'INVALID_VIEW', message: 'View must be manage or demo when supplied.' } });
    req.problemManagement = true;
    return instructor[0](req, res, (error) => error ? next(error) : instructor[1](req, res, (roleError) => roleError ? next(roleError) : getController().get(req, res, next)));
  });
  router.patch('/:id/status', ...instructor, (req, res, next) => getController().changeStatus(req, res, next));
  router.patch('/:id', ...instructor, (req, res, next) => getController().update(req, res, next));
  return router;
}

module.exports = createProblemsRouter;
