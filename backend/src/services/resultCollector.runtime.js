const env = require("../config/env");
const { getPool } = require("../config/database");
const { createSubmissionRepository } = require("../repositories/submission.repository");
const { createResultRepository } = require("../repositories/result.repository");
const { evaluationService, configureEvaluationService } = require("./evaluation.service");
const { evaluationService: daemonEvaluationService } = require("./judge.service");
const { createResultCollector } = require("./resultCollector.service");

// Configure the concrete daemon socket adapter when a judge socket is configured.
if (daemonEvaluationService) configureEvaluationService(daemonEvaluationService);

let collector;
function getResultCollector() {
  if (!collector) {
    const pool = { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
    collector = createResultCollector({
      submissionRepository: createSubmissionRepository(pool),
      resultRepository: createResultRepository(pool),
      evaluationService,
      intervalMs: env.resultCollectorIntervalMs,
      batchSize: env.resultCollectorBatchSize,
      concurrency: env.resultCollectorConcurrency,
    });
  }
  return collector;
}
module.exports = { getResultCollector };
