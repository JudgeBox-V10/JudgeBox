import { request } from "./client.js";

export const problemsApi = {
  list: ({ signal } = {}) => request("/api/problems", { signal }),
};
