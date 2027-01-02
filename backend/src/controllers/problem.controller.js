const { mapRepositoryError } = require('../services/problem.service');

function createProblemController(service) {
  async function execute(operation, req, res, next, status = 200) {
    try {
      const data = await operation();
      if (data === null || data?.problem === null) {
        return res.status(404).json({ error: { code: 'PROBLEM_NOT_FOUND', message: 'Problem not found.' } });
      }
      return res.status(status).json(data);
    } catch (error) {
      const known = mapRepositoryError(error);
      if (known) return res.status(known.status).json({ error: { code: known.code, message: known.message, ...(known.fields ? { fields: known.fields } : {}) } });
      return next(error);
    }
  }
  return {
    create: (req, res, next) => execute(async () => ({ problem: await service.create(req.body, req.user.id) }), req, res, next, 201),
    list: (req, res, next) => execute(async () => ({ problems: await service.list({
      creatorId: req.user?.id, management: req.problemManagement, demoOnly: req.problemDemo, status: req.query.status, difficulty: req.query.difficulty,
    }) }), req, res, next),
    get: (req, res, next) => execute(async () => ({ problem: await service.get(req.params.id, { creatorId: req.user?.id, management: req.problemManagement, demoOnly: req.problemDemo }) }), req, res, next),
    update: (req, res, next) => execute(async () => ({ problem: await service.update(req.params.id, req.user.id, req.body) }), req, res, next),
    changeStatus: (req, res, next) => execute(async () => service.changeStatus(req.params.id, req.user.id, req.body), req, res, next),
  };
}
module.exports = { createProblemController };
