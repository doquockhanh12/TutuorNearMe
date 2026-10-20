import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';

const root = new URL('../../../', import.meta.url);
const credentials = new URL('../.env.staging.admin-tests.local', import.meta.url);
const secret = dotenv.parse(fs.readFileSync(new URL('../.env.staging.super-admin.local', import.meta.url)));
assert.ok(secret.AUTH_STAGING_SUPER_ADMIN_PASSWORD, 'Super Admin credential required');
const cli = fileURLToPath(new URL('node_modules/@supabase/cli-windows-x64/bin/supabase.exe', root));
await promisify(execFile)('git', ['check-ignore', fileURLToPath(credentials)], { cwd: fileURLToPath(root), windowsHide: true });
const r = await createStagingRuntime({ testRun: process.env.TNM_E2E_RUN ?? 'p0-closeout-20261019T052200' });
const observe = async email => {
  assert.match(email, /^(?:dquockhanh2005\+tnm-admin0[2-6]@gmail\.com|24520779@gm\.uit\.edu\.vn)$/);
  const query = `SELECT a.id AS auth_id,a.email,a.email_confirmed_at IS NOT NULL AS confirmed,u.id AS app_id,u.role,u.status
    FROM (SELECT '${email}'::text AS email) target LEFT JOIN auth.users a ON lower(a.email)=target.email
    LEFT JOIN public.users u ON lower(u.email)=target.email`;
  const { stdout } = await promisify(execFile)(cli, ['db', 'query', '--linked', '--project-ref', r.project, '--output', 'json', query],
    { cwd: fileURLToPath(root), windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  const rows = JSON.parse(stdout).rows;
  assert.equal(rows.length, 1, 'Duplicate identity requires operator reconciliation');
  return rows[0];
};
const superAdmin = { role: 'super_admin', account: { email: '24520779@gm.uit.edu.vn', password: secret.AUTH_STAGING_SUPER_ADMIN_PASSWORD }, jar: new Map(), csrf: null };
r.clients.superAdmin = superAdmin;
try {
  assert.equal(r.project, 'axluynjbepziayabjlnv');
  const owner = await observe(superAdmin.account.email);
  assert.equal(owner.role, 'super_admin'); assert.equal(owner.status, 'active'); assert.equal(owner.confirmed, true);
  await r.login(superAdmin);
  await r.call(superAdmin, 'super-admin/admins?limit=20&page=1', 200);
  await r.call(superAdmin, 'admin/finance', 403);
  await r.call(superAdmin, 'wallet/me', 403);
  const verified = [];
  for (let n = 2; n <= 6; n++) {
    const number = String(n).padStart(2, '0');
    const email = `dquockhanh2005+tnm-admin${number}@gmail.com`;
    const saved = dotenv.parse(fs.readFileSync(credentials));
    let password = saved[`AUTH_STAGING_ADMIN${number}_PASSWORD`];
    const existing = await observe(email);
    if (existing.auth_id || existing.app_id) {
      assert.ok(password && existing.auth_id && existing.app_id && existing.confirmed && existing.role === 'admin' && existing.status === 'active',
        'Existing identity needs reconciliation; do not recreate or reset passwords');
    } else {
      assert.ok(!password, 'Saved credential without identity requires reconciliation');
      if (n === 5) await r.wait(61000);
      password = randomBytes(24).toString('base64url') + 'aA1!';
      assert.ok(password.length >= 20 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password));
      assert.equal(r.project, 'axluynjbepziayabjlnv');
      const result = await r.request(superAdmin, 'POST', 'super-admin/admins', { body: { email, fullName: `TNM Staging Admin ${number}`, password } });
      r.record(`Provision ${email}`, result.status === 201 ? 'PASS' : 'FAIL', { actualStatus: result.status, code: result.data?.code, requestId: result.requestId });
      const actual = await observe(email);
      r.save(`admin${number}-identity.json`, actual);
      // An uncertain upstream write is inspected once, never blindly retried or deleted.
      assert.ok(actual.auth_id && actual.app_id && actual.confirmed && actual.role === 'admin' && actual.status === 'active',
        'Provisioning not confirmed; preserve upstream state and reconcile before retry');
      assert.ok(result.status === 201 || result.data?.code === 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED');
      fs.appendFileSync(credentials, `AUTH_STAGING_ADMIN${number}_EMAIL=${email}\nAUTH_STAGING_ADMIN${number}_PASSWORD=${password}\n`, { mode: 0o600 });
    }
    const client = { role: 'admin', account: { email, password }, jar: new Map(), csrf: null };
    r.clients[`admin${number}`] = client;
    await r.login(client);
    await r.call(client, 'auth/me', 200);
    await r.call(client, 'admin/dashboard', 200);
    await r.call(client, 'admin/finance', 200);
    await r.call(client, 'super-admin/admins', 403);
    await r.call(client, 'wallet/me', 403);
    verified.push({ email, role: 'admin', status: 'active', login: 'PASS', adminAccess: 'PASS', superAdminDenied: 'PASS', userId: client.account.appUserId });
    r.save('admin-provisioning.json', { project: r.project, verified });
  }
  const list = (await r.call(superAdmin, 'super-admin/admins?limit=20&page=1', 200)).data;
  assert.equal(list.meta.total, 6);
  await r.integrity('After genuine Super Admin provisioning');
} catch (error) {
  r.record('Admin closeout stopped without bypassing authorization', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 200) : undefined });
  process.exitCode = 1;
} finally { await r.close(); }
