import { apiClient } from './client.js';

const base = '/api/renewal-proposals';

export function listClassRenewals(signal) {
  return apiClient(base, { signal, cache: 'no-store' });
}

export function readClassRenewal(id, signal) {
  return apiClient(`${base}/${encodeURIComponent(id)}`, { signal, cache: 'no-store' });
}

export function createClassRenewal(requestId, body) {
  return apiClient(`/api/requests/${encodeURIComponent(requestId)}/renewal-proposals`, { method: 'POST', body });
}

export function acceptClassRenewal(id, body) {
  return apiClient(`${base}/${encodeURIComponent(id)}/accept`, { method: 'POST', body });
}
