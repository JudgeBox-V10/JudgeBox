import { request } from './client.js';

function filtersPath({ management = false, status, difficulty } = {}) {
  const params = new URLSearchParams();
  if (management) params.set('view', 'manage');
  if (status) params.set('status', status);
  if (difficulty) params.set('difficulty', difficulty);
  const query = params.toString();
  return `/api/problems${query ? `?${query}` : ''}`;
}

export const problemsApi = {
  list: (filters = {}, { signal } = {}) => request(filtersPath(filters), { signal }),
  get: (id, { management = false, signal } = {}) => request(`/api/problems/${encodeURIComponent(id)}${management ? '?view=manage' : ''}`, { signal }),
  create: (data, { signal } = {}) => request('/api/problems', { method: 'POST', json: data, signal }),
  update: (id, data, { signal } = {}) => request(`/api/problems/${encodeURIComponent(id)}`, { method: 'PATCH', json: data, signal }),
  changeStatus: (id, status, { signal } = {}) => request(`/api/problems/${encodeURIComponent(id)}/status`, { method: 'PATCH', json: { status }, signal }),
};
