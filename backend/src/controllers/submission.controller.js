function createSubmissionController({ submissionService }) {
  return {
    create: async (req, res) => {
      const key = req.get("Idempotency-Key") || null;
      if (key && (key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key))) return res.status(400).json({ error: { code: "INVALID_IDEMPOTENCY_KEY", message: "Idempotency-Key is invalid." } });
      const outcome = await submissionService.submit({ userId: req.user.id, body: req.body, idempotencyKey: key });
      if (outcome.validationError) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "Check the submitted fields.", fields: outcome.validationError } });
      if (outcome.notFound) return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "The requested problem does not exist." } });
      if (outcome.notPublished) return res.status(409).json({ error: { code: "PROBLEM_NOT_PUBLISHED", message: "Submissions are accepted only for published problems." } });
      if (outcome.unsupportedLimits) return res.status(409).json({ error: { code: "UNSUPPORTED_PROBLEM_LIMITS", message: "The problem execution limits are not supported." } });
      if (outcome.unavailable) return res.status(409).json({ error: { code: "PROBLEM_NOT_AVAILABLE", message: "Problem is not available for evaluation." } });
      if (outcome.conflict) return res.status(409).json({ error: { code: "IDEMPOTENCY_CONFLICT", message: "This key was used for a different problem." } });
      return res.status(outcome.duplicate ? 200 : 202).json({ submission: {
        id: outcome.submission.id, problemId: outcome.submission.problem_id, status: outcome.submission.status,
        verdict: outcome.submission.verdict, createdAt: outcome.submission.created_at,
      }, duplicate: outcome.duplicate });
    },
    status: async (req, res) => {
      const submission = await submissionService.getStatus(req.params.id, req.user.id);
      if (!submission) return res.status(404).json({ error: { code: "SUBMISSION_NOT_FOUND", message: "Submission not found." } });
      return res.json({ submission: { id: submission.id, problemId: submission.problem_id, status: submission.status,
        verdict: submission.verdict, createdAt: submission.created_at, completedAt: submission.completed_at } });
    },
  };
}
module.exports = { createSubmissionController };
