import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clearApiSession } from '../src/api/client.js';
import {
  acceptClassRenewal,
  isExpectedRenewalDecision,
  isStaleRenewalError,
  learnerRenewalClassHref,
  rejectClassRenewal,
} from '../src/api/renewal-proposals.js';

const proposalFixture = (overrides = {}) => ({
  proposalId: 'prop-1',
  originalRequestId: 'req-1',
  proposerRole: 'tutor',
  responderRole: 'learner',
  status: 'pending',
  consentDeadline: '2026-12-20T12:00:00.000Z',
  originalTerms: { feePerSessionMinor: '200000' },
  terms: {
    format: 'in_person',
    feePerSessionMinor: '220000',
    sessions: [
      { startsAt: '2026-12-21T10:00:00.000Z', endsAt: '2026-12-21T11:00:00.000Z' },
    ],
  },
  ...overrides,
});

beforeEach(() => clearApiSession());
afterEach(() => clearApiSession());

test('rejectClassRenewal posts { operationId } to /api/renewal-proposals/:proposalId/reject and returns rejected proposal', async t => {
  const calls = [];
  const operationId = '11111111-1111-4111-8111-111111111111';
  const expected = proposalFixture({ proposalId: 'prop/1', status: 'rejected' });

  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/auth/csrf/session') {
      return Response.json({ csrfToken: 'csrf-reject-1' });
    }
    calls.push({
      pathname: url.pathname,
      method: init.method,
      csrf: init.headers?.['X-CSRF-Token'],
      body: init.body ? JSON.parse(init.body) : null,
    });
    return Response.json(expected, { status: 200 });
  });

  const result = await rejectClassRenewal('prop/1', { operationId });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(result.data.status, 'rejected');
  assert.deepEqual(calls, [{
    pathname: '/api/renewal-proposals/prop%2F1/reject',
    method: 'POST',
    csrf: 'csrf-reject-1',
    body: { operationId },
  }]);
  assert.equal(isExpectedRenewalDecision(result, 'prop/1', 'rejected'), true);
});

test('confirmed address is sent only for accept and stripped from reject payloads', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/auth/csrf/session') {
      return Response.json({ csrfToken: 'csrf-reject-2' });
    }
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ pathname: url.pathname, body });
    const status = url.pathname.endsWith('/accept') ? 'counterparty_consented' : 'rejected';
    return Response.json(proposalFixture({ status }), { status: 200 });
  });

  const rejectOp = '22222222-2222-4222-8222-222222222222';
  const acceptOp = '33333333-3333-4333-8333-333333333333';
  await rejectClassRenewal('prop-1', { operationId: rejectOp, addressConfirmed: true });
  await acceptClassRenewal('prop-1', { operationId: acceptOp, addressConfirmed: true });

  assert.deepEqual(calls, [
    { pathname: '/api/renewal-proposals/prop-1/reject', body: { operationId: rejectOp } },
    { pathname: '/api/renewal-proposals/prop-1/accept', body: { operationId: acceptOp, addressConfirmed: true } },
  ]);
});

test('rejectClassRenewal preserves retry failure semantics without faking success', async t => {
  let attempt = 0;
  const sentBodies = [];
  const operationId = '44444444-4444-4444-8444-444444444444';

  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/auth/csrf/session') {
      return Response.json({ csrfToken: 'csrf-reject-3' });
    }
    attempt += 1;
    sentBodies.push(JSON.parse(init.body));
    if (attempt === 1) {
      return Response.json({ code: 'UPSTREAM_UNAVAILABLE', message: 'Retry later' }, { status: 503 });
    }
    return Response.json(proposalFixture({ status: 'rejected' }), { status: 200 });
  });

  const first = await rejectClassRenewal('prop-1', { operationId });
  assert.equal(first.ok, false);
  assert.equal(first.status, 503);
  assert.equal(isExpectedRenewalDecision(first, 'prop-1', 'rejected'), false);

  const retry = await rejectClassRenewal('prop-1', { operationId });
  assert.equal(retry.ok, true);
  assert.equal(retry.data.status, 'rejected');
  assert.deepEqual(sentBodies, [{ operationId }, { operationId }]);
});

test('stale/expired and malformed decision guards prevent fake success and signal refresh', () => {
  assert.equal(isStaleRenewalError({ ok: false, status: 409, code: 'RENEWAL_OPERATION_CONFLICT' }), true);
  assert.equal(isStaleRenewalError({ ok: false, status: 410, code: 'RENEWAL_EXPIRED' }), true);
  assert.equal(isStaleRenewalError({ ok: false, status: 404 }), true);
  assert.equal(isStaleRenewalError({ ok: false, status: 400, code: 'RENEWAL_EXPIRED' }), true);
  assert.equal(isStaleRenewalError({ ok: false, status: 503, code: 'NETWORK_ERROR' }), false);
  assert.equal(isStaleRenewalError({ ok: true, status: 200 }), false);

  assert.equal(isExpectedRenewalDecision({ ok: true, data: null }, 'prop-1', 'rejected'), false);
  assert.equal(isExpectedRenewalDecision({ ok: true, data: { proposalId: 'other', status: 'rejected' } }, 'prop-1', 'rejected'), false);
  assert.equal(isExpectedRenewalDecision({ ok: true, data: { proposalId: 'prop-1', status: 'pending' } }, 'prop-1', 'rejected'), false);
  assert.equal(isExpectedRenewalDecision({ ok: true, data: { proposalId: 'prop-1', status: 'rejected' } }, 'prop-1', 'counterparty_consented'), false);
  assert.equal(isExpectedRenewalDecision({ ok: true, data: { proposalId: 'prop-1', status: 'counterparty_consented' } }, 'prop-1', 'counterparty_consented'), true);
});

test('preserves existing learnerRenewalClassHref behavior', () => {
  assert.equal(learnerRenewalClassHref({ requestId: 'req-1' }), '/learner/classes/req-1?source=request');
  assert.equal(learnerRenewalClassHref({ classPostId: 'post-1', requestId: 'req-1' }), '/learner/classes/post-1');
  assert.equal(learnerRenewalClassHref({ classPostId: 'post-1' }), null);
});

test('ClassRenewalPanel wires bidirectional reject with double-action guard, stable retry, and stale refresh', () => {
  const panelPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/features/classes/ClassRenewalPanel.jsx');
  const source = fs.readFileSync(panelPath, 'utf8');

  assert.match(source, /\brejectClassRenewal\b/);
  assert.match(source, /rejected:\s*'Đã từ chối'/);
  assert.match(source, /proposal\.status === 'pending' && proposal\.responderRole === role/);
  assert.match(source, /acceptOperation\s*=\s*useRef\(null\)/);
  assert.match(source, /rejectOperation\s*=\s*useRef\(null\)/);
  assert.match(source, /pending\.current \|\| decided\.current/);
  assert.match(source, /isExpectedRenewalDecision\(result,\s*proposal\.proposalId,\s*expectedStatus\)/);
  assert.match(source, /isStaleRenewalError\(result\)/);
  assert.match(source, /Từ chối đề xuất/);
  assert.match(source, /Đang từ chối…/);

  // Confirmed address must gate accept only, never reject.
  assert.match(source, /if \(isAccept && needsAddress && \(!confirmed \|\| !address\?\.value\)\) return;/);
  assert.match(source, /onClick=\{\(\) => submitDecision\('reject'\)\}/);
  assert.doesNotMatch(source, /rejectClassRenewal\([^)]*addressConfirmed/);

  // No spec/internal token leaks in visible JSX copy.
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const leak of ['API 4.19', 'Drive 4.3', 'INTERNAL_DRAFT_NOTICE', 'SANDBOX DEMO']) {
    assert.equal(stripped.includes(leak), false, `Unexpected internal token in UI: ${leak}`);
  }
});
