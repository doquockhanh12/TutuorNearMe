/**
 * TutorNearMe real Auth smoke test: STAGING PROJECT ONLY.
 * Dry run: node test/staging-auth-smoke.mjs
 * Execute: node test/staging-auth-smoke.mjs --apply
 *
 * Required env: TNM_STAGING_PROJECT_REF, TNM_STAGING_WRITE_CONFIRM (for --apply),
 * TNM_STAGING_SERVICE_ROLE_KEY (staging-only legacy JWT), TNM_STAGING_ANON_KEY.
 * Never paste or commit secrets. Auth users are created via Admin REST, not SQL.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REF = 'axluynjbepziayabjlnv';
const AUTH_BASE_URL = 'https://' + REF + '.supabase.co';
const DEST = fileURLToPath(new URL('../../../artifacts/staging-test/auth-smoke.local.json', import.meta.url));
const apply = process.argv.includes('--apply');
assert.ok(process.argv.slice(2).every(v => v === '--apply'), 'Unrecognized argument');
assert.equal(process.env.TNM_STAGING_PROJECT_REF, REF, 'Refusing non-staging target');

function persist(data) {
  mkdirSync(dirname(DEST), { recursive: true });
  writeFileSync(DEST + '.tmp', JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(DEST + '.tmp', DEST);
}
function readClaims(jwt) {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
}
async function call(path, key, method = 'GET', body, bearer = key) {
  const response = await fetch(AUTH_BASE_URL + '/auth/v1' + path, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + bearer,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let data = {};
  try { data = await response.json(); } catch { /* fail via status */ }
  return { status: response.status, data };
}
function requireStatus(response, status, label) {
  if (response.status !== status)
    throw new Error(label + ': HTTP ' + response.status + '; see staging Auth logs');
}
async function lookupOwnedUser(key, email, marker) {
  for (let page = 1; page <= 10; page++) {
    const result = await call('/admin/users?page=' + page + '&per_page=100', key);
    requireStatus(result, 200, 'Admin user lookup');
    assert.ok(Array.isArray(result.data.users), 'Unexpected Admin API result');
    const found = result.data.users.find(u => u.email?.toLowerCase() === email);
    if (found) {
      assert.equal(found.app_metadata?.tnm_staging_smoke, marker,
        'Unowned or mismatched Auth identity; will not modify');
      return found;
    }
    if (result.data.users.length < 100) return null;
  }
  throw new Error('Cannot safely identify existing user beyond 10 pages');
}
async function main() {
  let state;
  if (existsSync(DEST)) {
    state = JSON.parse(readFileSync(DEST, 'utf8'));
    assert.equal(state.projectRef, REF);
    assert.deepEqual(state.accounts.map(a => a.role), ['learner', 'tutor']);
    assert.ok(state.accounts.every(a => a.email.endsWith('@example.test')));
  } else {
    const marker = 'tnm-staging-smoke-' + randomBytes(8).toString('hex');
    state = {
      projectRef: REF, marker, synthetic: true,
      warning: 'SYNTHETIC STAGING ONLY; DO NOT COMMIT',
      accounts: ['learner', 'tutor'].map(role => ({
        role,
        email: marker + '-' + role + '@example.test',
        password: 'TnmStaging!' + randomBytes(24).toString('base64url') + '9a',
      })),
    };
    persist(state); // Save unique credentials before any network write.
  }

  if (!apply) {
    console.log('DRY RUN: exact staging project ' + REF + ', two synthetic Auth identities.');
    console.log('No network writes. Credentials in ignored artifacts/staging-test.');
    return;
  }

  assert.equal(process.env.TNM_STAGING_WRITE_CONFIRM, REF, 'Explicit staging write approval missing');
  const serviceKey = process.env.TNM_STAGING_SERVICE_ROLE_KEY;
  const anonKey = process.env.TNM_STAGING_ANON_KEY;
  assert.ok(typeof serviceKey === 'string' && serviceKey.split('.').length === 3,
    'Use a staging-only LEGACY service_role JWT; never share in chat');
  assert.ok(typeof anonKey === 'string' && anonKey.length > 20, 'Staging anon/publishable key missing');
  requireStatus(await call('/admin/users?page=1&per_page=1', serviceKey), 200,
    'Staging-only service role preflight');

  for (const a of state.accounts) {
    const previous = await lookupOwnedUser(serviceKey, a.email, state.marker);
    if (previous) {
      a.authUserId = previous.id;
      console.log('Reusing owned ' + a.role + ' Auth identity');
    } else {
      const created = await call('/admin/users', serviceKey, 'POST', {
        email: a.email,
        password: a.password,
        email_confirm: true,
        app_metadata: { tnm_staging_smoke: state.marker, synthetic: true },
        user_metadata: { display_name: 'TEST ' + a.role, synthetic: true },
      });
      if (![200, 201].includes(created.status))
        throw new Error('Auth Admin create ' + a.role + ' HTTP ' + created.status);
      assert.ok(created.data?.id, 'Admin API returned no Auth ID');
      a.authUserId = created.data.id;
      console.log('Created synthetic ' + a.role + ' via Auth Admin API');
    }
    persist(state);
  }

  for (const a of state.accounts) {
    const rejected = await call('/token?grant_type=password', anonKey, 'POST',
      { email: a.email, password: a.password + '_wrong' });
    assert.ok([400, 401, 422].includes(rejected.status), 'Wrong password unexpectedly accepted');

    const login = await call('/token?grant_type=password', anonKey, 'POST',
      { email: a.email, password: a.password });
    requireStatus(login, 200, 'Real GoTrue login ' + a.role);
    assert.equal(login.data.user?.id, a.authUserId);
    const claims = readClaims(login.data.access_token);
    assert.equal(claims.sub, a.authUserId);
    assert.equal(claims.role, 'authenticated');
    assert.ok(/^[0-9a-f-]{36}$/i.test(claims.session_id), 'Missing session ID claim');

    const user = await call('/user', anonKey, 'GET', undefined, login.data.access_token);
    requireStatus(user, 200, 'GoTrue getUser ' + a.role);
    assert.equal(user.data?.id, a.authUserId);

    const refresh = await call('/token?grant_type=refresh_token', anonKey, 'POST',
      { refresh_token: login.data.refresh_token });
    requireStatus(refresh, 200, 'GoTrue refresh ' + a.role);
    assert.equal(readClaims(refresh.data.access_token).session_id, claims.session_id);

    a.lastVerifiedAt = new Date().toISOString();
    persist(state);
    console.log('PASS ' + a.role + ': wrong-password denial, login, claims, getUser, refresh.');
  }
  console.log('TWO AUTH USER SMOKE TESTS PASS. Verify session bindings in staging SQL.');
  console.log('No password, secret key, JWT or refresh token printed.');
}
main().catch(error => {
  console.error('STAGING AUTH SMOKE FAILED: ' + (error?.message ?? 'unknown'));
  process.exitCode = 1;
});