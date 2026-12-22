import { request } from "./client.js";

export const authApi = {
  me: ({ signal } = {}) => request("/api/auth/me", { signal }),
  login: (credentials, { signal } = {}) => request("/api/auth/login", { method: "POST", json: credentials, signal }),
  register: (details, { signal } = {}) => request("/api/auth/register", { method: "POST", json: details, signal }),
  logout: ({ signal } = {}) => request("/api/auth/logout", { method: "POST", signal }),
};
