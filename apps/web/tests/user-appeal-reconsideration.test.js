import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchAppealDetail, fetchAppealLessonEvidence, respondToAppeal, selectNewAppealEvidence } from '../src/api/appeals.js';
import { setSessionCsrf } from '../src/api/client.js';
import { createLessonEvidenceUploadIntent, uploadLessonEvidenceContent } from '../src/api/lessons.js';

const id = (n) => `f9500000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('reconsideration sends only eligible evidence in a revisioned response on the existing case', async () => {
  const caseId = id(1);
  const lessonId = id(2);
  const operationId = id(3);
  const evidence = (n, hash, fields = {}) => ({
    id: id(n), status: 'ready', ownedByMe: true, sha256: hash.repeat(64), ...fields,
  });
  const originalDeadline = '2026-12-15T10:00:00Z';
  const detail = {
    id: caseId, canonicalCaseId: caseId, lessonId, issueKind: 'attendance', status: 'decided', revision: 5,
    originalEvidenceId: id(4), reconsiderationDeadlineAt: originalDeadline,
    decisions: [{ phase: 'initial', evidenceIds: [id(5)] }],
    submissions: [{ kind: 'initial', evidenceIds: [id(6)] }],
  };
  const originalFetch = globalThis.fetch;
  const requests = [];
  setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    requests.push([String(path), options.method, options.body]);
    if (path === `/api/appeals/${caseId}`) return Response.json(detail);
    if (path === `/api/lessons/${lessonId}/completion?appealCaseId=${caseId}`) return Response.json({ evidence: [
      evidence(4, 'a'), // Original attendance evidence.
      evidence(5, 'b'), // Cited in the decision.
      evidence(6, 'c'), // Already submitted.
      evidence(7, 'c'), // Same contents under a new ID.
      evidence(8, 'd', { ownedByMe: false }),
      evidence(9, 'e', { ownedByMe: undefined }),
      evidence(10, 'f', { status: 'pending' }),
      evidence(11, '2', { sha256: null }),
      evidence(12, '3'),
      evidence(13, '3'), // Two eligible IDs with identical contents still count as one file.
    ] });
    if (path === `/api/appeals/${caseId}/responses`) return Response.json({ canonicalCaseId: caseId, revision: 6 });
    throw new Error(`Unexpected request ${path}`);
  };
  try {
    const appeal = (await fetchAppealDetail(caseId)).data;
    assert.equal(appeal.reconsiderationDeadlineAt, originalDeadline);
    const readyEvidence = (await fetchAppealLessonEvidence(lessonId, caseId)).evidence;
    const evidenceIds = selectNewAppealEvidence(appeal, readyEvidence).map((item) => item.id);
    assert.deepEqual(evidenceIds, [id(12)]);

    const payload = {
      operationId, canonicalAction: 'reconsider', expectedRevision: appeal.revision,
      content: 'Minh chứng mới đối chiếu trực tiếp với phán quyết.', truthful: true, evidenceIds,
    };
    const result = await respondToAppeal(appeal.canonicalCaseId, payload);
    assert.equal(result.ok, true);
    assert.deepEqual(requests.map(([path, method]) => [path, method]), [
      [`/api/appeals/${caseId}`, 'GET'],
      [`/api/lessons/${lessonId}/completion?appealCaseId=${caseId}`, 'GET'],
      [`/api/appeals/${caseId}/responses`, 'POST'],
    ]);
    assert.deepEqual(JSON.parse(requests[2][2]), payload);
  } finally {
    globalThis.fetch = originalFetch;
    setSessionCsrf(null);
  }
});

test('new appeal evidence carries the same case through reservation and private upload', async () => {
  const operationId = id(21);
  const lessonId = id(22);
  const caseId = id(23);
  const evidenceId = id(24);
  const originalFetch = globalThis.fetch;
  const requests = [];
  setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    requests.push({ path, method: options.method, body: options.body });
    return Response.json({ lessonId, evidenceId, evidenceStatus: requests.length === 1 ? 'pending' : 'ready' });
  };
  try {
    const intent = await createLessonEvidenceUploadIntent(lessonId, { operationId, appealCaseId: caseId });
    const body = new FormData();
    body.append('file', new Blob(['PNG bytes'], { type: 'image/png' }), 'evidence.png');
    const uploaded = await uploadLessonEvidenceContent(lessonId, intent.data.evidenceId, body, caseId);
    assert.equal(uploaded.data.evidenceStatus, 'ready');
    assert.deepEqual(requests.map(({ path, method }) => [path, method]), [
      [`/api/lessons/${lessonId}/evidence/upload-intent`, 'POST'],
      [`/api/lessons/${lessonId}/evidence/${evidenceId}/content?appealCaseId=${caseId}`, 'POST'],
    ]);
    assert.deepEqual(JSON.parse(requests[0].body), { operationId, appealCaseId: caseId });
    assert.deepEqual([...requests[1].body.keys()], ['file']);
    assert.equal(requests[1].body.get('file').type, 'image/png');
  } finally {
    globalThis.fetch = originalFetch;
    setSessionCsrf(null);
  }
});
