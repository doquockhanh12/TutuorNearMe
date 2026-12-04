import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '@babel/parser';
import { createSessionStore } from '../src/auth/sessionCore.js';
import { createAccountAuth } from '../src/auth/accountAuthCore.js';

const id = suffix => '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const response = (account = 1, context = 2) => ({ state: 'authenticated', user: { id: id(account), role: account === 1 ? 'learner' : 'tutor' },
  context: { accountId: id(account), context: id(context) }, tokens: { accessToken: 'app-access-fixture', refreshToken: 'app-refresh-fixture', expiresIn: 900 } });
function harness() {
  const data = new Map(); const storage = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => data.set(key, value), removeItem: async key => data.delete(key) };
  const store = createSessionStore(storage); const calls = [], opened = []; let sequence = 10;
  let handler = async () => response();
  const auth = createAccountAuth({ store, randomUUID: () => id(++sequence), supabaseOrigin: 'https://fixture.supabase.co',
    openURL: async url => { opened.push(url); }, request: async (path, options) => { calls.push({ path, options }); return handler(path, options); } });
  return { store, auth, data, calls, opened, setHandler: next => { handler = next; } };
}
test('native Auth source, screens and App parse without a direct Supabase business-session path', () => {
  for (const file of ['../App.js','../src/DemoApp.js','../src/NativeVerificationApp.js','../src/auth/AuthScreens.jsx','../src/auth/accountAuth.js','../src/auth/accountAuthCore.js','../src/auth/sessionCore.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(parse(source, { sourceType: 'module', plugins: ['jsx'] }));
    assert.doesNotMatch(source, /signInWithPassword|exchangeCodeForSession|supabase\.auth|getSupabaseSession/);
  }
  const app = readFileSync(new URL('../src/NativeVerificationApp.js', import.meta.url), 'utf8');
  assert.match(app, /Linking\.getInitialURL\(\)/); assert.match(app, /accountAuth\.finishCallback\(url\)/); assert.match(app, /provider\.resetAccount\(\)/);
});
test('email and phone signup use NestJS, a role and an operation ID without editable legal name', async () => {
  const h = harness();
  h.setHandler(async () => ({ state: 'verification_required', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20', nextStep: 'email_verification' }));
  await h.auth.signup({ method: 'email_password', email: 'fixture@example.test', password: 'fixture-password', role: 'tutor' });
  assert.equal(h.calls[0].path, '/api/auth/signup'); assert.equal(h.calls[0].options.authentication, 'none');
  assert.deepEqual(Object.keys(h.calls[0].options.json).sort(), ['email','method','operationId','password','role']);
  assert.equal((await h.store.snapshot()).session, null);
  assert.equal((await h.store.getFlow()).nextStep, 'email_verification');
  assert.equal([...h.data.values()].some(value => value.includes('fixture-password')), false);
});
test('only the exact native callback with its stored flow nonce can exchange an OAuth code', async () => {
  const h = harness();
  h.setHandler(async path => path.endsWith('/start') ? { authorizationUrl: 'https://fixture.supabase.co/auth/v1/authorize?provider=google', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20' } : response());
  await h.auth.startProvider('google');
  assert.equal(h.opened.length, 1); assert.equal(h.calls[0].options.json.channel, 'native');
  assert.equal(await h.auth.finishCallback('https://example.test/auth/callback?flow=' + id(5) + '&code=fixture-code'), false);
  await assert.rejects(h.auth.finishCallback('tutornearme://auth/callback?flow=' + id(6) + '&code=fixture-code'), { code: 'AUTH_CALLBACK_INVALID' });
  assert.equal(h.calls.length, 1);
  const accepted = await h.auth.finishCallback('tutornearme://auth/callback?flow=' + id(5) + '&code=fixture-code');
  assert.equal(accepted.state, 'authenticated');
  assert.equal(h.calls[1].options.json.flowNonce, 'native-fixture-nonce-at-least-20');
  assert.equal(await h.auth.finishCallback('tutornearme://auth/callback?flow=' + id(5) + '&code=fixture-code'), false);
  assert.equal(h.calls.length, 2, 'consumed code is not reused');
});
test('Facebook cannot be used for signup and unknown authorization origins are never opened', async () => {
  const h = harness();
  await assert.rejects(h.auth.startProvider('facebook', 'signup'), { code: 'AUTH_PROVIDER_NOT_ALLOWED' });
  assert.equal(h.calls.length, 0);
  h.setHandler(async () => ({ authorizationUrl: 'https://attacker.example/authorize', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20' }));
  await assert.rejects(h.auth.startProvider('google'), { code: 'AUTH_REDIRECT_INVALID' });
  assert.equal(h.opened.length, 0);
});
test('Google quick onboarding remains a pending identity and cannot authenticate a role locally', async () => {
  const h = harness();
  h.setHandler(async path => path.endsWith('/start') ? { authorizationUrl: 'https://fixture.supabase.co/auth/v1/authorize', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20' }
    : { state: 'onboarding_required', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20', nextStep: 'phone_required' });
  await h.auth.startProvider('google', 'signup');
  const result = await h.auth.finishCallback('tutornearme://auth/callback?flow=' + id(5) + '&code=fixture-code');
  assert.equal(result.state, 'onboarding_required'); assert.equal((await h.store.snapshot()).session, null);
  assert.equal((await h.store.getFlow()).nextStep, 'phone_required');
});
test('email PKCE confirmation is sent to the server flow instead of an SDK-created business session', async () => {
  const h = harness();
  await h.store.saveFlow({ flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20', nextStep: 'email_verification' }, 'signup');
  h.setHandler(async () => ({ state: 'verification_required', flowId: id(5), flowNonce: 'native-fixture-nonce-at-least-20', nextStep: 'phone_required' }));
  await h.auth.finishCallback('tutornearme://auth/callback?flow=' + id(5) + '&code=fixture-email-code');
  assert.equal(h.calls[0].path, '/api/auth/signup/verify'); assert.equal(h.calls[0].options.json.code, 'fixture-email-code');
  assert.equal((await h.store.snapshot()).session, null);
});
export { harness, response, id };
