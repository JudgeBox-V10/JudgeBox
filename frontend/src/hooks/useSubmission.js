import { useRef, useState } from "react";
import { submissionsApi } from "../api/submissions.js";
import { createIdempotencyKey, validateSubmission } from "../utils/validation.js";

export function useSubmission() {
  const keyRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [lastSubmissionId, setLastSubmissionId] = useState(null);

  async function submit({ problemId, sourceCode, availableProblemIds }) {
    const validationError = validateSubmission({ problemId, sourceCode, availableProblemIds });
    if (validationError) {
      setError(validationError);
      return null;
    }
    if (submitting) return null;
    setSubmitting(true);
    setError("");
    keyRef.current ||= createIdempotencyKey();
    try {
      const response = await submissionsApi.create({ problemId, sourceCode, idempotencyKey: keyRef.current });
      const submission = response?.submission;
      if (!submission || typeof submission.id !== "string" || submission.problemId !== problemId ||
          !["QUEUED", "COMPILING", "RUNNING", "COMPLETED", "FAILED"].includes(submission.status)) {
        throw new Error("The backend did not confirm a valid submission.");
      }
      setLastSubmissionId(submission.id);
      keyRef.current = null;
      return submission;
    } catch (requestError) {
      if (requestError.status === 400 || requestError.status === 409) keyRef.current = null;
      setError(requestError.message || "Submission could not be confirmed. Retry safely with the same submission request.");
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  return { submit, submitting, error, setError, lastSubmissionId };
}
