import { request } from "./client.js";

const FILTER_KEYS = ["studentId", "problemId", "verdict", "from", "to"];

function analyticsPath(endpoint, filters = {}, { pagination = false } = {}) {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (typeof value === "string" && value.trim()) params.set(key, value.trim());
  }
  if (pagination) {
    params.set("page", String(filters.page ?? 1));
    params.set("pageSize", String(filters.pageSize ?? 20));
  }
  const query = params.toString();
  return `/api/analytics/${endpoint}${query ? `?${query}` : ""}`;
}

export const analyticsApi = {
  getOverview: (filters = {}, { signal } = {}) => request(analyticsPath("overview", filters), { signal }),
  getVerdicts: (filters = {}, { signal } = {}) => request(analyticsPath("verdicts", filters), { signal }),
  getActivity: (filters = {}, { signal } = {}) => request(analyticsPath("activity", filters), { signal }),
  getStudents: (filters = {}, { signal } = {}) => request(analyticsPath("students", filters, { pagination: true }), { signal }),
  getProblems: (filters = {}, { signal } = {}) => request(analyticsPath("problems", filters), { signal }),
  getExecution: (filters = {}, { signal } = {}) => request(analyticsPath("execution", filters), { signal }),
};

export { analyticsPath };
