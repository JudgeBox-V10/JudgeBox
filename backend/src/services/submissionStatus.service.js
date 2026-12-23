const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function createSubmissionStatusService({ submissionRepository, resultRepository }) {
  async function ownedSubmission(submissionId, userId) {
    if (!UUID.test(submissionId || "")) return null;
    return submissionRepository.getOwned(submissionId, userId);
  }
  return {
    async getStatus(submissionId, userId) {
      const submission = await ownedSubmission(submissionId, userId);
      if (!submission) return null;
      return { id: submission.id, problemId: submission.problem_id, status: submission.status,
        verdict: submission.verdict, createdAt: submission.created_at, completedAt: submission.completed_at };
    },
    async getResult(submissionId, userId) {
      const submission = await ownedSubmission(submissionId, userId);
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
      }));
      const executionTimes = testResults.map(item => item.executionTimeMs).filter(Number.isSafeInteger);
      const memoryValues = testResults.map(item => item.memoryBytes).filter(Number.isSafeInteger);
      return { pending: false,
        submission: { id: submission.id, status: submission.status, verdict: submission.verdict, completedAt: submission.completed_at },
        summary: { totalTests: Number.isInteger(submission.passed_test_count) && Number.isInteger(submission.failed_test_count)
            ? submission.passed_test_count + submission.failed_test_count : testResults.length,
          passedTests: Number.isInteger(submission.passed_test_count) ? submission.passed_test_count : testResults.filter(item => item.verdict === "AC").length,
          failedTests: Number.isInteger(submission.failed_test_count) ? submission.failed_test_count : testResults.filter(item => item.verdict !== "AC").length,
          maxExecutionTimeMs: executionTimes.length ? Math.max(...executionTimes) : null,
          maxMemoryBytes: memoryValues.length ? Math.max(...memoryValues) : null },
        testResults };
    },
  };
}
module.exports = { createSubmissionStatusService };
