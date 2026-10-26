import test from 'node:test';
import assert from 'node:assert/strict';
import { claimIdentityReview, currentIdentityReview, decideIdentityReview, identityReviewEvidence } from '../src/api/identityReview.js';
import { clearApiSession, setSessionCsrf } from '../src/api/client.js';

const operationId = '10000000-0000-4000-8000-000000000004';
const expectedAssignmentId = '10000000-0000-4000-8000-000000000005';
const input = () => ({ operationId, expectedAssignmentId, reason: '  Reviewed all provider evidence  ', evidenceReviewed: true });

test('claim and decisions use only assignment routes, cookie auth, CSRF, no-store and bounded decision fields', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('review-csrf');
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return Response.json({ assignmentId: expectedAssignmentId }); };
  try {
    await currentIdentityReview(); await claimIdentityReview(operationId);
    await decideIdentityReview('approve', { ...input(), userId: 'ignored', verified: true });
    assert.deepEqual(calls.map(call => call.path), ['/api/admin/identity/reviews/current', '/api/admin/identity/reviews/claim-next', '/api/admin/identity/reviews/current/approve']);
    assert.deepEqual(JSON.parse(calls[1].options.body), { operationId });
    assert.deepEqual(JSON.parse(calls[2].options.body), { ...input(), reason: input().reason.trim() });
    for (const { options } of calls) { assert.equal(options.credentials, 'include'); assert.equal(options.cache, 'no-store'); }
    for (const { options } of calls.slice(1)) assert.equal(options.headers['X-CSRF-Token'], 'review-csrf');
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('reads assigned evidence as private bytes and preserves the exact expected assignment', async () => {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } }); };
  try {
    const result = await identityReviewEvidence('nfc_portrait', expectedAssignmentId);
    assert.equal(result.ok, true); assert.ok(result.data instanceof Blob); assert.equal(result.data.size, 3);
    assert.equal(calls[0].path, `/api/admin/identity/reviews/current/evidence/nfc_portrait?expectedAssignmentId=${expectedAssignmentId}`);
    assert.equal(calls[0].options.credentials, 'include'); assert.equal(calls[0].options.cache, 'no-store');
    assert.equal((await identityReviewEvidence('raw_provider', expectedAssignmentId)).status, 400); assert.equal(calls.length, 1);
  } finally { globalThis.fetch = original; }
});

test('binary evidence retains JSON authorization errors and rejects unrenderable content', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ code: 'FORBIDDEN', message: 'Assignment required', requestId: 'trace' }, { status: 403 });
    const denied = await identityReviewEvidence('document_front', expectedAssignmentId);
    assert.equal(denied.status, 403); assert.equal(denied.requestId, 'trace'); assert.equal(denied.code, 'FORBIDDEN');
    globalThis.fetch = async () => new Response('<svg>untrusted</svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
    assert.equal((await identityReviewEvidence('document_front', expectedAssignmentId)).code, 'INVALID_EVIDENCE_IMAGE');
  } finally { globalThis.fetch = original; }
});

test('expired evidence sessions use the existing refresh flow before retrying the same assignment', async () => {
  const original = globalThis.fetch, calls = []; let evidenceCalls = 0; clearApiSession();
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/auth/csrf') return Response.json({ csrfToken: 'anonymous-csrf' });
    if (path === '/api/auth/refresh') return Response.json({ csrfToken: 'fresh-session' });
    evidenceCalls++;
    return evidenceCalls === 1 ? Response.json({ message: 'Expired' }, { status: 401 })
      : new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } });
  };
  try {
    const result = await identityReviewEvidence('liveness_selfie', expectedAssignmentId);
    assert.equal(result.ok, true); assert.equal(evidenceCalls, 2);
    assert.equal(calls[0].path, calls.at(-1).path); assert.equal(calls[2].options.headers['X-CSRF-Token'], 'anonymous-csrf');
    for (const call of calls) assert.equal(call.options.credentials, 'include');
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('requires trimmed reason and confirmation for approval while allowing an evidence-deficient rejection', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('review-csrf');
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return Response.json({ status: 'rejected' }); };
  try {
    for (const patch of [{ reason: '  short  ' }, { evidenceReviewed: false }, { evidenceReviewed: 'true' }, { reason: 'x'.repeat(501) }]) {
      assert.equal((await decideIdentityReview('approve', { ...input(), ...patch })).status, 400);
    }
    assert.equal(calls.length, 0);
    await decideIdentityReview('reject', { ...input(), evidenceReviewed: false });
    assert.equal(JSON.parse(calls[0].options.body).evidenceReviewed, false);
    assert.equal(calls[0].path, '/api/admin/identity/reviews/current/reject');
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('a lost response retries exactly the retained operation ID and never picks a target user', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('review-csrf');
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); if (calls.length === 1) throw new Error('lost response'); return Response.json({ status: 'verified' }); };
  try {
    const attempt = input();
    assert.equal((await decideIdentityReview('approve', attempt)).code, 'NETWORK_ERROR');
    assert.equal((await decideIdentityReview('approve', attempt)).ok, true);
    assert.equal(calls[0].path, calls[1].path); assert.equal(calls[0].options.body, calls[1].options.body);
  } finally { globalThis.fetch = original; clearApiSession(); }
});
