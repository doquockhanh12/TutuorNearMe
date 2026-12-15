import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { adoptAccountContext, apiClient, clearApiSession } from '../src/api/client.js';
import { invalidateAccountContext } from '../src/api/session-context.js';
import {
  listPublishedCredentials,
  listPublishedVideos,
  publishCredential,
  publishedCredentialContent,
  publishedVideoContent,
  publishVideo,
  reviewVideoContent,
} from '../src/api/tutor-credentials.js';

const ADMIN_ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_CONTEXT_ID = '22222222-2222-4222-8222-222222222222';
const TASK_ID = '33333333-3333-4333-8333-333333333333';
const LEASE_TOKEN = '44444444-4444-4444-8444-444444444444';
const OPERATION_ID = '55555555-5555-4555-8555-555555555555';
const TUTOR_ID = '66666666-6666-4666-8666-666666666666';
const DOC_ID = '77777777-7777-4777-8777-777777777777';
const VIDEO_ID = '88888888-8888-4888-8888-888888888888';

const webSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

test('blind video review access enforces Range/no-store headers, stops on server lease expiry, and blocks stale sessions', async t => {
  const requests = [];
  let responseMode = 'ok';
  t.mock.method(globalThis, 'fetch', async (target, options = {}) => {
    requests.push({
      target: String(target),
      method: options.method || 'GET',
      cache: options.cache,
      credentials: options.credentials,
      headers: options.headers || {},
    });
    if (responseMode === 'expired') {
      return Response.json({ message: 'Lease expired' }, { status: 409 });
    }
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 206,
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' },
    });
  });

  try {
    clearApiSession();
    assert.equal(adoptAccountContext({ accountId: ADMIN_ACCOUNT_ID, context: ADMIN_CONTEXT_ID }), true);

    const task = {
      taskId: TASK_ID,
      leaseToken: LEASE_TOKEN,
      video: { sizeBytes: 4, mimeType: 'video/mp4' },
    };
    const okRes = await reviewVideoContent(task, new AbortController().signal);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 206);
    assert.equal(okRes.data.size, 4);
    assert.equal(okRes.data.type, 'video/mp4');
    assert.equal(
      requests[0].target,
      `/api/admin/tutor-videos/reviews/${TASK_ID}/access?leaseToken=${LEASE_TOKEN}`,
    );
    assert.equal(requests[0].cache, 'no-store');
    assert.equal(requests[0].credentials, 'include');
    assert.equal(requests[0].headers.Range, 'bytes=0-');
    assert.equal(requests[0].headers['X-Account-Id'], ADMIN_ACCOUNT_ID);
    assert.equal(requests[0].headers['X-Account-Context'], ADMIN_CONTEXT_ID);

    // Server lease expiry (409) stops preview cleanly with no blob returned.
    responseMode = 'expired';
    const expiredRes = await reviewVideoContent(task, new AbortController().signal);
    assert.equal(expiredRes.ok, false);
    assert.equal(expiredRes.status, 409);

    // Stale/wrong session context must fail closed without issuing a network request.
    invalidateAccountContext();
    const beforeStale = requests.length;
    const staleRes = await reviewVideoContent(task, new AbortController().signal);
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
    assert.equal(requests.length, beforeStale);
  } finally {
    clearApiSession();
  }
});

test('blind credential claim-next/evidence/decide use exact Drive 4.16 routes and fail closed on stale context', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (target, options = {}) => {
    const url = String(target);
    if (url.startsWith('/api/auth/csrf')) {
      return Response.json({ csrfToken: 'csrf-blind-test' });
    }
    requests.push({
      target: url,
      method: options.method || 'GET',
      cache: options.cache,
      body: options.body ? JSON.parse(options.body) : null,
      headers: options.headers || {},
    });
    if (url.endsWith('/claim-next')) {
      return Response.json({ taskId: TASK_ID, leaseToken: LEASE_TOKEN, expiresAt: new Date(Date.now() + 900_000).toISOString() });
    }
    if (url.includes('/evidence?')) {
      return Response.json({ message: 'Lease expired' }, { status: 409 });
    }
    return Response.json({ taskId: TASK_ID, status: 'approved' });
  });

  try {
    clearApiSession();
    adoptAccountContext({ accountId: ADMIN_ACCOUNT_ID, context: ADMIN_CONTEXT_ID });

    const claimed = await apiClient('/api/admin/tutor-credentials/reviews/claim-next', {
      method: 'POST',
      cache: 'no-store',
      body: { operationId: OPERATION_ID },
    });
    assert.equal(claimed.ok, true);
    assert.deepEqual(requests[0].body, { operationId: OPERATION_ID });
    assert.equal(requests[0].target, '/api/admin/tutor-credentials/reviews/claim-next');

    const expiredEvidence = await apiClient(
      `/api/admin/tutor-credentials/reviews/${TASK_ID}/evidence?leaseToken=${LEASE_TOKEN}`,
      { responseType: 'blob', cache: 'no-store', maxResponseBytes: 10 * 1024 * 1024 },
    );
    assert.equal(expiredEvidence.ok, false);
    assert.equal(expiredEvidence.status, 409);

    // Invalidated session cannot submit a stale decision.
    invalidateAccountContext();
    const countBeforeDecide = requests.length;
    const staleDecide = await apiClient(`/api/admin/tutor-credentials/reviews/${TASK_ID}/decide`, {
      method: 'POST',
      cache: 'no-store',
      body: {
        operationId: OPERATION_ID,
        leaseToken: LEASE_TOKEN,
        decision: 'approved',
        reason: 'Nội dung chứng chỉ rõ ràng, hợp lệ.',
        evidenceReviewed: true,
      },
    });
    assert.equal(staleDecide.ok, false);
    assert.equal(staleDecide.code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
    assert.equal(requests.length, countBeforeDecide);
  } finally {
    clearApiSession();
  }
});

test('S6 tutor publication and learner published document/video routes match Drive 4.16 contract', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (target, options = {}) => {
    const url = String(target);
    if (url.startsWith('/api/auth/csrf')) {
      return Response.json({ csrfToken: 'csrf-s6-roles' });
    }
    requests.push({
      target: url,
      method: options.method || 'GET',
      cache: options.cache,
      range: options.headers?.Range,
      body: options.body ? JSON.parse(options.body) : null,
    });
    if (url.endsWith('/content')) {
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf', 'Content-Length': '4' },
      });
    }
    if (url.endsWith('/access')) {
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 206,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' },
      });
    }
    return Response.json({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  });

  try {
    clearApiSession();
    adoptAccountContext({ accountId: ADMIN_ACCOUNT_ID, context: ADMIN_CONTEXT_ID });

    assert.equal((await publishCredential(DOC_ID, OPERATION_ID, true)).ok, true);
    assert.equal((await publishVideo(VIDEO_ID, OPERATION_ID, true)).ok, true);
    assert.equal((await listPublishedCredentials(TUTOR_ID, 1)).ok, true);
    assert.equal((await publishedCredentialContent(TUTOR_ID, DOC_ID)).ok, true);
    assert.equal((await listPublishedVideos(TUTOR_ID, 1)).ok, true);
    assert.equal(
      (await publishedVideoContent(TUTOR_ID, { id: VIDEO_ID, sizeBytes: 4, mimeType: 'video/mp4' }, new AbortController().signal)).ok,
      true,
    );

    assert.deepEqual(requests, [
      {
        target: `/api/tutors/me/documents/${DOC_ID}/publication`,
        method: 'POST',
        cache: undefined,
        range: undefined,
        body: { operationId: OPERATION_ID, published: true },
      },
      {
        target: `/api/tutors/me/videos/${VIDEO_ID}/publication`,
        method: 'POST',
        cache: undefined,
        range: undefined,
        body: { operationId: OPERATION_ID, published: true },
      },
      {
        target: `/api/tutors/${TUTOR_ID}/documents?page=1&limit=20`,
        method: 'GET',
        cache: 'no-store',
        range: undefined,
        body: null,
      },
      {
        target: `/api/tutors/${TUTOR_ID}/documents/${DOC_ID}/content`,
        method: 'GET',
        cache: 'no-store',
        range: undefined,
        body: null,
      },
      {
        target: `/api/tutors/${TUTOR_ID}/videos?page=1&limit=20`,
        method: 'GET',
        cache: 'no-store',
        range: undefined,
        body: null,
      },
      {
        target: `/api/tutors/${TUTOR_ID}/videos/${VIDEO_ID}/access`,
        method: 'GET',
        cache: 'no-store',
        range: 'bytes=0-',
        body: null,
      },
    ]);
  } finally {
    clearApiSession();
  }
});

test('AdminBlindMediaPanel stops previews/decisions on lease expiry, isolates sessions, and enforces blind queue only', () => {
  const panelSrc = fs.readFileSync(path.join(webSrc, 'features/admin/AdminBlindMediaPanel.jsx'), 'utf8');
  const tutorsPageSrc = fs.readFileSync(path.join(webSrc, 'features/admin/AdminTutorsPage.jsx'), 'utf8');

  // Mounted in API mode for credentials and videos while hiding direct pending tutor actions in directory.
  assert.match(tutorsPageSrc, /<AdminBlindMediaPanel kind="credentials" \/>/);
  assert.match(tutorsPageSrc, /<AdminBlindMediaPanel kind="videos" \/>/);
  assert.match(tutorsPageSrc, /<AdminApiWorkspace kind="tutors" embedded hidePendingTutorActions \/>/);

  // Strict blind review routes only (no manual tutor/user selector in blind panel).
  assert.match(panelSrc, /\/api\/admin\/tutor-credentials\/reviews/);
  assert.match(panelSrc, /\/api\/admin\/tutor-videos\/reviews/);
  assert.match(panelSrc, /\$\{basePath\}\/current/);
  assert.match(panelSrc, /\$\{basePath\}\/claim-next/);
  assert.match(panelSrc, /\/evidence\?leaseToken=/);
  assert.match(panelSrc, /reviewVideoContent\(/);
  assert.match(panelSrc, /\/decide/);
  assert.doesNotMatch(panelSrc, /selectedTutor|selectedUser|tutorId\s*=/);

  // Fail-closed lease countdown & expiry teardown for credential image/PDF and video previews.
  assert.match(panelSrc, /export function isLeaseExpired\(/);
  assert.match(panelSrc, /export function formatCountdown\(/);
  assert.match(panelSrc, /if \(!expiresAt\) return \{ label: '00:00', expired: true, warning: false \};/);
  assert.match(panelSrc, /if \(!task \|\| !countdown\.expired\) return;[\s\S]*revokePreview\(\);[\s\S]*setVideoPreview\(null\);/);
  assert.match(panelSrc, /\{!countdown\.expired && isSessionReady && pdfViewerOpen && previewBlob && \(/);
  assert.match(panelSrc, /if \(countdown\.expired \|\| isLeaseExpired\(task\.expiresAt, Date\.now\(\)\)\) \{[\s\S]*invalidateActiveTask\(/);

  // Server lease rejection (401/403/404/409/410) invalidates active task & revokes preview.
  assert.match(panelSrc, /function isLeaseInvalidationResponse\(res\)/);
  assert.match(panelSrc, /ALLOWED_CREDENTIAL_MIME_TYPES\.has\(mime\)/);
  assert.match(panelSrc, /maxResponseBytes:\s*CREDENTIAL_MAX_BYTES/);

  // Session isolation: subscribes to account-context/stale/unauthorized and scopes previews by sessionKey.
  assert.match(panelSrc, /window\.addEventListener\('tnm:account-context'/);
  assert.match(panelSrc, /window\.addEventListener\('tnm:context-stale'/);
  assert.match(panelSrc, /window\.addEventListener\('tnm:unauthorized'/);
  assert.match(panelSrc, /userRole === 'admin'/);
  assert.match(panelSrc, /credentialPreview\?\.sessionKey === sessionKey/);
  assert.match(panelSrc, /videoPreview\?\.sessionKey === sessionKey/);

  // UI Hygiene (Gate 12): no raw schema fields (leaseToken/operationId) in user-facing copy.
  const uiMarkup = panelSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(uiMarkup, /kiểm tra lý do, leaseToken/);
  assert.doesNotMatch(uiMarkup, /ghi nhận theo operationId/);
  assert.doesNotMatch(uiMarkup, /INTERNAL_DRAFT_NOTICE|API 4\.16/);
});
