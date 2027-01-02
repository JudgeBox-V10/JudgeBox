import { request } from "./client.js";

export const authApi = {
  demoStatus: ({ signal } = {}) => request("/api/auth/demo", { signal }),
  startDemo: (role, { signal } = {}) => request("/api/auth/demo", { method: "POST", json: { role }, signal }),
  me: ({ signal } = {}) => request("/api/auth/me", { signal }),
  login: (credentials, { signal } = {}) => request("/api/auth/login", { method: "POST", json: credentials, signal }),
  register: (details, { signal } = {}) => request("/api/auth/register", { method: "POST", json: details, signal }),
  logout: ({ signal } = {}) => request("/api/auth/logout", { method: "POST", signal }),
};
