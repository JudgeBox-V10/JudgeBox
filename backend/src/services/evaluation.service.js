// TECH-29 supplies the concrete Unix-domain-socket implementation.
let implementation = null;
function configureEvaluationService(service) {
  if (!service || typeof service.submitEvaluation !== "function" || typeof service.getEvaluationResult !== "function") {
    throw new TypeError("Evaluation service must implement submitEvaluation and getEvaluationResult.");
  }
  implementation = service;
}
function unavailable() {
  const error = new Error("Judge evaluation service is not configured.");
  error.code = "EVALUATION_SERVICE_UNAVAILABLE";
  return error;
}
const evaluationService = {
  wake() {},
  async submitEvaluation(payload) { if (!implementation) throw unavailable(); return implementation.submitEvaluation(payload); },
  async getEvaluationResult(id, testCases) { if (!implementation) throw unavailable(); return implementation.getEvaluationResult(id, testCases); },
};
module.exports = { evaluationService, configureEvaluationService };
