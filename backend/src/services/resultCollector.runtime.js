const { getPool } = require("../config/database");
const { createSubmissionRepository } = require("../repositories/submission.repository");
const { createResultRepository } = require("../repositories/result.repository");
const { evaluationService } = require("./evaluation.service");
const { createResultCollector } = require("./resultCollector.service");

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
