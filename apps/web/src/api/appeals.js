import { apiClient } from './client.js';

const appealView = row => ({
  id: row.id,
  issueId: row.issueId,
  issueCode: row.issueCode,
  issueTitle: row.issueCode ? `${row.issueCode} · ${row.issueCategory || ''}`.trim() : row.issueId,
  accountId: row.accountId,
  reason: row.reason,
  content: row.content,
  status: row.status,
  reviewNote: row.reviewNote,
  reviewedAt: row.reviewedAt,
  createdAt: row.createdAt,
  evidence: row.evidence || [],
  responses: (row.responses || []).map(response => ({ ...response, evidence: response.evidence || [] })),
});

async function request(path, options) {
  const result = await apiClient(`/api${path}`, options);
  return result.ok ? { ok: true, data: result.data } : { ok: false, status: result.status, code: result.code, requestId: result.requestId, error: result.error || 'Không tải được dữ liệu kháng cáo.' };
}

export async function loadAppeals(lessonId) {
  const [appealResult, issueResult] = await Promise.all([
    request('/appeals?limit=50'),
    request(`/appeals/issues?limit=50${lessonId ? `&lessonId=${encodeURIComponent(lessonId)}` : ''}`),
  ]);
  if (!appealResult.ok || !issueResult.ok) return { ok: false, error: appealResult.error || issueResult.error };
  if (!Array.isArray(appealResult.data?.data) || !Array.isArray(issueResult.data?.data)) {
    return { ok: false, error: 'API trả về dữ liệu kháng cáo không hợp lệ.' };
  }
  return {
    ok: true,
    appeals: appealResult.data.data.map(appealView),
    issues: issueResult.data.data.map(issue => ({ ...issue, title: issue.code ? `${issue.code} · ${issue.category}` : 'Sự cố buổi học' })),
    meta: appealResult.data.meta,
  };
}

export function fetchAppealDetail(id) {
  return request(`/appeals/${encodeURIComponent(id)}`);
}

export function createAppeal(input) {
  return request('/appeals', {
    method: 'POST',
    body: {
      operationId: input.operationId || crypto.randomUUID(),
      issueId: input.issueId,
      reason: input.reason,
      content: input.content,
      truthful: input.truthful,
      ...(input.kind ? { kind: input.kind, expectedRevision: input.expectedRevision,
        ...(input.subjectRole ? { subjectRole: input.subjectRole } : {}),
        ...(input.sourceId ? { sourceId: input.sourceId } : {}), evidenceIds: [] } : {}),
      evidence: (input.evidence || []).filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description })),
    },
  });
}

export function respondToAppeal(id, input) {
  return request(`/appeals/${encodeURIComponent(id)}/responses`, {
    method: 'POST',
    body: {
      operationId: input.operationId || crypto.randomUUID(),
      content: input.content,
      truthful: input.truthful,
      evidence: (input.evidence || []).filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description })),
    },
  });
}

export async function loadAttendanceAppealTargets() {
  const lessonsResult = await request('/lessons?limit=50');
  if (!lessonsResult.ok) return { ok: false, error: lessonsResult.error };
  const rows = Array.isArray(lessonsResult.data?.data) ? lessonsResult.data.data : [];
  const targets = await Promise.all(rows.map(async lesson => {
    const [completionRes, noShowRes] = await Promise.all([
      request(`/lessons/${encodeURIComponent(lesson.id)}/completion`),
      request(`/lessons/${encodeURIComponent(lesson.id)}/no-show`),
    ]);
    const events = completionRes.ok ? (completionRes.data?.attendance?.events || []) : [];
    const noShowDecisions = noShowRes.ok ? (noShowRes.data?.decisions || []) : [];
    const noShowAppeals = noShowRes.ok ? (noShowRes.data?.appeals || []) : [];
    return {
      lessonId: lesson.id,
      subject: lesson.learning_title_snapshot || lesson.subjects?.name || lesson.disciplines?.name || 'Buổi học',
      startsAt: lesson.starts_at,
      endsAt: lesson.ends_at,
      format: lesson.format,
      events,
      noShowDecisions,
      noShowAppeals,
    };
  }));
  return {
    ok: true,
    targets: targets.filter(item => item.events.length > 0 || item.noShowDecisions.length > 0 || item.noShowAppeals.length > 0),
  };
}

export function submitAttendanceEventAppeal(lessonId, eventId, input) {
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 10 || reason.length > 2000) {
    return Promise.resolve({ ok: false, error: 'Nội dung kháng cáo điểm danh phải từ 10 đến 2.000 ký tự.' });
  }
  return request(`/lessons/${encodeURIComponent(lessonId)}/attendance/${encodeURIComponent(eventId)}/appeals`, {
    method: 'POST',
    body: { operationId: input.operationId || crypto.randomUUID(), reason },
  });
}

export function submitNoShowAppeal(lessonId, input) {
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 10 || reason.length > 2000) {
    return Promise.resolve({ ok: false, error: 'Nội dung kháng cáo vắng mặt phải từ 10 đến 2.000 ký tự.' });
  }
  return request(`/lessons/${encodeURIComponent(lessonId)}/no-show/appeals`, {
    method: 'POST',
    body: { operationId: input.operationId || crypto.randomUUID(), reason },
  });
}
