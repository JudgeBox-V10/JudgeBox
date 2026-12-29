const { validateSubmission } = require("../validators/submission.validator");
function createSubmissionService({ submissionRepository, evaluationService }) {
  return {
    async submit({ userId, body, idempotencyKey }) {
      const parsed = validateSubmission(body);
      if (!parsed.success) return { validationError: parsed.error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })) };
      const created = await submissionRepository.create({ userId, problemId: parsed.data.problemId, sourceCode: parsed.data.sourceCode, idempotencyKey });
      if (created.notFound || created.notPublished || created.unsupportedLimits || created.unavailable || created.conflict) return created;
      if (!created.duplicate) setImmediate(() => evaluationService.wake?.(created.submission.id));
      return { submission: created.submission, duplicate: created.duplicate, limits: created.limits };
    },
    async getStatus(submissionId, userId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId || "")) return null;
      return submissionRepository.getOwned(submissionId, userId);
    },
  };
}
module.exports = { createSubmissionService };
