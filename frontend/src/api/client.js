const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, { status = 0, code = "REQUEST_FAILED", fields = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function apiUrl(path) {
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function request(path, options = {}) {
  const { json, headers = {}, ...fetchOptions } = options;
  const requestHeaders = { Accept: "application/json", ...headers };
  if (json !== undefined) requestHeaders["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(apiUrl(path), {
      ...fetchOptions,
      credentials: "include",
      headers: requestHeaders,
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted || error?.name === "AbortError") throw error;
    throw new ApiError("JudgeBox could not reach the backend. Check your connection and try again.", { code: "NETWORK_ERROR" });
  }

  let data = null;
  if (response.status !== 204) {
    try { data = await response.json(); } catch (error) {
      if (options.signal?.aborted || error?.name === "AbortError") throw error;
      if (response.ok) throw new ApiError("The backend returned an unreadable response.", { status: response.status, code: "INVALID_RESPONSE" });
    }
  }
  if (!response.ok) {
    // A protected API returning 401 means the current cookie session expired.
    // Sign-in/register failures must not trigger this notification.
    if (response.status === 401 && !path.startsWith("/api/auth/") && typeof window !== "undefined") {
      window.dispatchEvent(new Event("judgebox:session-expired"));
    }
    const serverCode = typeof data?.error?.code === "string" ? data.error.code : "REQUEST_FAILED";
    const serverMessage = typeof data?.error?.message === "string" && data.error.message.length <= 400 ? data.error.message : typeof data?.message === "string" && data.message.length <= 400 ? data.message : "";
    const message = response.status >= 500
      ? "JudgeBox is temporarily unavailable. Please try again."
      : serverMessage || "The request could not be completed.";
    throw new ApiError(message, { status: response.status, code: serverCode, fields: data?.error?.fields ?? null });
  }
  return data;
}
