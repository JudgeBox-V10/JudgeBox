import { request } from "./client.js";

export const instructorApi = {
  loadStarters: () => request("/api/instructor/starter-problems", { method: "POST" }),
  submissions: ({ problemId, verdict, status, student, page = 1, signal } = {}) => {
    const query = new URLSearchParams({ page: String(page) });
    if (problemId) query.set("problemId", problemId);
    if (verdict) query.set("verdict", verdict);
    if (status) query.set("status", status);
    if (student?.trim()) query.set("student", student.trim());
    return request(`/api/instructor/submissions?${query}`, { signal });
  },
  detail: (id, { signal } = {}) => request(`/api/instructor/submissions/${encodeURIComponent(id)}`, { signal }),
};
