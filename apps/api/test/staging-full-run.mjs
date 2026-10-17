/**
 * TutorNearMe Cloud STAGING — one-command, resumable Auth + profiles integration run.
 * cd apps/api
 * node --env-file=.env.staging.local test/staging-full-run.mjs
 *
 * Uses only staging ref axluynjbepziayabjlnv. 40 synthetic accounts total:
 * reuses the two from staging-auth-smoke.mjs, then creates the other 38.
 * This script is intentionally NOT a substitute for NestJS HTTP/financial E2E.
 * Any such checks are reported NOT_RUN, never PASS.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REF = 'axluynjbepziayabjlnv';
const BASE = 'https://' + REF + '.supabase.co';
const OUTPUT = fileURLToPath(new URL('../../../artifacts/staging-test/full-run.local.json', import.meta.url));
const SMOKE = fileURLToPath(new URL('../../../artifacts/staging-test/auth-smoke.local.json', import.meta.url));
const REPORT = fileURLToPath(new URL('../../../artifacts/staging-test/full-run.report.json', import.meta.url));
const keyAdmin = process.env.TNM_STAGING_SERVICE_ROLE_KEY;
const keyPublic = process.env.TNM_STAGING_ANON_KEY;
const safe = error => (error?.message || String(error)).replace(/eyJ[A-Za-z0-9_.-]+/g, '[REDACTED_JWT]').replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]');
const report = {
  project: REF, runStarted: new Date().toISOString(),
  checks: {}, status: 'RUNNING',
  knownLimitations: [
    'Not an HTTP E2E test of the NestJS application or React frontend.',
    'Not a backend tnm_backend-role connection/RLS test.',
    'Does not fund wallets or simulate payment-provider events.',
    'Cloud session-binding table is not readable with service_role; separate privileged read-only SQL verification required.',
  ],
};
function checkpoint() {
  mkdirSync(dirname(REPORT), { recursive: true });
  const path = REPORT + '.tmp';
  writeFileSync(path, JSON.stringify(report, null, 2), { mode: 0o600 });
  renameSync(path, REPORT);
}
function persist(state) {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT + '.tmp', JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(OUTPUT + '.tmp', OUTPUT);
}
function jwtClaims(jwt) {
  assert.ok(typeof jwt === 'string' && jwt.split('.').length === 3, 'Invalid access token');
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
}
function failHTTP(response, label) {
  if (response.status < 200 || response.status >= 300)
    throw new Error(label + ' returned HTTP ' + response.status);
}
// /auth/v1/token is IP rate-limited (30 burst; token bucket refill).
// Space token requests instead of raising Supabase limits or forwarding fake IPs.
const TOKEN_REQUEST_INTERVAL_MS = 2500;
const MAX_RATE_LIMIT_RETRIES = 5;
let nextTokenRequestAt = 0;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function retryAfterMs(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 180000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(Math.max(0, date - Date.now()), 180000) : null;
}
async function request(path, { key = keyAdmin, token = key, method = 'GET', body, prefer, accept = 'application/json' } = {}) {
  const tokenRequest = method === 'POST' && path.startsWith('/auth/v1/token?');
  let retries = 0;
  for (;;) {
    if (tokenRequest) {
      const wait = Math.max(0, nextTokenRequestAt - Date.now());
      if (wait > 0) await pause(wait);
      nextTokenRequestAt = Date.now() + TOKEN_REQUEST_INTERVAL_MS;
    }
    const response = await fetch(BASE + path, {
      method,
      signal: AbortSignal.timeout(30000),
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + token,
        Accept: accept,
        ...(prefer ? { Prefer: prefer } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const retryAfter = response.headers.get('retry-after');
    const raw = await response.text();
    let data; try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (tokenRequest && response.status === 429 && retries < MAX_RATE_LIMIT_RETRIES) {
      const cooldown = retryAfterMs(retryAfter) ?? Math.min(10000 * 2 ** retries, 120000);
      if (report.checks.login) report.checks.login.rateLimitEvents++;
      retries++;
      console.log('Supabase Auth 429: respecting rate limit, retry ' + retries + '/' + MAX_RATE_LIMIT_RETRIES + '.');
      await pause(Math.max(TOKEN_REQUEST_INTERVAL_MS, cooldown));
      continue;
    }
    return { status: response.status, data };
  }
}

async function findExistingUser(email, ownerTag) {
  for (let page = 1; page <= 10; page++) {
    const response = await request('/auth/v1/admin/users?page=' + page + '&per_page=100');
    failHTTP(response, 'Admin list users');
    assert.ok(Array.isArray(response.data?.users), 'Malformed Admin list users response');
    const found = response.data.users.find(u => u.email?.toLowerCase() === email.toLowerCase());
    if (found) {
      assert.equal(found.app_metadata?.tnm_staging_smoke || found.app_metadata?.tnm_staging_full,
        ownerTag, 'Collision with nonfixture Auth identity');
      return found;
    }
    if (response.data.users.length < 100) return null;
  }
  throw new Error('Admin user list exceeds safe scan limit');
}
async function rest(table, params = '', opts = {}) {
  return request('/rest/v1/' + table + (params ? '?' + params : ''), opts);
}
function makeState() {
  if (existsSync(OUTPUT)) {
    const data = JSON.parse(readFileSync(OUTPUT, 'utf8'));
    assert.equal(data.projectRef, REF, 'Saved manifest is for a different project');
    assert.equal(data.accounts?.length, 40);
    assert.equal(new Set(data.accounts.map(x => x.email)).size, 40);
    return data;
  }
  if (!existsSync(SMOKE))
    throw new Error('Missing prior two-user smoke manifest: artifacts/staging-test/auth-smoke.local.json');
  const smoke = JSON.parse(readFileSync(SMOKE, 'utf8'));
  assert.equal(smoke.projectRef, REF);
  assert.deepEqual(smoke.accounts.map(a => a.role), ['learner','tutor']);
  assert.ok(smoke.accounts.every(a => a.authUserId && a.password && a.email.endsWith('@example.test')));
  const accounts = ['learner','tutor'].flatMap(role => Array.from({ length: 20 }, (_, index) => {
    if (index === 0) {
      const existing = smoke.accounts.find(x => x.role === role);
      return { role, ordinal: 1, email: existing.email, password: existing.password,
        ownerTag: smoke.marker, authUserId: existing.authUserId, kind: 'smoke' };
    }
    const n = index + 1;
    return { role, ordinal: n, email: 'tnm-stage-' + role + String(n).padStart(2, '0') + '@example.test',
      password: 'TnmStage!' + randomBytes(24).toString('base64url') + '9a',
      ownerTag: 'tnm-staging-full-v1', kind: 'full' };
  }));
  const data = { projectRef: REF, stageNamespace: 'tnm-staging-full-v1',
    warning: 'SYNTHETIC STAGING CREDENTIALS -- DO NOT COMMIT/SHARE', accounts };
  persist(data);
  return data;
}
async function main() {
  assert.equal(process.env.TNM_STAGING_PROJECT_REF, REF, 'Unsafe target ref');
  assert.equal(process.env.TNM_STAGING_WRITE_CONFIRM, REF, 'Staging write confirmation missing');
  assert.ok(typeof keyAdmin === 'string' && keyAdmin.split('.').length === 3,
    'Staging-only LEGACY service_role JWT required');
  assert.ok(typeof keyPublic === 'string' && keyPublic.length >= 20, 'Staging publishable key required');

  report.checks.preflight = 'RUNNING'; checkpoint();
  const admin = await request('/auth/v1/admin/users?page=1&per_page=1');
  failHTTP(admin, 'Staging Admin API preflight');
  const schemaCheck = await rest('users', 'select=id&limit=0');
  failHTTP(schemaCheck, 'Staging public.users Data API preflight');
  report.checks.preflight = 'PASS'; checkpoint();

  const state = makeState();
  report.checks.auth_users = { target:40, created:0, reused:0, verified:0 };
  report.checks.application_profiles = { target:40, passed:0 };
  const previouslyVerified = state.accounts.filter(a => typeof a.verifiedAt === 'string' && Number.isFinite(Date.parse(a.verifiedAt)));
  report.checks.login = { target:40, passed:previouslyVerified.length, resumed:previouslyVerified.length,
    wrongPasswordSamples:previouslyVerified.filter(a => a.ordinal === 1).length,
    rateLimitEvents:0, tokenSpacingMs:TOKEN_REQUEST_INTERVAL_MS };
  checkpoint();

  // Idempotent Auth creation: never overwrite non-owned or existing nonfixture identities.
  for (const a of state.accounts) {
    const old = await findExistingUser(a.email, a.ownerTag);
    if (old) {
      if (a.authUserId) assert.equal(a.authUserId, old.id, 'Unexpected Auth ID change');
      a.authUserId = old.id;
      report.checks.auth_users.reused++;
    } else {
      const created = await request('/auth/v1/admin/users', { method:'POST', body: {
        email:a.email, password:a.password, email_confirm:true,
        app_metadata: a.kind === 'smoke'
          ? { tnm_staging_smoke:a.ownerTag, synthetic:true }
          : { tnm_staging_full:a.ownerTag, synthetic:true },
        user_metadata:{ display_name:'TEST ' + a.role + String(a.ordinal).padStart(2,'0'), synthetic:true },
      }});
      failHTTP(created, 'Auth creation ' + a.role + a.ordinal);
      assert.ok(created.data?.id, 'Auth ID missing after creation');
      a.authUserId = created.data.id;
      report.checks.auth_users.created++;
    }
    persist(state);
    report.checks.auth_users.verified++;
    if (a.ordinal % 5 === 0) checkpoint();
    await pause(100);
  }
  report.checks.auth_users.status = 'PASS'; checkpoint();

  // Read-only verification of profiles already provisioned with a staging-only
  // privileged, validated DB transaction. Do NOT widen service_role privileges.
  for (const a of state.accounts) {
    const filter = 'auth_user_id=eq.' + encodeURIComponent(a.authUserId) + '&select=id,auth_user_id,role,email';
    let found = await rest('users', filter);
    failHTTP(found, 'Application user query');
    if (!Array.isArray(found.data)) throw new Error('Malformed application user response');
    if (found.data.length === 0) {
      throw new Error('Application profile missing after staged privileged provisioning; refusing direct REST writes. Check staging SQL provisioning.');
    }
    assert.equal(found.data.length, 1, 'Duplicate app user');
    const u = found.data[0];
    assert.equal(u.auth_user_id, a.authUserId);
    assert.equal(u.role, a.role, 'Application role mismatch');
    assert.equal(u.email?.toLowerCase(), a.email);
    a.appUserId = u.id;
    const table = a.role === 'learner' ? 'learner_profiles' : 'tutor_profiles';
    const profile = await rest(table, 'user_id=eq.' + encodeURIComponent(a.appUserId) + '&select=user_id');
    failHTTP(profile, 'Profile lookup ' + table);
    if (!Array.isArray(profile.data)) throw new Error('Malformed profile query');
    assert.equal(profile.data.length, 1,
      'Expected exactly one pre-provisioned ' + table + ' record; refusing direct REST writes');
    persist(state);
    report.checks.application_profiles.passed++;
    if (a.ordinal % 5 === 0) checkpoint();
  }
  report.checks.application_profiles.status = 'PASS'; checkpoint();

  // Actual GoTrue sessions and refresh tokens for all identities.
  for (const a of state.accounts) {
    // Already completed accounts were verified end-to-end on an earlier run.
    // Do not generate new sessions for them just because another account hit 429.
    if (typeof a.verifiedAt === 'string' && Number.isFinite(Date.parse(a.verifiedAt))) continue;
    // Negative-password flow is security-tested once per role, not 40 times.
    if (a.ordinal === 1) {
      const rejected = await request('/auth/v1/token?grant_type=password',{
        key:keyPublic,method:'POST',body:{email:a.email,password:a.password+'_wrong'}});
      assert.ok([400,401,422].includes(rejected.status), 'Wrong password unexpectedly accepted');
      report.checks.login.wrongPasswordSamples++;
    }
    const login = await request('/auth/v1/token?grant_type=password',{
      key:keyPublic,method:'POST',body:{email:a.email,password:a.password}});
    failHTTP(login, 'GoTrue login');
    assert.equal(login.data?.user?.id,a.authUserId);
    const claims=jwtClaims(login.data?.access_token);
    assert.equal(claims.sub,a.authUserId);
    assert.equal(claims.role,'authenticated');
    assert.ok(typeof claims.session_id==='string');
    const user=await request('/auth/v1/user',{key:keyPublic,token:login.data.access_token});
    failHTTP(user, 'Authenticated GoTrue user endpoint');
    assert.equal(user.data?.id,a.authUserId);
    const refreshed=await request('/auth/v1/token?grant_type=refresh_token',{
      key:keyPublic,method:'POST',body:{refresh_token:login.data.refresh_token}});
    failHTTP(refreshed, 'Refresh token');
    assert.equal(jwtClaims(refreshed.data.access_token).session_id,claims.session_id,
      'Refresh unexpectedly changed session');
    a.verifiedAt=new Date().toISOString();
    // Never persist JWT or refresh tokens.
    persist(state);
    report.checks.login.passed++;
    if (report.checks.login.passed % 5 === 0) {
      checkpoint();
      console.log('Auth tests passed: ' + report.checks.login.passed + '/40.');
    }
  }
  assert.equal(report.checks.login.passed, 40, 'Not all Auth users verified');
  report.checks.login.status='PASS'; checkpoint();

  const tagged = await rest('users','select=id,auth_user_id,role,metadata&metadata->>fixture_namespace=eq.'+
    encodeURIComponent(state.stageNamespace));
  failHTTP(tagged,'Final application-profile count');
  assert.equal(tagged.data?.length,40,'Expected exactly 40 synthetic app users');
  assert.equal(tagged.data.filter(x=>x.role==='learner').length,20);
  assert.equal(tagged.data.filter(x=>x.role==='tutor').length,20);
  report.checks.profile_aggregate='PASS';
  report.checks.nestjs_e2e='NOT_RUN';
  report.checks.finance_e2e='NOT_RUN';
  report.checks.concurrent_transactions='NOT_RUN';
  report.checks.backend_role_rls='NOT_RUN';
  report.checks.cloud_binding_sql='NEEDS_SUPABASE_SQL';
  report.status='PARTIAL_PASS'; report.finishedAt=new Date().toISOString();checkpoint();
  console.log('STAGING 40/40 AUTH + PROFILES + GoTrue SMOKE PASS');
  console.log('Remaining E2E: NestJS, finance, concurrency, backend RLS, binding SQL. See sanitized local report.');
}
main().catch(error=>{
  report.status='FAIL_OR_INCOMPLETE';
  report.error=safe(error);
  report.finishedAt=new Date().toISOString();
  checkpoint();
  console.error('STAGING RUN STOPPED: '+report.error);
  console.error('Progress kept in Git-ignored artifacts/staging-test/. Rerun the same command to resume.');
  process.exitCode=1;
});