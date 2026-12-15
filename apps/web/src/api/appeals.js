import { apiClient } from './client.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim()) ? value.trim() : null;
}

const ISSUE_KIND_TITLES = {
  teaching_outcome: 'Kết quả giảng dạy buổi học',
  absence: 'Vắng mặt buổi học',
  attendance: 'Điểm danh buổi học',
  termination: 'Chấm dứt lớp học',
  learning_material: 'Tài liệu & bài tập buổi học',
  financial_calculation: 'Tính toán học phí',
};

function normalizeDecisionAcceptance(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const acceptedRoles = Array.isArray(raw.acceptedRoles)
    ? [...new Set(raw.acceptedRoles.filter((role) => role === 'learner' || role === 'tutor'))]
    : [];
  return {
    decisionId: validUuid(raw.decisionId),
    acceptedRoles,
    canAccept: raw.canAccept === true,
    finalizedByAgreement: raw.finalizedByAgreement === true,
  };
}

function normalizeDecisions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      phase: item.phase === 'final' ? 'final' : 'initial',
      decidedAt: item.decidedAt ?? null,
      outcome: typeof item.outcome === 'string' ? item.outcome : null,
      reason: typeof item.reason === 'string' ? item.reason : '',
      evidenceIds: Array.isArray(item.evidenceIds) ? item.evidenceIds.filter((id) => Boolean(validUuid(id))) : [],
    }));
}

function normalizeSubmissions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      id: item.id,
      actorRole: item.actorRole === 'learner' || item.actorRole === 'tutor' ? item.actorRole : null,
      kind: typeof item.kind === 'string' ? item.kind : 'response',
      reason: typeof item.reason === 'string' ? item.reason : '',
      submittedAt: item.submittedAt ?? null,
      reconsiderationReview: item.reconsiderationReview && typeof item.reconsiderationReview === 'object'
        ? {
            reviewedAt: item.reconsiderationReview.reviewedAt ?? null,
            qualifies: item.reconsiderationReview.qualifies === true,
            reason: typeof item.reconsiderationReview.reason === 'string' ? item.reconsiderationReview.reason : '',
          }
        : null,
      evidenceIds: Array.isArray(item.evidenceIds) ? item.evidenceIds.filter((id) => Boolean(validUuid(id))) : [],
    }));
}

const appealView = row => {
  const canonicalCaseId = validUuid(row?.canonicalCaseId);
  const isCanonical = Boolean(canonicalCaseId && typeof row?.issueKind === 'string' && row.issueKind);
  if (isCanonical) {
    const id = validUuid(row.id) || canonicalCaseId;
    const decisions = normalizeDecisions(row.decisions);
    const submissions = normalizeSubmissions(row.submissions);
    const initialSubmission = submissions.find((item) => item.kind === 'initial') || submissions[0] || null;
    return {
      isCanonical: true,
      id,
      canonicalCaseId,
      lessonId: validUuid(row.lessonId),
      requestId: validUuid(row.requestId),
      issueId: validUuid(row.lessonId) || validUuid(row.requestId) || id,
      issueKind: row.issueKind,
      issueTitle: ISSUE_KIND_TITLES[row.issueKind] || 'Kháng cáo lớp học',
      subjectRole: row.subjectRole === 'learner' || row.subjectRole === 'tutor' ? row.subjectRole : null,
      subjectId: validUuid(row.subjectId),
      originalEvidenceId: validUuid(row.originalEvidenceId),
      revision: Number.isSafeInteger(row.revision) ? row.revision : null,
      queuedAt: row.queuedAt ?? null,
      reviewDeadlineAt: row.reviewDeadlineAt ?? null,
      assignedAt: row.assignedAt ?? null,
      resolvedAt: row.resolvedAt ?? null,
      reconsiderationDeadlineAt: row.reconsiderationDeadlineAt ?? null,
      reopenedAt: row.reopenedAt ?? null,
      finalizedAt: row.finalizedAt ?? null,
      status: row.status,
      attentionRequired: row.attentionRequired === true,
      decisionAcceptance: normalizeDecisionAcceptance(row.decisionAcceptance),
      decisions,
      submissions,
      reason: '',
      content: initialSubmission?.reason || '',
      createdAt: row.queuedAt ?? initialSubmission?.submittedAt ?? null,
      reviewNote: null,
      reviewedAt: null,
      evidence: [],
      responses: [],
    };
  }
  const id = row.id;
  return {
    ...row,
    isCanonical: false,
    id,
    issueId: row.issueId ?? id,
    issueCode: row.issueCode,
    issueTitle: row.issueCode
      ? `${row.issueCode} · ${row.issueCategory || ''}`.trim()
      : (row.issueTitle || row.issueId || id),
    accountId: row.accountId,
    reason: row.reason ?? '',
    content: row.content ?? '',
    status: row.status,
    reviewNote: row.reviewNote ?? null,
    reviewedAt: row.reviewedAt ?? null,
    createdAt: row.createdAt ?? null,
    decisionAcceptance: null,
    decisions: [],
    submissions: [],
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    responses: (Array.isArray(row.responses) ? row.responses : []).map(response => ({
      ...response,
      evidence: Array.isArray(response.evidence) ? response.evidence : [],
    })),
  };
};

async function request(path, options) {
  const result = await apiClient(`/api${path}`, options);
  return result.ok ? { ok: true, data: result.data } : { ok: false, status: result.status, code: result.code, requestId: result.requestId, error: result.error || 'Không tải được dữ liệu kháng cáo.' };
}

export async function loadAppeals(lessonIdOrOptions, maybeOptions = {}) {
  const options = typeof lessonIdOrOptions === 'object' && lessonIdOrOptions !== null
    ? lessonIdOrOptions
    : { ...maybeOptions, lessonId: lessonIdOrOptions };
  const limit = options.limit ?? 50;
  const page = options.page ?? 1;
  const issueLimit = options.issueLimit ?? 50;
  const issuePage = options.issuePage ?? 1;

  const appealParams = new URLSearchParams({ limit: String(limit) });
  if (page > 1) appealParams.set('page', String(page));

  const issueParams = new URLSearchParams({ limit: String(issueLimit) });
  if (issuePage > 1) issueParams.set('page', String(issuePage));
  if (options.lessonId) issueParams.set('lessonId', options.lessonId);
  else if (options.requestId) issueParams.set('requestId', options.requestId);

  const [appealResult, issueResult] = await Promise.all([
    request(`/appeals?${appealParams.toString()}`),
    request(`/appeals/issues?${issueParams.toString()}`),
  ]);
  const failed = !appealResult.ok ? appealResult : (!issueResult.ok ? issueResult : null);
  if (failed) {
    return options.includeErrorDetails === true
      ? {
        ok: false,
        status: failed.status,
        code: failed.code,
        requestId: failed.requestId,
        error: failed.error,
      }
      : { ok: false, error: failed.error };
  }
  if (!Array.isArray(appealResult.data?.data) || !Array.isArray(issueResult.data?.data)) {
    return { ok: false, error: 'API trả về dữ liệu kháng cáo không hợp lệ.' };
  }
  return {
    ok: true,
    appeals: appealResult.data.data.map(appealView),
    issues: issueResult.data.data.map(issue => ({
      ...issue,
      title: issue.code
        ? `${issue.code} · ${issue.category}`
        : (ISSUE_KIND_TITLES[issue.issueKind || issue.category] || 'Sự cố buổi học'),
    })),
    meta: appealResult.data.meta,
    issuesMeta: issueResult.data.meta,
  };
}

export async function fetchAppealDetail(id) {
  const appealId = validUuid(id);
  if (!appealId) {
    return { ok: false, status: 400, code: 'INVALID_APPEAL_ID', error: 'Mã hồ sơ kháng cáo không hợp lệ.' };
  }
  const result = await request(`/appeals/${encodeURIComponent(appealId)}`);
  if (!result.ok) return result;
  if (!result.data || typeof result.data !== 'object') {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'API trả về chi tiết kháng cáo không hợp lệ.' };
  }
  return { ok: true, data: appealView(result.data) };
}

export async function fetchAppealLessonEvidence(lessonId, appealCaseId) {
  const id = validUuid(lessonId);
  if (!id) return { ok: true, evidence: [] };
  const caseId = validUuid(appealCaseId);
  const query = caseId ? `?${new URLSearchParams({ appealCaseId: caseId })}` : '';
  const result = await request(`/lessons/${encodeURIComponent(id)}/completion${query}`);
  if (!result.ok) {
    return { ok: false, status: result.status, code: result.code, error: result.error, evidence: [] };
  }
  const evidence = Array.isArray(result.data?.evidence)
    ? result.data.evidence.filter((item) => item?.status === 'ready' && validUuid(item.id))
    : [];
  return { ok: true, evidence };
}

export function selectNewAppealEvidence(appeal, lessonEvidence) {
  const usedIds = new Set([
    appeal.originalEvidenceId,
    ...appeal.submissions.flatMap((submission) => submission.evidenceIds),
    ...appeal.decisions.flatMap((decision) => decision.evidenceIds),
  ].map((id) => validUuid(id)?.toLowerCase()).filter(Boolean));
  const excludedHashes = new Set(lessonEvidence
    .filter((item) => usedIds.has(validUuid(item.id)?.toLowerCase()))
    .map((item) => item.sha256));
  return lessonEvidence.filter((item) => {
    const id = validUuid(item.id)?.toLowerCase();
    if (!id || item.ownedByMe !== true || item.status !== 'ready' || !/^[0-9a-f]{64}$/.test(item.sha256)
      || usedIds.has(id) || excludedHashes.has(item.sha256)) return false;
    excludedHashes.add(item.sha256);
    return true;
  });
}

export function createAppeal(input) {
  const isCanonical = Boolean(input.kind);
  const body = {
    operationId: input.operationId || crypto.randomUUID(),
    issueId: input.issueId,
    reason: input.reason,
    content: input.content,
    truthful: input.truthful,
  };
  if (isCanonical) {
    body.kind = input.kind;
    body.expectedRevision = input.expectedRevision;
    if (input.subjectRole) body.subjectRole = input.subjectRole;
    if (input.sourceId) body.sourceId = input.sourceId;
    body.evidenceIds = Array.isArray(input.evidenceIds) ? input.evidenceIds : [];
  } else {
    body.evidence = (input.evidence || []).filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description }));
  }
  return request('/appeals', {
    method: 'POST',
    body,
  });
}

export function respondToAppeal(id, input) {
  const isCanonical = input.canonicalAction === 'respond' || input.canonicalAction === 'reconsider';
  const body = {
    operationId: input.operationId || crypto.randomUUID(),
    content: input.content,
    truthful: input.truthful,
  };
  if (isCanonical) {
    body.canonicalAction = input.canonicalAction;
    body.expectedRevision = input.expectedRevision;
    body.evidenceIds = Array.isArray(input.evidenceIds) ? input.evidenceIds : [];
  } else {
    body.evidence = (input.evidence || []).filter(item => item.kind === 'link').map(({ url, description }) => ({ url, description }));
  }
  return request(`/appeals/${encodeURIComponent(id)}/responses`, {
    method: 'POST',
    body,
  });
}

export async function acceptAppealDecision(id, input) {
  const appealId = validUuid(id);
  const decisionId = validUuid(input?.decisionId);
  if (!appealId || !decisionId) {
    return {
      ok: false,
      status: 400,
      code: 'DECISION_ID_REQUIRED',
      error: 'Chưa có thông tin phán quyết hiện hành hợp lệ từ máy chủ để xác nhận.',
    };
  }
  const result = await request(`/appeals/${encodeURIComponent(appealId)}/decision/accept`, {
    method: 'POST',
    body: {
      operationId: input.operationId || crypto.randomUUID(),
      decisionId,
    },
  });
  if (!result.ok) return result;
  const payload = result.data && typeof result.data === 'object' ? result.data : {};
  return {
    ok: true,
    data: {
      caseId: validUuid(payload.caseId) || appealId,
      finalizedAt: payload.finalizedAt ?? null,
      decisionAcceptance: normalizeDecisionAcceptance(payload.decisionAcceptance),
    },
  };
}

export async function loadAttendanceAppealTargets(page = 1) {
  const params = new URLSearchParams({ limit: '50' });
  if (page > 1) params.set('page', String(page));
  const lessonsResult = await request(`/lessons?${params.toString()}`);
  if (!lessonsResult.ok) {
    return {
      ok: false,
      status: lessonsResult.status,
      code: lessonsResult.code,
      error: lessonsResult.error,
    };
  }
  const rows = Array.isArray(lessonsResult.data?.data) ? lessonsResult.data.data : [];
  const targets = await Promise.all(rows.map(async lesson => {
    const [completionRes, noShowRes] = await Promise.all([
      request(`/lessons/${encodeURIComponent(lesson.id)}/completion`),
      request(`/lessons/${encodeURIComponent(lesson.id)}/no-show`),
    ]);
    const events = completionRes.ok ? (completionRes.data?.attendance?.events || []) : [];
    const readyEvidence = completionRes.ok ? (completionRes.data?.evidence || []).filter(item => item.status === 'ready') : [];
    const noShowDecisions = noShowRes.ok ? (noShowRes.data?.decisions || []) : [];
    const noShowAppeals = noShowRes.ok ? (noShowRes.data?.appeals || []) : [];
    return {
      lessonId: lesson.id,
      subject: lesson.learning_title_snapshot || lesson.subjects?.name || lesson.disciplines?.name || 'Buổi học',
      startsAt: lesson.starts_at,
      endsAt: lesson.ends_at,
      format: lesson.format,
      events,
      readyEvidence,
      noShowDecisions,
      noShowAppeals,
    };
  }));
  return {
    ok: true,
    targets: targets.filter(item => item.events.length > 0 || item.noShowDecisions.length > 0 || item.noShowAppeals.length > 0),
    meta: lessonsResult.data.meta,
  };
}

export function submitAttendanceEventAppeal(lessonId, eventId, input) {
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 10 || reason.length > 2000) {
    return Promise.resolve({ ok: false, error: 'Nội dung kháng cáo điểm danh phải từ 10 đến 2.000 ký tự.' });
  }
  const body = { operationId: input.operationId || crypto.randomUUID(), reason };
  if (Number.isSafeInteger(input?.expectedRevision) && input.expectedRevision >= 1) {
    body.expectedRevision = input.expectedRevision;
  }
  if (Array.isArray(input?.evidenceIds) && input.evidenceIds.length > 0) {
    body.evidenceIds = input.evidenceIds;
  }
  return request(`/lessons/${encodeURIComponent(lessonId)}/attendance/${encodeURIComponent(eventId)}/appeals`, {
    method: 'POST',
    body,
  });
}

export function submitNoShowAppeal(lessonId, input) {
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 10 || reason.length > 2000) {
    return Promise.resolve({ ok: false, error: 'Nội dung kháng cáo vắng mặt phải từ 10 đến 2.000 ký tự.' });
  }
  if (!Number.isSafeInteger(input?.expectedRevision) || input.expectedRevision < 1) {
    return Promise.resolve({ ok: false, error: 'Chưa có phiên bản quyết định vắng mặt hợp lệ từ máy chủ.' });
  }
  if (!Array.isArray(input?.evidenceIds) || input.evidenceIds.length < 1) {
    return Promise.resolve({ ok: false, error: 'Cần chọn ít nhất 1 minh chứng buổi học hợp lệ cho kháng cáo vắng mặt.' });
  }
  return request(`/lessons/${encodeURIComponent(lessonId)}/no-show/appeals`, {
    method: 'POST',
    body: {
      operationId: input.operationId || crypto.randomUUID(),
      reason,
      expectedRevision: input.expectedRevision,
      evidenceIds: input.evidenceIds,
    },
  });
}
