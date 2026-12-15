import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import * as fixture from './v4/s4-e07-fixture.mjs';

const action = 'super_admin.settings.platform_fee.update';

test('Super Admin settings concurrency, audit and role boundaries', { timeout: 240_000 }, async () => {
  await fixture.prepare();
  const { db, live, learner, tutor, openAdmin, responseFor } = fixture;
  const admin = await openAdmin();
  const id = randomUUID(), uid = randomUUID();
  const email = `system-test-${uid}@example.test`, password = `fixture-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')).href);
  await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES($1,'authenticated','authenticated',$2,now(),'12025550792',now(),now(),now())`, [uid, email]);
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    VALUES($1,$2,'super_admin',$3,'Quản trị hệ thống kiểm thử','Quản trị hệ thống kiểm thử')`, [id, uid, `sa_sys_${id.replaceAll('-', '').slice(0, 18)}`]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [id, await hashAccountPassword(password)]);
  await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [id, createHash('sha256').update(email).digest('hex')]);
  const context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const csrf = await page.request.get('/api/auth/csrf');
    expect(csrf.status()).toBe(200);
    const login = await page.request.post('/api/auth/login', { headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role: 'super_admin' } });
    expect(login.status()).toBe(200);
    const meResponse = await page.request.get('/api/auth/me');
    expect(meResponse.status()).toBe(200);
    const me = await meResponse.json();
    expect(me.user.role).toBe('super_admin');
    expect(me.context.accountId).toBe(id);
    const headers = { 'X-Account-Id': id, 'X-Account-Context': me.context.context };

    const initialResponse = responseFor(page, 'GET', '/api/super-admin/settings');
    await page.goto('/super-admin/settings');
    const initialGet = await initialResponse;
    expect(initialGet.status()).toBe(200);
    expect(initialGet.headers()['cache-control']).toContain('no-store');
    const initial = await initialGet.json();
    expect(Object.keys(initial).sort()).toEqual(['accountSafety', 'platformFeeBps', 'revision', 'updatedAt']);
    expect(Number.isInteger(initial.platformFeeBps)).toBe(true);
    expect(initial.accountSafety).toEqual({ editable: false });
    await expect(page.getByRole('heading', { name: 'Phí nền tảng tiêu chuẩn' })).toBeVisible();
    await expect(page.getByLabel('Phí nền tảng (%)')).toHaveValue(String(initial.platformFeeBps / 100));

    const tokenResponse = await page.request.get('/api/auth/csrf/session', { headers });
    expect(tokenResponse.status()).toBe(200);
    const mutationHeaders = { ...headers, Origin: live.origin, 'X-CSRF-Token': (await tokenResponse.json()).csrfToken };
    const raceReason = `Kiểm tra revision đồng thời ${randomUUID()}`;
    const requests = [1234, 2345].map(platformFeeBps => page.request.patch('/api/super-admin/settings', {
      headers: mutationHeaders, data: { platformFeeBps, revision: initial.revision, reason: raceReason },
    }));
    const replies = await Promise.all(requests);
    expect(replies.map(reply => reply.status()).sort()).toEqual([200, 409]);
    const winner = await replies.find(reply => reply.status() === 200).json();
    expect([1234, 2345]).toContain(winner.platformFeeBps);
    expect(winner.revision).not.toBe(initial.revision);
    expect((await replies.find(reply => reply.status() === 409).json()).code).toBe('SYSTEM_SETTINGS_STALE_REVISION');
    const auditRows = await db.query('SELECT actor_user_id, before_data, after_data, metadata FROM public.audit_logs WHERE action=$1 AND actor_user_id=$2 AND metadata->>\'reason\'=$3', [action, id, raceReason]);
    expect(auditRows.rows).toHaveLength(1);
    expect(auditRows.rows[0]).toMatchObject({ actor_user_id: id, before_data: { platformFeeBps: initial.platformFeeBps, revision: initial.revision }, after_data: { platformFeeBps: winner.platformFeeBps, revision: winner.revision } });

    await page.getByLabel('Phí nền tảng (%)').fill('12.34');
    await page.getByLabel('Lý do thay đổi').fill('Kiểm tra cấu hình cũ và chuyển đổi phần trăm chính xác.');
    let save = responseFor(page, 'PATCH', '/api/super-admin/settings');
    await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
    expect((await save).status()).toBe(409);
    await expect(page.getByRole('alert')).toContainText('Cấu hình đã thay đổi');
    await expect(page.getByRole('button', { name: 'Lưu cấu hình' })).toBeDisabled();
    const refreshed = responseFor(page, 'GET', '/api/super-admin/settings');
    await page.getByRole('button', { name: 'Tải lại cấu hình' }).click();
    expect((await refreshed).status()).toBe(200);
    await expect(page.getByLabel('Phí nền tảng (%)')).toHaveValue(String(winner.platformFeeBps / 100));
    await page.getByLabel('Phí nền tảng (%)').fill('12.34');
    save = responseFor(page, 'PATCH', '/api/super-admin/settings');
    await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
    const saved = await save;
    expect(saved.status()).toBe(200);
    expect(saved.request().postDataJSON()).toMatchObject({ platformFeeBps: 1234, revision: winner.revision });
    expect((await saved.json()).platformFeeBps).toBe(1234);
    await expect(page.getByRole('status').filter({ hasText: 'Đã lưu cấu hình' })).toBeVisible();

    const auditPath = `/api/super-admin/audit?actorId=${id}&actorRole=super_admin&action=${encodeURIComponent(action)}&entityType=platform_settings&limit=1`;
    const pages = [];
    for (const number of [1, 2, 3]) {
      const response = await page.request.get(`${auditPath}&page=${number}`, { headers });
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toContain('no-store');
      const data = await response.json();
      expect(data.meta).toMatchObject({ page: number, limit: 1, hasNext: number < 2 });
      pages.push(...data.items);
    }
    expect(pages).toHaveLength(2);
    expect(new Set(pages.map(row => row.id)).size).toBe(2);
    for (const row of pages) {
      expect(row).toMatchObject({ actorId: id, actorRole: 'super_admin', action, entityType: 'platform_settings' });
      expect(Object.keys(row).sort()).toEqual(['action', 'actorId', 'actorRole', 'after', 'before', 'correlationId', 'createdAt', 'entityId', 'entityType', 'id', 'result'].sort());
      expect(Object.keys(row.before).sort()).toEqual(['platformFeeBps', 'revision']);
      expect(Object.keys(row.after).sort()).toEqual(['platformFeeBps', 'revision']);
    }
    expect(pages.filter(row => row.before.revision === initial.revision)).toHaveLength(1);

    const logs = responseFor(page, 'GET', '/api/super-admin/audit');
    await page.goto('/super-admin/logs');
    expect((await logs).status()).toBe(200);
    await page.getByLabel('Mã người thực hiện').fill(id);
    await page.getByLabel('Hành động', { exact: true }).fill(action);
    const filtered = responseFor(page, 'GET', '/api/super-admin/audit');
    await page.getByRole('button', { name: 'Lọc nhật ký' }).click();
    const filteredResponse = await filtered;
    expect(filteredResponse.status()).toBe(200);
    expect((await filteredResponse.json()).items).toHaveLength(2);
    await expect(page.getByRole('region', { name: 'Bảng nhật ký hệ thống' }).locator('tbody tr')).toHaveCount(2);

    for (const actor of [admin, learner, tutor]) {
      for (const path of ['/api/super-admin/settings', '/api/super-admin/audit']) {
        const response = await actor.page.request.get(path, { headers: actor.headers });
        expect(response.status()).toBe(403);
      }
    }
    const operationalHistory = await admin.page.request.get(`/api/admin/users/${learner.id}/history?page=1&limit=20`, { headers: admin.headers });
    expect(operationalHistory.status()).toBe(200);
    expect(Array.isArray((await operationalHistory.json()).data)).toBe(true);
    for (const path of ['/super-admin/settings', '/super-admin/logs']) {
      await admin.page.goto(path);
      await expect(admin.page).toHaveURL(url => url.pathname === '/admin/dashboard');
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
