const { validateCreateProblem, validateUpdateProblem, validateProblemStatus, DIFFICULTIES, STATUSES } = require('../validators/problem.validator');
const { slugBase } = require('../repositories/problem.repository');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class ProblemError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = 'ProblemError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function validationError(parsed) {
  return new ProblemError(400, 'INVALID_INPUT', 'Check the submitted problem fields.', parsed.error.issues.map((issue) => ({
    field: issue.path.join('.'), message: issue.message,
  })));
}

function requireId(id) {
  if (!UUID.test(id || '')) throw new ProblemError(400, 'INVALID_PROBLEM_ID', 'Problem ID must be a valid UUID.');
}

function createProblemService(repository) {
  return {
    async create(body, creatorId) {
      const parsed = validateCreateProblem(body);
      if (!parsed.success) throw validationError(parsed);
      return repository.create(parsed.data, creatorId);
    },
    async list({ creatorId, management = false, status, difficulty } = {}) {
      if (status && !STATUSES.includes(status)) throw new ProblemError(400, 'INVALID_STATUS', 'Status filter is invalid.');
      if (difficulty && !DIFFICULTIES.includes(difficulty)) throw new ProblemError(400, 'INVALID_DIFFICULTY', 'Difficulty filter is invalid.');
      return repository.list({ creatorId: management ? creatorId : undefined, publishedOnly: !management, status, difficulty });
    },
    async get(id, { creatorId, management = false } = {}) {
      requireId(id);
      return repository.get(id, { creatorId: management ? creatorId : undefined, publishedOnly: !management });
    },
    async update(id, creatorId, body) {
      requireId(id);
      const parsed = validateUpdateProblem(body);
      if (!parsed.success) throw validationError(parsed);
      return repository.update(id, creatorId, parsed.data);
    },
    async changeStatus(id, creatorId, body) {
      requireId(id);
      const parsed = validateProblemStatus(body);
      if (!parsed.success) throw validationError(parsed);
      return repository.changeStatus(id, creatorId, parsed.data.status);
    },
  };
}

function mapRepositoryError(error) {
  if (error instanceof ProblemError) return error;
  if (error.code === 'ARCHIVED_PROBLEM') return new ProblemError(409, error.code, error.message);
  if (error.code === 'INCOMPLETE_PUBLISHED_PROBLEM') return new ProblemError(400, error.code, error.message);
  if (error.code === 'PUBLISH_NOT_READY') return new ProblemError(409, error.code, error.message, error.missing);
  if (error.code === 'SAMPLE_POSITION_CONFLICT') return new ProblemError(409, error.code, error.message);
  if (error.code === '23505') return new ProblemError(409, 'PROBLEM_CONFLICT', 'A problem with conflicting data already exists.');
  return null;
}

module.exports = { createProblemService, ProblemError, mapRepositoryError, UUID, slugBase, validationError };
