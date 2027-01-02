function createSubmissionStatusController({ submissionStatusService }) {
  function notFound(res) { return res.status(404).json({ error: { code: "SUBMISSION_NOT_FOUND", message: "Submission not found." } }); }
  return {
    status: async (req, res, next) => {
      try {
        const submission = await submissionStatusService.getStatus(req.params.id, req.user.id);
        if (!submission) return notFound(res);
        return res.json({ submission });
      } catch (error) { return next(error); }
    },
    result: async (req, res, next) => {
      try {
        const result = await submissionStatusService.getResult(req.params.id, req.user.id);
        if (!result) return notFound(res);
        return res.json({ result });
      } catch (error) { return next(error); }
    },
  };
}
module.exports = { createSubmissionStatusController };
