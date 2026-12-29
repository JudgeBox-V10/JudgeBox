import { useEffect, useState } from "react";
import { submissionsApi } from "../api/submissions.js";
import { UUID_PATTERN } from "../utils/validation.js";

const TERMINAL = new Set(["COMPLETED", "FAILED"]);
const VALID_STATUS = new Set(["QUEUED", "COMPILING", "RUNNING", "COMPLETED", "FAILED"]);
const configuredInterval = Number(import.meta.env.VITE_STATUS_POLL_INTERVAL_MS);
const DEFAULT_INTERVAL_MS = Number.isFinite(configuredInterval) && configuredInterval > 0 ? configuredInterval : 2500;

export function useSubmissionPolling(id, intervalMs = DEFAULT_INTERVAL_MS) {
  intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : DEFAULT_INTERVAL_MS;
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    let active = true;
    let timer = null;
    let controller = null;
    let retries = 0;
    const stop = () => {
      active = false;
      if (timer) clearTimeout(timer);
      controller?.abort();
    };

    if (!UUID_PATTERN.test(id || "")) {
      setStatus(null);
      setResult(null);
      setError("That submission ID is not valid.");
      setLoading(false);
      setPolling(false);
      return stop;
    }

    async function poll() {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await submissionsApi.status(id, { signal: controller.signal });
        const submission = response?.submission;
        if (!submission || !VALID_STATUS.has(submission.status) || typeof submission.id !== "string" || submission.id.toLowerCase() !== id.toLowerCase()) throw new Error("The backend returned an invalid submission status.");
        if (!active) return;
        setStatus(submission);
        setError("");
        setLoading(false);
        retries = 0;
        if (TERMINAL.has(submission.status)) {
          setPolling(false);
          await loadResult();
          return;
        }
        setPolling(true);
        timer = setTimeout(poll, intervalMs);
      } catch (requestError) {
        if (!active || requestError.name === "AbortError") return;
        setLoading(false);
        if ([401, 403, 404].includes(requestError.status)) {
          setPolling(false);
          setError(requestError.status === 401 ? "Your session expired. Sign in again to view this submission." :
            requestError.status === 403 ? "You do not have access to this submission." : "Submission not found.");
          return;
        }
        retries += 1;
        setError(retries > 3 ? "JudgeBox could not refresh this submission. Try reloading the page." : "Connection interrupted. Retrying shortly…");
        if (retries <= 3) {
          setPolling(true);
          timer = setTimeout(poll, intervalMs * retries);
        } else setPolling(false);
      }
    }

    let resultRetries = 0;
    async function loadResult() {
      controller = new AbortController();
      try {
        const response = await submissionsApi.result(id, { signal: controller.signal });
        if (!active) return;
        const publicResult = response?.result;
        if (!publicResult || typeof publicResult.pending !== "boolean") throw new Error("The backend returned an invalid evaluation result.");
        setResult(publicResult);
        if (publicResult.pending && resultRetries < 3) {
          resultRetries += 1;
          setPolling(true);
          setError("The final result is still being prepared.");
          timer = setTimeout(loadResult, intervalMs);
        } else {
          setPolling(false);
          setError(publicResult.pending ? "The final result is still being prepared. Reload shortly to check again." : "");
        }
      } catch (requestError) {
        if (!active || requestError.name === "AbortError") return;
        setPolling(false);
        setError([401, 403, 404].includes(requestError.status)
          ? requestError.status === 401 ? "Your session expired. Sign in again to view this result." : requestError.status === 403 ? "You do not have access to this result." : "Submission not found."
          : "The submission finished, but its result could not be loaded. Try reloading the page.");
      } finally {
        if (active) setLoading(false);
      }
    }

    setLoading(true);
    setError("");
    setStatus(null);
    setResult(null);
    setPolling(true);
    poll();
    return stop;
  }, [id, intervalMs]);

  return { status, result, error, loading, polling };
}
