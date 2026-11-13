import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/services/apiClient.js', import.meta.url), 'utf8');
function harness() {
  let reads = 0, generation = 0, cleared = 0;
  const snapshot = { generation, session: { tokens: { accessToken: 'account-fixture-token' },
    context: { accountId: '11111111-1111-4111-8111-111111111111', context: '22222222-2222-4222-8222-222222222222' } } };
  const accountSession = {
    snapshot: async () => { reads++; return { ...snapshot, generation }; },
    isCurrent: expected => generation === expected,
    clear: async expected => { if (expected === generation) { generation++; cleared++; } },
  };
  const requestSession = async () => { reads++; return { ...snapshot, generation }; };
  const code = source.replace(/^import .*;\r?$/gm, '').replace(/export /g, '')
    .replace('process.env.EXPO_PUBLIC_API_URL', "'https://app.example.test'");
  const client = new Function('accountSession', 'requestSession', '__DEV__', code + '\nreturn { getAuthHeaders, apiRequest };')(accountSession, requestSession, false);
  return { ...client, reads: () => reads, cleared: () => cleared, changeContext: () => generation++ };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('SDK auth forwards only the bound app account token at the configured application origin', async () => {
  const h = harness();
  assert.deepEqual(await h.getAuthHeaders('https://app.example.test/'), { Authorization: 'Bearer account-fixture-token',
    'X-Account-Id': '11111111-1111-4111-8111-111111111111', 'X-Account-Context': '22222222-2222-4222-8222-222222222222' });
  for (const target of ['https://other.example.test', 'http://app.example.test', 'https://user:secret@app.example.test',
    'https://app.example.test?token=anything', 'https://app.example.test#fragment']) {
    await assert.rejects(h.getAuthHeaders(target), { code: 'KYC_MOBILE_GATEWAY_NOT_CONFIGURED' });
  }
  assert.equal(h.reads(), 1, 'never reads a token for an unapproved destination');
});
test('native public login sends neither bearer token nor cookies', async t => {
  let captured;
  t.mock.method(globalThis, 'fetch', async (_url, init) => { captured = init; return json({ state: 'account_selection_required', accounts: [] }); });
  await harness().apiRequest('/api/auth/login', { method: 'POST', authentication: 'none', json: { email: 'fixture@example.test', password: 'fixture-only' } });
  assert.equal(captured.credentials, 'omit'); assert.equal(captured.redirect, 'error');
  assert.equal(captured.headers['X-TNM-Client'], 'native'); assert.equal(captured.headers.Authorization, undefined);
  assert.equal(captured.headers.Cookie, undefined); assert.equal(captured.headers.Origin, undefined);
});
test('anonymous transport cannot be used for a business route', async () => {
  await assert.rejects(harness().apiRequest('/api/wallet/me', { authentication: 'none' }), /restricted/);
});
test('a pending flow is read only by the exact native proof header without bearer or cookies', async t => {
  let captured;
  t.mock.method(globalThis, 'fetch', async (_url, init) => { captured = init; return json({ state: 'verification_required' }); });
  const path = '/api/auth/flows/11111111-1111-4111-8111-111111111111';
  await harness().apiRequest(path, { authentication: 'none', flowProof: 'a'.repeat(43) });
  assert.equal(captured.headers['X-Auth-Flow-Nonce'], 'a'.repeat(43)); assert.equal(captured.headers.Authorization, undefined);
  assert.equal(captured.credentials, 'omit');
  await assert.rejects(harness().apiRequest(path, { authentication: 'none' }), /restricted/);
  await assert.rejects(harness().apiRequest('/api/wallet/me', { authentication: 'none', flowProof: 'a'.repeat(43) }), /restricted/);
});
test('API errors retain safe correlation/field names and never return private validation values', async t => {
  const requestId = '11111111-1111-4111-8111-111111111111';
  t.mock.method(globalThis, 'fetch', async () => json({ code: 'INVALID_INPUT', requestId,
    message: ['operationId must be a UUID', 'property restart should not exist', 'Sensitive submitted value', 'operationId must be a UUID'] }, 400));
  await assert.rejects(harness().apiRequest('/api/identity/verification/start', { method: 'POST', json: {} }), error => {
    assert.equal(error.requestId, requestId); assert.deepEqual(error.validationFields, ['operationId', 'restart']);
    assert.equal(error.message.includes('Sensitive'), false); return error.code === 'INVALID_INPUT' && error.status === 400;
  });
});
test('a late 401 never logs out a newer account and is not replayed', async t => {
  const h = harness(); let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; h.changeContext(); return json({ code: 'AUTH_SESSION_INVALID' }, 401); });
  await assert.rejects(h.apiRequest('/api/users/me/profile'), { code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  assert.equal(h.cleared(), 0); assert.equal(calls, 1);
});
test('a context change during JSON parsing also discards the old successful response', async t => {
  const h = harness();
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => { h.changeContext(); return { private: 'old-role-data' }; } }));
  await assert.rejects(h.apiRequest('/api/users/me/profile'), { code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
});
test('current revoked sessions clear their own local state without retrying', async t => {
  const h = harness(); let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return json({ code: 'AUTH_SESSION_INVALID' }, 401); });
  await assert.rejects(h.apiRequest('/api/users/me/profile'), { code: 'AUTH_SESSION_INVALID' });
  assert.equal(h.cleared(), 1); assert.equal(calls, 1);
});
test('DELETE financial/security commands can carry idempotency input while retaining account context', async t => {
  let captured;
  t.mock.method(globalThis, 'fetch', async (_url, init) => { captured = init; return new Response(null, { status: 204 }); });
  await harness().apiRequest('/api/auth/methods/facebook', { method: 'DELETE', json: { operationId: '33333333-3333-4333-8333-333333333333' } });
  assert.ok(captured.headers['X-Account-Context']); assert.equal(JSON.parse(captured.body).operationId, '33333333-3333-4333-8333-333333333333');
});
