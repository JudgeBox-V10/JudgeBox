// TECH-29 provides the concrete Unix-domain-socket adapter. Resolve it lazily so
// unit tests can inject a fake implementation and this branch can be tested
// independently before TECH-29 is integrated into develop.
let override = null;

function configureEvaluationService(service) {
  if (!service || typeof service.submitEvaluation !== "function" || typeof service.getEvaluationResult !== "function") {
    throw new TypeError("Evaluation service must implement submitEvaluation and getEvaluationResult.");
  }
  override = service;
}

function getImplementation() {
  if (override) return override;
  try {
    const { evaluationService } = require("./judge.service");
    if (evaluationService) return evaluationService;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
  }
  const error = new Error("Judge evaluation service is not configured. Set JUDGE_SOCKET_PATH and integrate TECH-29.");
  error.code = "EVALUATION_SERVICE_UNAVAILABLE";
  throw error;
}

const evaluationService = {
  wake() {},
  async submitEvaluation(payload) {
    const implementation = getImplementation();
    return implementation.submitEvaluation(payload);
  },
  async getEvaluationResult(id, trustedTestCases) {
    const implementation = getImplementation();
    return implementation.getEvaluationResult(id, trustedTestCases);
  },
};

module.exports = { evaluationService, configureEvaluationService };
