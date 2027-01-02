const { compilerFeedback } = require("./evaluationFeedback");
const { summarizeResults } = require("./resultSummary");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function createSubmissionStatusService({ submissionRepository, resultRepository }) {
  async function ownedSubmission(submissionId, userId, options) {
    if (!UUID.test(submissionId || "")) return null;
    return submissionRepository.getOwned(submissionId, userId, options);
  }
  return {
    async getStatus(submissionId, userId) {
      const submission = await ownedSubmission(submissionId, userId);
      if (!submission) return null;
      return { id: submission.id, problemId: submission.problem_id, status: submission.status,
        verdict: submission.verdict, createdAt: submission.created_at, completedAt: submission.completed_at };
    },
    async getResult(submissionId, userId) {
      const submission = await ownedSubmission(submissionId, userId, { includeFeedback: true });
      if (!submission) return null;
      if (!["COMPLETED", "FAILED"].includes(submission.status)) {
        return { pending: true, submission: { id: submission.id, status: submission.status, verdict: submission.verdict } };
      }
      const storedResults = await resultRepository.listPublicForOwnedSubmission(submission.id, userId);
      const testResults = storedResults.map((item, index) => ({
        test: Number.isSafeInteger(item.test) && item.test > 0 ? item.test : index + 1,
        verdict: item.verdict,
        executionTimeMs: Number.isSafeInteger(item.executionTimeMs) && item.executionTimeMs >= 0 ? item.executionTimeMs : null,
        memoryBytes: Number.isSafeInteger(item.memoryBytes) && item.memoryBytes >= 0 ? item.memoryBytes : null,
        ...(Object.hasOwn(item,"cpuTimeMs") ? {cpuTimeMs:item.cpuTimeMs,exitCode:item.exitCode,terminationSignal:item.terminationSignal} : {}),
        ...(item.feedback ? {feedback:{
          input:item.feedback.input,expected:item.feedback.expected,actual:item.feedback.actual,
          inputTruncated:item.feedback.inputTruncated===true,
          expectedTruncated:item.feedback.expectedTruncated===true,
          actualTruncated:item.feedback.actualTruncated===true,
        }} : {}),
        ...(item.compilationFeedback ? {compilationFeedback:item.compilationFeedback} : {}),
        ...(typeof item.runtimeFeedback === "string" ? {
          runtimeFeedback:item.runtimeFeedback,
          runtimeFeedbackTruncated:item.runtimeFeedbackTruncated===true,
        } : {}),
      }));
      return { pending: false,
        submission: { id: submission.id, status: submission.status, verdict: submission.verdict, completedAt: submission.completed_at,
          sourceCode: submission.source_code, language: submission.language },
        compilationFeedback: submission.verdict === "CE" ? compilerFeedback(submission.compiler_feedback) : null,
        summary: summarizeResults(submission, testResults),
        testResults };
    },
  };
}
module.exports = { createSubmissionStatusService };
