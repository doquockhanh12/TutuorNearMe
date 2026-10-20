// A genuine provider token is held only in memory until its real expiration.
import assert from 'node:assert/strict';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
const r = await createStagingRuntime({ testRun: 'p0-closeout-20261019T052200-token-expiry' });
try {
  await r.login(r.learner);
  const value = [...r.learner.jar.values()].find(v => v.split('.').length === 3);
  assert.ok(value, 'Actual login access cookie required');
  const claims = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString());
  assert.equal(claims.iss, `https://${r.project}.supabase.co/auth/v1`);
  assert.ok(Number.isInteger(claims.exp));
  await r.call(null, 'wallet/me', 200, undefined, { headers: { Authorization: `Bearer ${value}` } });
  const remaining = claims.exp * 1000 + 10000 - Date.now();
  assert.ok(remaining > 0 && remaining <= 3700000, 'Unexpected provider expiry; no clock or claims are changed');
  r.record('Real signed access token valid before expiry; waiting without refresh', 'PASS', { expiresAt: new Date(claims.exp * 1000).toISOString(), waitSeconds: Math.ceil(remaining / 1000) });
  await r.wait(remaining);
  const denied = await r.call(null, 'wallet/me', 401, undefined, { headers: { Authorization: `Bearer ${value}` } });
  r.record('Genuine Supabase-signed token expired by server time and was denied', 'PASS', { code: denied.data?.code, requestId: denied.requestId });
  r.learner.csrf = (await r.call(r.learner, 'auth/csrf', 200)).data.csrfToken;
  const refreshed = (await r.call(r.learner, 'auth/refresh', 200, {})).data;
  r.learner.csrf = refreshed.csrfToken;
  await r.call(r.learner, 'wallet/me', 200);
} catch (error) {
  r.record('Token expiry closeout failed', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 200) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
