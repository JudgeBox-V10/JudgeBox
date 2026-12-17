const API = import.meta.env.VITE_API_URL || "";
async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, { credentials: "include", ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers } });
  } catch { throw new Error("Cannot reach JudgeBox. Check your connection and try again."); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error?.message || "The request could not be completed.");
    error.status = response.status;
    error.code = data.error?.code;
    throw error;
  }
  return data;
}
export const authApi = {
  me: () => request("/api/auth/me"),
  login: credentials => request("/api/auth/login", { method: "POST", body: JSON.stringify(credentials) }),
  register: details => request("/api/auth/register", { method: "POST", body: JSON.stringify(details) }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
};
export const submissionApi = {
  status: id => request(`/api/submissions/${encodeURIComponent(id)}/status`),
  result: id => request(`/api/submissions/${encodeURIComponent(id)}/result`),
};
