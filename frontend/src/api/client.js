const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_FAILED', fields = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export async function request(path, options = {}) {
  const { json, headers = {}, ...fetchOptions } = options;
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...fetchOptions,
      credentials: 'include',
      headers: { Accept: 'application/json', ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('JudgeBox could not reach the backend. Check your connection and try again.', { code: 'NETWORK_ERROR' });
  }
  let data = null;
  try { if (response.status !== 204) data = await response.json(); }
  catch { if (response.ok) throw new ApiError('The backend returned an unreadable response.', { status: response.status, code: 'INVALID_RESPONSE' }); }
  if (!response.ok) {
    const error = data?.error;
    const message = response.status >= 500 ? 'JudgeBox is temporarily unavailable. Please try again.'
      : (typeof error?.message === 'string' ? error.message : typeof data?.message === 'string' ? data.message : 'The request could not be completed.');
    throw new ApiError(message, { status: response.status, code: error?.code || 'REQUEST_FAILED', fields: error?.fields || null });
  }
  return data;
}
