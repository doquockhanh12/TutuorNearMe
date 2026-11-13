import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionStore } from '../src/auth/sessionCore.js';
import { createAccountAuth } from '../src/auth/accountAuthCore.js';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const nonce = 'a'.repeat(43);
const response = (account = 1, context = 2) => ({ state: 'authenticated', user: { id: id(account), role: account === 1 ? 'learner' : 'tutor' },
  context: { accountId: id(account), context: id(context) }, tokens: { accessToken: `app-access-${account}`, refreshToken: `app-refresh-${account}`, expiresIn: 900 } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function harness({ now = () => Date.now(), setItem } = {}) {
  const data = new Map();
  const storage = { getItem: async key => data.get(key) ?? null,
    setItem: setItem ?? (async (key, value) => { data.set(key, value); }), removeItem: async key => { data.delete(key); } };
  const store = createSessionStore(storage, { now }); const calls = []; let sequence = 10;
  let handler = async () => response();
  const auth = createAccountAuth({ store, now, randomUUID: () => id(++sequence), openURL: async () => {}, supabaseOrigin: 'https://fixture.supabase.co',
    request: async (path, options) => { calls.push({ path, options }); return handler(path, options); } });
  return { store, auth, calls, data, storage, setHandler: next => { handler = next; } };
}

test('persisted session is untrusted on cold start until the bound account is validated', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  const restarted = createSessionStore(h.storage);
  const saved = await restarted.snapshot();
  assert.equal(restarted.publicState().session.validated, false);
  await restarted.markValidated({ user: response().user, context: response().context }, saved.generation);
  assert.equal(restarted.publicState().session.validated, true);
});
test('legacy Supabase session is removed, never promoted to a V5 business session', async () => {
  const h = harness(); h.data.set('tnm.auth.session', JSON.stringify({ access_token: 'legacy-supabase' }));
  assert.equal((await h.store.snapshot()).session, null); assert.equal(h.data.has('tnm.auth.session'), false);
});
test('refresh is single-flight and a lost response reuses the exact operation and token', async () => {
  let time = 100000;
  const h = harness({ now: () => time }); await h.store.commit(response(), 0); time += 880000;
  h.setHandler(async () => { throw new Error('network-lost'); });
  const first = h.auth.refresh(), second = h.auth.refresh(); assert.equal(first, second);
  await assert.rejects(first, /network-lost/);
  h.setHandler(async () => ({ ...response(), tokens: { ...response().tokens, refreshToken: 'rotated-fixture' } }));
  await h.auth.refresh();
  assert.deepEqual(h.calls[0].options.json, h.calls[1].options.json);
  assert.equal(h.calls[0].options.authentication, 'none');
  assert.equal((await h.store.snapshot()).session.pendingRefresh, null);
});
test('refresh response cannot silently switch role or account context', async () => {
  const h = harness(); await h.store.commit(response(), 0); h.setHandler(async () => response(3, 4));
  await assert.rejects(h.auth.refresh(), { code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  assert.equal((await h.store.snapshot()).session.user.id, id(1));
});
test('account switch notifies sensitive-state listeners before dispatch and discards old responses', async () => {
  const h = harness(); await h.store.commit(response(), 0); const captured = await h.store.snapshot(); const events = [];
  h.store.subscribe(event => events.push(event));
  h.setHandler(async () => { assert.equal(events[0], 'context-changing'); return response(3, 4); });
  await h.auth.switchAccount(id(3), 'tutor-role-password');
  assert.equal(h.store.isCurrent(captured.generation), false);
  assert.equal((await h.store.snapshot()).session.user.id, id(3));
  assert.equal([...h.data.values()].some(value => value.includes('tutor-role-password')), false);
});
test('a concurrent clear cannot leave a delayed stale token write in SecureStore', async () => {
  const entered = deferred(), finish = deferred(); const data = new Map();
  const h = harness({ setItem: async (key, value) => { entered.resolve(); await finish.promise; data.set(key, value); } });
  h.storage.removeItem = async key => { data.delete(key); };
  await h.store.snapshot();
  const committing = h.store.commit(response(), 0); await entered.promise;
  const cleared = h.store.clear(); finish.resolve();
  await assert.rejects(committing, { code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' }); await cleared;
  assert.equal(data.has('tnm.auth.v5.account'), false); assert.equal((await h.store.snapshot()).session, null);
});
test('logout-all is account-scoped and clears local secrets even when the network fails', async () => {
  const h = harness(); await h.store.commit(response(), 0); h.setHandler(async () => { throw new Error('network'); });
  await assert.rejects(h.auth.logout(true), /network/);
  assert.equal(h.calls[0].path, '/api/auth/logout-all');
  assert.deepEqual(Object.keys(h.calls[0].options.json), ['operationId']);
  assert.equal(h.calls[0].options.sessionSnapshot.session.user.id, id(1));
  assert.equal((await h.store.snapshot()).session, null);
});
test('recovery response does not grant authority, and reset does not clear a sibling account session', async () => {
  const h = harness(); await h.store.commit(response(3, 4), 0);
  h.setHandler(async path => path.endsWith('/forgot') ? { state: 'verification_required', flowId: id(5), flowNonce: nonce } : { state: 'complete' });
  await h.auth.forgotPassword('fixture@example.test', 'learner');
  await h.auth.resetPassword('new-learner-password', { otp: '123456' });
  assert.equal(h.calls[0].options.json.role, 'learner');
  assert.equal(h.calls[1].options.json.flowNonce, nonce);
  assert.equal((await h.store.snapshot()).session.user.id, id(3));
  assert.equal(await h.store.getFlow(), null);
});
test('flow-status refresh uses a nonce header and has no business bearer credential', async () => {
  const h = harness(); await h.store.saveFlow({ flowId: id(5), flowNonce: nonce }, 'signup');
  h.setHandler(async () => ({ state: 'verification_required', flowId: id(5), nextStep: 'phone_required' }));
  assert.equal((await h.auth.getPendingFlow()).nextStep, 'phone_required');
  assert.equal(h.calls[0].path, `/api/auth/flows/${id(5)}`);
  assert.equal(h.calls[0].options.flowProof, nonce); assert.equal(h.calls[0].options.authentication, 'none');
});

test('phone-only provider linking waits for SMS and preserves the exact flow and source context through OAuth', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  h.setHandler(async () => ({ state: 'verification_required', flowId: id(5), flowNonce: nonce,
    nextStep: 'phone_verification', verificationTarget: 'current_phone' }));
  const pending = await h.auth.linkMethod('google', undefined, 'current-role-password');
  assert.equal(pending.nextStep, 'phone_verification');
  assert.equal(h.calls[0].options.json.currentPassword, 'current-role-password');
  assert.equal((await h.store.getFlow()).kind, 'oauth');
  h.setHandler(async () => ({ flowId: id(5), authorizationUrl: 'https://fixture.supabase.co/auth/v1/authorize' }));
  assert.equal((await h.auth.verifySignup({ otp: '123456' })).state, 'redirecting');
  const flow = await h.store.getFlow();
  assert.equal(flow.id, id(5)); assert.equal(flow.nonce, nonce); assert.equal(flow.intent, 'link');
  assert.equal(flow.provider, 'google'); assert.deepEqual(flow.sourceContext, response().context);
  assert.equal([...h.data.values()].some(value => value.includes('current-role-password')), false);
});

test('a phone-verification response cannot redirect native OAuth to an untrusted origin', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  await h.store.saveFlow({ flowId: id(5), flowNonce: nonce }, 'oauth', { provider: 'google', intent: 'link' });
  h.setHandler(async () => ({ flowId: id(5), authorizationUrl: 'https://attacker.example.test/steal' }));
  await assert.rejects(h.auth.verifySignup({ otp: '123456' }), { code: 'AUTH_REDIRECT_INVALID' });
  assert.equal((await h.store.getFlow()).nonce, nonce);
});
test('duplicate callback params or OAuth token fragments are never exchanged', async () => {
  const h = harness(); await h.store.saveFlow({ flowId: id(5), flowNonce: nonce }, 'oauth');
  for (const query of [`flow=${id(5)}&flow=${id(6)}&code=valid-code`, `flow=${id(5)}&code=valid-code&code=second-code`,
    `flow=${id(5)}&code=valid-code#access_token=not-a-business-credential`]) {
    await assert.rejects(h.auth.finishCallback(`tutornearme://auth/callback?${query}`), { code: 'AUTH_CALLBACK_INVALID' });
  }
  assert.equal(h.calls.length, 0);
});
test('primary-change callbacks use their own server workflow and never signup verification', async () => {
  const h = harness(); await h.store.saveFlow({ flowId: id(5), flowNonce: nonce }, 'primary');
  h.setHandler(async () => ({ state: 'complete' }));
  await h.auth.finishCallback(`tutornearme://auth/callback?flow=${id(5)}&code=valid-primary-code`);
  assert.equal(h.calls[0].path, '/api/auth/primary/verify'); assert.equal(await h.store.getFlow(), null);
});
test('linking the first password accepts only the new account session returned by the backend', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  h.setHandler(async () => ({ ...response(), tokens: { ...response().tokens, accessToken: 'new-method-session' } }));
  await h.auth.linkMethod('email_password', 'new-role-password');
  assert.equal((await h.store.snapshot()).session.tokens.accessToken, 'new-method-session');
  assert.equal((await h.store.snapshot()).session.user.id, id(1));
  assert.equal([...h.data.values()].some(value => value.includes('new-role-password')), false);
});
test('unlinking the active method clears its app session when the backend requires reauthentication', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  h.setHandler(async () => ({ state: 'reauthentication_required' }));
  await h.auth.unlinkMethod('email_password');
  assert.equal((await h.store.snapshot()).session, null);
  assert.equal(h.calls[0].path, '/api/auth/methods/email_password');
  assert.equal(h.calls[0].options.sessionSnapshot.session.user.id, id(1));
});
test('primary phone proof retains the explicit current-phone verification target from the backend', async () => {
  const h = harness(); await h.store.commit(response(), 0);
  h.setHandler(async () => ({ state: 'verification_required', flowId: id(5), flowNonce: nonce,
    nextStep: 'phone_verification', verificationTarget: 'current_phone' }));
  await h.auth.startPrimaryChange('email', 'new-primary@example.test');
  assert.equal((await h.store.getFlow()).verificationTarget, 'current_phone');
});
