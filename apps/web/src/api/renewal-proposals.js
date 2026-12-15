import { apiClient } from './client.js';

const base = '/api/renewal-proposals';

export function learnerRenewalClassHref(lesson) {
  if (!lesson?.requestId) return null;
  const target = lesson.classPostId || lesson.requestId;
  const source = lesson.classPostId ? '' : '?source=request';
  return `/learner/classes/${encodeURIComponent(target)}${source}`;
}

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

export function rejectClassRenewal(id, body) {
  const payload = body && typeof body === 'object' ? { operationId: body.operationId } : body;
  return apiClient(`${base}/${encodeURIComponent(id)}/reject`, { method: 'POST', body: payload });
}

export function isStaleRenewalError(result) {
  if (!result || result.ok) return false;
  if ([404, 409, 410].includes(result.status)) return true;
  return result.code === 'RENEWAL_EXPIRED' || result.code === 'RENEWAL_OPERATION_CONFLICT';
}

export function isExpectedRenewalDecision(result, proposalId, expectedStatus) {
  return Boolean(
    result?.ok
    && result.data
    && typeof result.data === 'object'
    && result.data.proposalId === proposalId
    && result.data.status === expectedStatus
  );
}
