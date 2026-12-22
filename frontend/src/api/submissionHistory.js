import { request } from "./client.js";
export const submissionHistoryApi = {
  list: ({ page = 1, pageSize = 10, sort = "newest", verdict, signal } = {}) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
    if (verdict) params.set("verdict", verdict);
    return request(`/api/submissions?${params}`, { signal });
  },
  detail: (id, { signal } = {}) => request(`/api/submissions/${encodeURIComponent(id)}`, { signal }),
};
