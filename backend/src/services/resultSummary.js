// Both student result APIs use identical aggregate counts. Per-case metrics
// remain public-only; historical rows without stored counts use visible results.
function summarizeResults(submission, testResults) {
  const hasCounts = Number.isInteger(submission.passed_test_count) && Number.isInteger(submission.failed_test_count);
  const passedTests = hasCounts ? submission.passed_test_count : testResults.filter(item => item.verdict === "AC").length;
  const failedTests = hasCounts ? submission.failed_test_count : testResults.length - passedTests;
  const times = testResults.map(item => item.executionTimeMs).filter(Number.isSafeInteger);
  const memory = testResults.map(item => item.memoryBytes).filter(Number.isSafeInteger);
  return { totalTests: passedTests + failedTests, passedTests, failedTests,
    maxExecutionTimeMs: times.length ? Math.max(...times) : null,
    maxMemoryBytes: memory.length ? Math.max(...memory) : null };
}
module.exports = { summarizeResults };
