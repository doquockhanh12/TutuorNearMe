import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { afterEach, test } from 'node:test';

import { adoptAccountContext, apiClient, clearApiSession, contextSnapshot, setSessionCsrf } from '../../src/api/client.js';

const originalFetch = globalThis.fetch;
const learner = {
  accountId: '11000000-0000-4000-8000-000000000001',
  context: '11000000-0000-4000-8000-000000000002',
};

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearApiSession();
});

for (const [endpoint, code] of [
  ['/api/auth/password/change', 'AUTH_INVALID_CREDENTIALS'],
  ['/api/auth/primary/start', 'AUTH_REAUTHENTICATION_REQUIRED'],
]) {
  test(`T-API-205 / TF-SESSION-02 returns ${code} to the form and retains the selected role`, async () => {
    const originalWindow = globalThis.window;
    const events = [];
    const calls = [];
    globalThis.window = { dispatchEvent: event => events.push(event.type) };
    adoptAccountContext(learner);
    setSessionCsrf('s1-fixture-session');
    globalThis.fetch = async (path, init) => {
      calls.push({ path, init });
      return Response.json({ code }, { status: 401 });
    };
    try {
      const result = await apiClient(endpoint, { method: 'POST', body: { operationId: crypto.randomUUID() } });
      assert.equal(result.status, 401);
      assert.equal(result.code, code);
      assert.deepEqual(contextSnapshot().context, learner);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].init.headers['X-CSRF-Token'], 's1-fixture-session');
      assert.deepEqual(events, []);
    } finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
  });
}

test('TF-SESSION-03 adapter checkpoint: five expired reads share one refresh and replay with the same context', async () => {
  adoptAccountContext(learner);

  const endpoint = '/api/auth/restrictions';
  const readFixture = { active: [], history: [] };
  const calls = [];
  const initial = Promise.withResolvers();
  const refreshStarted = Promise.withResolvers();
  const finishRefresh = Promise.withResolvers();
  let expiredReads = 0;
  let refreshed = false;

  globalThis.fetch = async (path, init) => {
    calls.push({ path, init });
    if (path === '/api/auth/csrf') return Response.json({ csrfToken: 's1-anonymous-fixture' });
    if (path === '/api/auth/refresh') {
      refreshStarted.resolve();
      await finishRefresh.promise;
      refreshed = true;
      return Response.json({ context: learner, csrfToken: 's1-rotated-fixture' });
    }
    assert.equal(path, endpoint);
    if (refreshed) return Response.json(readFixture);
    expiredReads += 1;
    if (expiredReads === 5) initial.resolve();
    return Response.json({ code: 'AUTH_SESSION_EXPIRED' }, { status: 401 });
  };

  const reads = Array.from({ length: 5 }, () => apiClient(endpoint));
  try {
    await Promise.all([initial.promise, refreshStarted.promise]);
    await setImmediate();
    assert.equal(calls.filter(({ path }) => path === '/api/auth/refresh').length, 1);
  } finally {
    finishRefresh.resolve();
  }

  for (const result of await Promise.all(reads)) {
    assert.equal(result.ok, true);
    assert.deepEqual(result.data, readFixture);
  }
  assert.equal(calls.filter(({ path }) => path === endpoint).length, 10);
  assert.equal(calls.filter(({ path }) => path === '/api/auth/csrf').length, 1);
  const refreshCalls = calls.filter(({ path }) => path === '/api/auth/refresh');
  assert.equal(refreshCalls.length, 1);
  assert.equal(refreshCalls[0].init.method, 'POST');
  assert.match(JSON.parse(refreshCalls[0].init.body).operationId, /^[a-f0-9-]{36}$/);
  assert.equal(refreshCalls[0].init.headers['X-CSRF-Token'], 's1-anonymous-fixture');
  for (const { init } of calls) {
    assert.equal(init.headers['X-Account-Id'], learner.accountId);
    assert.equal(init.headers['X-Account-Context'], learner.context);
  }
});
