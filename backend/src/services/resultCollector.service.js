const TERMINAL = new Set(["COMPLETED", "FAILED"]);
function createResultCollector({ submissionRepository, resultRepository, evaluationService, intervalMs = 2000, batchSize = 10, concurrency = 2, logger = console }) {
  if (!Number.isInteger(intervalMs) || intervalMs < 100 || intervalMs > 60000) throw new Error("intervalMs must be between 100 and 60000.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) throw new Error("batchSize must be between 1 and 100.");
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) throw new Error("concurrency must be between 1 and 10.");
  let timer = null, running = false, stopped = true;
  const inFlight = new Set();
  async function processSubmission(job) {
    if (inFlight.has(job.id) || TERMINAL.has(job.status)) return;
    inFlight.add(job.id);
    try {
      // Always reload trusted cases so result IDs can be reconstructed after a backend restart.
      const cases = await submissionRepository.getTrustedTestCases(job.id);
      if (!cases.length) { await submissionRepository.updateStatus(job.id, "FAILED"); return; }
      const trustedCases = cases.map(testCase => ({
        testCaseId: testCase.id, input: testCase.input, expectedOutput: testCase.expected_output,
      }));
      if (!job.daemon_accepted_at) {
        await evaluationService.submitEvaluation({
          submissionId: job.id, sourceCode: job.source_code, language: job.language, testCases: trustedCases,
          ...((job.evaluation_time_limit_ms && job.evaluation_memory_limit_bytes) ? { limits: {
            wall_time_ms: Number(job.evaluation_time_limit_ms),
            cpu_time_seconds: Math.ceil(Number(job.evaluation_time_limit_ms) / 1000),
            memory_mib: Number(job.evaluation_memory_limit_bytes) / 1048576,
          } } : {}),
        });
        await submissionRepository.markDaemonAccepted(job.id);
      }
      const result = await evaluationService.getEvaluationResult(job.id, trustedCases);
      if (!result) return;
      if (["QUEUED", "COMPILING", "RUNNING"].includes(result.status)) {
        if (result.status !== job.status) await submissionRepository.updateStatus(job.id, result.status);
        return;
      }
      if (result.status === "FAILED" && !result.verdict) {
        await submissionRepository.updateStatus(job.id, "FAILED");
        return;
      }
      if (result.status === "COMPLETED" || result.verdict) await resultRepository.persistFinal(job.id, job.problem_id, result);
    } catch (error) {
      logger.error?.("Submission result collection failed", { submissionId: job.id, code: error.code || error.name });
      if (["INVALID_DAEMON_RESPONSE", "INVALID_TEST_CASE_MAPPING"].includes(error.code) || error instanceof TypeError) {
        await submissionRepository.updateStatus(job.id, "FAILED");
      }
    } finally { inFlight.delete(job.id); }
  }
  async function poll() {
    if (running || stopped) return;
    running = true;
    try {
      const jobs = await submissionRepository.findPending(batchSize);
      let index = 0;
      await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
        while (index < jobs.length) await processSubmission(jobs[index++]);
      }));
    } catch (error) { logger.error?.("Result collector poll failed", { code: error.code || error.name }); }
    finally { running = false; }
  }
  return {
    wake() { if (!stopped) void poll(); },
    start() { if (!stopped) return; stopped = false; void poll(); timer = setInterval(() => void poll(), intervalMs); timer.unref?.(); },
    async stop() { stopped = true; if (timer) clearInterval(timer); timer = null; while (running) await new Promise(resolve => setTimeout(resolve, 10)); },
  };
}
module.exports = { createResultCollector };
