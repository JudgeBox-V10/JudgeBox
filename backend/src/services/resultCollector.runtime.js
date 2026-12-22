const { getPool } = require("../config/database");
const { createSubmissionRepository } = require("../repositories/submission.repository");
const { createResultRepository } = require("../repositories/result.repository");
const { evaluationService, configureEvaluationService } = require("./evaluation.service");
const { evaluationService: daemonEvaluationService } = require("./judge.service");
const { createResultCollector } = require("./resultCollector.service");

// The concrete TECH-29 socket adapter is supplied by the stacked dependency branch.
if (daemonEvaluationService) configureEvaluationService(daemonEvaluationService);

let collector;
function getResultCollector() {
  if (!collector) {
    const pool = { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
    collector = createResultCollector({
      submissionRepository: createSubmissionRepository(pool),
      resultRepository: createResultRepository(pool),
      evaluationService,
      intervalMs: Number(process.env.RESULT_COLLECTOR_INTERVAL_MS || 2000),
      batchSize: Number(process.env.RESULT_COLLECTOR_BATCH_SIZE || 10),
      concurrency: Number(process.env.RESULT_COLLECTOR_CONCURRENCY || 2),
    });
  }
  return collector;
}
module.exports = { getResultCollector };
