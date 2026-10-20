import { apiClient } from './client.js';

const appealView = row => ({ id: row.id, issueId: row.issueId, issueCode: row.issueCode,
  issueTitle: row.issueCode ? `${row.issueCode} · ${row.issueCategory || ''}`.trim() : row.issueId,
  accountId: row.accountId, reason: row.reason, content: row.content, status: row.status,
  reviewNote: row.reviewNote, createdAt: row.createdAt, evidence: row.evidence || [],
  responses: (row.responses || []).map(response => ({ ...response, evidence: response.evidence || [] })) });

async function request(path, options) {
  const result = await apiClient(`/api${path}`, options);
  return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error || 'Không tải được dữ liệu kháng cáo.' };
}

export async function loadAppeals() {
  const [appealResult, issueResult] = await Promise.all([
    request('/appeals?limit=50'), request('/appeals/issues?limit=50'),
  ]);
  if (!appealResult.ok || !issueResult.ok) return { ok: false, error: appealResult.error || issueResult.error };
  if (!Array.isArray(appealResult.data?.data) || !Array.isArray(issueResult.data?.data)) return { ok: false, error: 'API trả về dữ liệu kháng cáo không hợp lệ.' };
  return { ok: true, appeals: appealResult.data.data.map(appealView),
    issues: issueResult.data.data.map(issue => ({ ...issue, title: `${issue.code} · ${issue.category}` })), meta: appealResult.data.meta };
}

export function createAppeal(input) {
  return request('/appeals', { method: 'POST', body: {
    operationId: crypto.randomUUID(), issueId: input.issueId, reason: input.reason,
    content: input.content, truthful: input.truthful,
    evidence: input.evidence.filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description })),
  } });
}

export function respondToAppeal(id, input) {
  return request(`/appeals/${encodeURIComponent(id)}/responses`, { method: 'POST', body: {
    operationId: crypto.randomUUID(), content: input.content, truthful: input.truthful,
    evidence: input.evidence.filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description })),
  } });
}
