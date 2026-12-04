import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { apiClient, clearApiSession, adoptAccountContext, contextSnapshot, setSessionCsrf, refreshSession } from '../src/api/client.js';
import { invalidateAccountContext, serializeSessionMutation } from '../src/api/session-context.js';
import { callbackInput, identityPayload, providerRedirectUrl } from '../src/features/auth/authV5.js';

const originalFetch = globalThis.fetch;
const a = { accountId: '00000000-0000-4000-8000-000000000001', context: '00000000-0000-4000-8000-000000000002' };
const b = { accountId: '00000000-0000-4000-8000-000000000003', context: '00000000-0000-4000-8000-000000000004' };
const response = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { globalThis.fetch = originalFetch; clearApiSession(); });

test('OAuth redirects reject insecure or credential-bearing provider URLs', () => {
  assert.equal(providerRedirectUrl('https://accounts.google.com/o/oauth2/v2/auth'), 'https://accounts.google.com/o/oauth2/v2/auth');
  for (const url of ['http://accounts.google.com/login', 'javascript:alert(1)', 'https://secret@accounts.google.com/login', 'https://accounts.google.com/login#token']) {
    assert.throws(() => providerRedirectUrl(url));
  }
});

test('independent tabs share an exclusive browser lock until each cookie-changing response is processed', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let queue = Promise.resolve();
  const names = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request(name, options, operation) {
          names.push({ name, mode: options.mode });
          const result = queue.then(operation);
          queue = result.catch(() => {});
          return result;
        },
      },
    },
  });
  try {
    const tab2 = await import('../src/api/session-context.js?second-tab-lock');
    const order = [];
    let release, started;
    const running = new Promise(resolve => { started = resolve; });
    const first = serializeSessionMutation(async () => {
      order.push('first');
      started();
      await new Promise(resolve => { release = resolve; });
      order.push('first-done');
    });
    await running;
    const second = tab2.serializeSessionMutation(async () => { order.push('second'); });
    await Promise.resolve();
    assert.deepEqual(order, ['first']);
    release();
    await Promise.all([first, second]);
    assert.deepEqual(order, ['first', 'first-done', 'second']);
    assert.equal(names.length, 2);
    assert.equal(names[0].name, names[1].name);
    assert.ok(names.every(lock => lock.mode === 'exclusive'));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});

test('shared cookie revision fences another tab before its BroadcastChannel event is delivered', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  });
  try {
    const first = await import('../src/api/session-context.js?revision-tab-one');
    const second = await import('../src/api/session-context.js?revision-tab-two');
    first.adoptAccountContext(a, true);
    const pending = first.contextSnapshot();
    second.adoptAccountContext(b, true);
    assert.equal(first.snapshotCurrent(pending), false);
    assert.equal(first.snapshotCurrent(first.contextSnapshot()), false);
    first.adoptAccountContext(b);
    assert.equal(first.snapshotCurrent(first.contextSnapshot()), true);
    assert.equal(values.size, 1);
    assert.ok(![...values.values()].some(value => String(value).includes(a.accountId)));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('V5 transport pins both context headers and callers cannot replace them', async () => {
  adoptAccountContext(a);
  let sent;
  globalThis.fetch = async (_path, init) => { sent = init; return response(200, {}); };
  await apiClient('/api/wallet/me', { headers: { 'X-Account-Id': b.accountId, 'X-Account-Context': b.context } });
  assert.equal(sent.headers['X-Account-Id'], a.accountId);
  assert.equal(sent.headers['X-Account-Context'], a.context);
});

test('V5 transport merges custom headers such as X-Capture-Nonce for multipart POST and GET retries', async () => {
  adoptAccountContext(a);
  setSessionCsrf('session-csrf');
  const calls = [];
  let refreshed = false;
  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    if (path === '/api/auth/csrf') return response(200, { csrfToken: 'anon-csrf' });
    if (path === '/api/auth/refresh') { refreshed = true; return response(200, { context: a, csrfToken: 'rotated-csrf' }); }
    if (init.method === 'GET') return response(refreshed ? 200 : 401, refreshed ? { state: 'uploaded' } : { code: 'SESSION_EXPIRED' });
    return response(201, { uploaded: true });
  };
  const body = new FormData();
  body.append('file', new Blob(['png'], { type: 'image/png' }), 'attendance.png');
  const postRes = await apiClient('/api/lessons/l1/evidence/e1/content', {
    method: 'POST',
    headers: { 'X-Capture-Nonce': 'nonce-123', 'X-Account-Id': b.accountId },
    body,
  });
  assert.equal(postRes.ok, true);
  assert.equal(calls[0].init.headers['X-Capture-Nonce'], 'nonce-123');
  assert.equal(calls[0].init.headers['X-CSRF-Token'], 'session-csrf');
  assert.equal(calls[0].init.headers['X-Account-Id'], a.accountId);
  assert.equal(calls[0].init.headers['Content-Type'], undefined);

  const getRes = await apiClient('/api/lessons/l1/attendance/captures/c1', {
    headers: { 'X-Capture-Nonce': 'nonce-123' },
  });
  assert.equal(getRes.ok, true);
  const retriedGet = calls.filter(c => c.path === '/api/lessons/l1/attendance/captures/c1');
  assert.equal(retriedGet.length, 2);
  assert.equal(retriedGet[0].init.headers['X-Capture-Nonce'], 'nonce-123');
  assert.equal(retriedGet[1].init.headers['X-Capture-Nonce'], 'nonce-123');
});

test('a late old-account response is discarded without clearing the new account', async () => {
  adoptAccountContext(a);
  let complete;
  globalThis.fetch = async () => new Promise(resolve => { complete = resolve; });
  const old = apiClient('/api/wallet/me');
  await Promise.resolve();
  adoptAccountContext(b);
  complete(response(401, { code: 'AUTH_SESSION_INVALID' }));
  assert.equal((await old).code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.deepEqual(contextSnapshot().context, b);
});

test('a context switch during CSRF preparation prevents the mutation from being sent', async () => {
  adoptAccountContext(a);
  let complete;
  const paths = [];
  globalThis.fetch = async path => {
    paths.push(path);
    return new Promise(resolve => { complete = resolve; });
  };
  const old = apiClient('/api/requests/id/accept', { method: 'POST', body: {} });
  await Promise.resolve();
  adoptAccountContext(b);
  complete(response(200, { csrfToken: 'old-account-token' }));
  assert.equal((await old).code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.deepEqual(paths, ['/api/auth/csrf/session']);
});

test('queued account switches never execute under the preceding switch result', async () => {
  adoptAccountContext(a);
  setSessionCsrf('session');
  const calls = [];
  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    return response(200, { state: 'authenticated', context: b, csrfToken: 'next' });
  };
  const [first, second] = await Promise.all([
    apiClient('/api/auth/account/switch', { method: 'POST', body: { accountId: b.accountId } }),
    apiClient('/api/auth/account/switch', { method: 'POST', body: { accountId: a.accountId } }),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.equal(calls.length, 1);
});

test('refresh cannot adopt another account or context', async () => {
  adoptAccountContext(a);
  globalThis.fetch = async path => response(200, path.endsWith('/csrf') ? { csrfToken: 'anonymous' } : { context: b, csrfToken: 'new' });
  assert.equal((await refreshSession()).code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.equal(contextSnapshot().stale, true);
});

test('a refresh with no account binding is never accepted as a session', async () => {
  adoptAccountContext(a);
  globalThis.fetch = async path => response(200, path.endsWith('/csrf') ? { csrfToken: 'anonymous' } : { csrfToken: 'unbound' });
  const result = await refreshSession();
  assert.equal(result.ok, false);
  assert.equal(result.code, 'AUTH_SESSION_CONTRACT_INVALID');
  assert.deepEqual(contextSnapshot().context, a);
});

test('refresh timeout retains operation ID and account context for an explicit retry', async () => {
  adoptAccountContext(a);
  let attempts = 0;
  const operations = [];
  globalThis.fetch = async (path, init) => {
    if (path.endsWith('/csrf')) return response(200, { csrfToken: 'anonymous' });
    operations.push(JSON.parse(init.body).operationId);
    if (++attempts === 1) throw new Error('lost response');
    return response(200, { context: a, csrfToken: 'confirmed' });
  };
  assert.equal((await refreshSession()).status, 0);
  assert.deepEqual(contextSnapshot().context, a);
  assert.equal((await refreshSession()).ok, true);
  assert.equal(operations[0], operations[1]);
});

test('a transient refresh failure does not turn into a false logout or replay a mutation', async () => {
  adoptAccountContext(a);
  const paths = [];
  globalThis.fetch = async path => {
    paths.push(path);
    return path.endsWith('/csrf')
      ? response(200, { csrfToken: 'anonymous' })
      : response(path.endsWith('/refresh') ? 503 : 401, { code: 'AUTH_SERVICE_UNAVAILABLE' });
  };
  const result = await apiClient('/api/wallet/me');
  assert.equal(result.status, 503);
  assert.deepEqual(contextSnapshot().context, a);
  assert.equal(paths.filter(path => path === '/api/wallet/me').length, 1);
});

test('a stale tab cannot silently bootstrap or send business mutations', async () => {
  adoptAccountContext(a);
  invalidateAccountContext();
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response(200, {}); };
  assert.equal((await apiClient('/api/auth/me')).code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.equal((await apiClient('/api/requests/id/accept', { method: 'POST', body: {} })).code, 'AUTH_ACCOUNT_CONTEXT_CHANGED');
  assert.equal(calls, 0);
});

test('identifier normalization distinguishes primary email/password and phone/password without OTP login', () => {
  assert.deepEqual(identityPayload(' EXAMPLE@example.test '), { email: 'example@example.test' });
  assert.deepEqual(identityPayload('0901234567'), { phone: '+84901234567' });
  assert.deepEqual(identityPayload('+1 202 555 0177'), { phone: '+12025550177' });
  assert.throws(() => identityPayload('not-an-identity'));
});

test('callback parser never treats an ordinary access token as recovery proof', () => {
  assert.equal(callbackInput({ search: '?flow=id&code=opaque', hash: '#access_token=not-recovery&type=signup' }).recoveryAccessToken, '');
  assert.equal(callbackInput({ search: '?flow=id', hash: '#access_token=recovery-proof&type=recovery' }).recoveryAccessToken, 'recovery-proof');
});

test('callback parser rejects duplicated or ambiguous proof parameters before consuming a flow', () => {
  for (const location of [
    { search: '?flow=first&flow=second&code=opaque', hash: '' },
    { search: '?flow=id&code=first&code=second', hash: '' },
    { search: '?flow=id&code=opaque&token_hash=another-proof', hash: '' },
    { search: '?flow=id&code=opaque', hash: '#type=recovery&access_token=recovery-proof' },
    { search: '?flow=id', hash: '#type=recovery&type=signup&access_token=proof' },
  ]) assert.equal(callbackInput(location).providerError, true);
});

test('primary verification uses anonymous flow CSRF, not the old role session binding', async () => {
  adoptAccountContext(a);
  setSessionCsrf('old-role-csrf');
  const calls = [];
  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    return response(200, path.endsWith('/csrf') ? { csrfToken: 'flow-csrf' } : { state: 'primary_updated' });
  };
  const result = await apiClient('/api/auth/primary/verify', { method: 'POST', body: { flowId: a.accountId, otp: '123456' } });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map(call => call.path), ['/api/auth/csrf', '/api/auth/primary/verify']);
  assert.equal(calls[1].init.headers['X-CSRF-Token'], 'flow-csrf');
});

test('new account and method-link session results adopt the exact confirmed server context', async () => {
  for (const endpoint of ['/api/auth/accounts', '/api/auth/methods/email_password/link']) {
    clearApiSession();
    adoptAccountContext(a);
    setSessionCsrf('session');
    globalThis.fetch = async () => response(200, { state: 'authenticated', context: b, csrfToken: 'next' });
    assert.equal((await apiClient(endpoint, { method: 'POST', body: { operationId: crypto.randomUUID() } })).ok, true);
    assert.deepEqual(contextSnapshot().context, b);
  }
});

test('unlinking the active method ends the local account context without selecting a sibling method', async () => {
  adoptAccountContext(a);
  setSessionCsrf('session');
  const calls = [];
  globalThis.fetch = async path => { calls.push(path); return response(200, { state: 'reauthentication_required' }); };
  assert.equal((await apiClient('/api/auth/methods/google', { method: 'DELETE', body: { operationId: crypto.randomUUID() } })).ok, true);
  assert.equal(contextSnapshot().context, null);
  assert.deepEqual(calls, ['/api/auth/methods/google']);
});
