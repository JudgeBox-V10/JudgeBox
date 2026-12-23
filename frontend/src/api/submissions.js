import { request } from "./client.js";

export const submissionsApi = {
  create: ({ problemId, sourceCode, idempotencyKey, signal }) => request("/api/submissions", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    json: { problemId, language: "cpp", sourceCode },
    signal,
  }),
  status: (id, { signal } = {}) => request(`/api/submissions/${encodeURIComponent(id)}/status`, { signal }),
  result: (id, { signal } = {}) => request(`/api/submissions/${encodeURIComponent(id)}/result`, { signal }),
};
