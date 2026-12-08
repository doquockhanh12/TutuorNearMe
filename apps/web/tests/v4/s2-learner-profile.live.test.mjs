import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const profile = '/api/learners/me/profile';
const generalProfile = '/api/users/me/profile';
const firstAddress = '25 Đường dữ liệu tổng hợp, Quận kiểm thử';
const secondAddress = '26 Đường dữ liệu tổng hợp, Quận kiểm thử';
const missingAddress = 'Địa chỉ tổng hợp không tìm thấy';
const addressError = 'Không xác định được địa chỉ. Vui lòng kiểm tra số nhà, tên đường và khu vực.';
const providerKey = 's2-address-fixture-only';
const observed = [];
const contexts = [];
const nativeFetch = globalThis.fetch;
const previousKey = process.env.HERE_API_KEY;
let live, browser, owner, other, tutor;

before(async () => {
  process.env.HERE_API_KEY = providerKey;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === 'geocode.search.hereapi.com' && url.pathname === '/v1/geocode') {
      assert.equal(url.searchParams.get('apiKey') === providerKey, true);
      const address = url.searchParams.get('q');
      observed.push(address);
      const lat = new Map([[firstAddress, 10.7721], [secondAddress, 10.7722]]).get(address);
      return Promise.resolve(Response.json({ items: lat === undefined ? [] : [{
        resultType: 'houseNumber', houseNumberType: 'PA', position: { lat, lng: 106.6884 },
        scoring: { queryScore: 0.99, fieldScore: { houseNumber: 1, streets: [0.98] } },
      }] }));
    }
    if (url.hostname !== '127.0.0.1') throw new Error('Learner profile fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  owner = await open(await seedAccount(db, 'learner', 'Người học tổng hợp hồ sơ', 481), 'learner');
  other = await open(await seedAccount(db, 'learner', 'Người học độc lập hồ sơ', 482), 'learner');
  tutor = await open(await seedAccount(db, 'tutor', 'Gia sư độc lập hồ sơ', 483), 'tutor');
});

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally {
        globalThis.fetch = nativeFetch;
        if (previousKey === undefined) delete process.env.HERE_API_KEY;
        else process.env.HERE_API_KEY = previousKey;
      }
    }
  }
});

async function open(account, role) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/profile' : '/learner/profile');
  await expect(page.getByRole('main')).toBeVisible();
  return { id: account.id, context, page, headers };
}

function read(actor, path = profile) {
  return actor.page.request.get(path, { headers: actor.headers });
}

async function patchHeaders(actor) {
  const csrf = await read(actor, '/api/auth/csrf/session');
  assert.equal(csrf.status(), 200);
  return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
}

async function saveAddress(page, address) {
  const section = page.getByRole('region', { name: 'Địa chỉ sinh sống & học tại nhà' });
  await section.getByRole('button', { name: 'Sửa địa chỉ' }).click();
  const field = section.getByLabel(/Địa chỉ học mặc định/);
  await field.fill(address);
  const reply = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profile);
  await section.getByRole('button', { name: 'Lưu địa chỉ' }).click();
  return { section, field, receipt: await reply };
}

test('T-API-086 and T-API-143 return the signed-in account and keep profile data scoped', { timeout: 45_000 }, async () => {
  for (const path of [profile, generalProfile]) {
    expect((await nativeFetch(new URL(path, live.origin))).status).toBe(401);
    expect((await read(owner, path + '?unexpected=1')).status()).toBe(400);
    for (const actor of [owner, other]) {
      const response = await read(actor, path);
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toBe('private, no-store');
      expect(response.headers()['content-type']).toMatch(/^application\/json/);
      const row = await response.json();
      expect(row).toMatchObject({ id: actor.id, role: 'learner', default_address_id: null });
      expect(row).not.toHaveProperty('auth_user_id');
    }
  }
  expect((await read(tutor)).status()).toBe(403);
  expect(await (await read(tutor, generalProfile)).json()).toMatchObject({ id: tutor.id, role: 'tutor' });
});

test('T-API-158 checks write scope and an exact address update through the desktop form', { timeout: 60_000 }, async () => {
  const save = (actor, headers, data) => actor.page.request.patch(profile, { headers, data });
  expect((await nativeFetch(new URL(profile, live.origin), { method: 'PATCH' })).status).toBe(401);
  expect((await save(tutor, await patchHeaders(tutor), { addressLine: firstAddress })).status()).toBe(403);
  expect((await save(owner, { ...owner.headers, Origin: live.origin }, { addressLine: firstAddress })).status()).toBe(403);
  const cross = await save(other, { ...await patchHeaders(other), 'X-Account-Id': owner.id }, { addressLine: firstAddress });
  expect(cross.status()).toBe(409);
  expect(await cross.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  const csrf = await patchHeaders(owner);
  for (const data of [{}, { addressLine: '1' }, { addressLine: 56 }, { addressLine: 'x'.repeat(501) }, { addressLine: firstAddress, latitude: 10 }]) {
    expect((await save(owner, csrf, data)).status()).toBe(400);
  }
  assert.deepEqual(observed, []);
  await owner.page.reload();
  const { receipt, section } = await saveAddress(owner.page, firstAddress);
  expect(receipt.status()).toBe(200);
  expect(receipt.request().postDataJSON()).toEqual({ addressLine: firstAddress });
  const stored = await receipt.json();
  expect(stored).toMatchObject({ id: owner.id, geocodingStatus: 'resolved' });
  await expect(section.getByText(firstAddress, { exact: true })).toBeVisible();
  const before = await read(other);
  expect(await before.json()).toMatchObject({ default_address_id: null, user_addresses: [] });
  const { rows } = await live.profile.operator.query(
    'SELECT user_id,address_line,latitude::text AS latitude,longitude::text AS longitude FROM public.user_addresses WHERE id=$1', [stored.default_address_id],
  );
  expect(rows).toHaveLength(1);
  expect({ ...rows[0], latitude: Number(rows[0].latitude), longitude: Number(rows[0].longitude) })
    .toEqual({ user_id: owner.id, address_line: firstAddress, latitude: 10.7721, longitude: 106.6884 });
  const latest = await read(owner, generalProfile);
  expect(await latest.json()).toMatchObject({ default_address_id: stored.default_address_id });
  const parallel = await Promise.all(Array.from({ length: 2 }, () => save(owner, csrf, { addressLine: secondAddress })));
  expect(parallel.map(response => response.status())).toEqual([200, 200]);
  const [a, b] = await Promise.all(parallel.map(response => response.json()));
  expect(a.default_address_id).toBe(b.default_address_id);
  expect((await live.profile.operator.query(
    'SELECT id FROM public.user_addresses WHERE user_id=$1 AND address_line=$2', [owner.id, secondAddress],
  )).rows).toEqual([{ id: a.default_address_id }]);
});

test('TF-LEARNER-02 rejects an unresolved address, keeps the input in the form and preserves the stored address', { timeout: 60_000 }, async () => {
  const db = live.profile.operator;
  const initial = await owner.page.request.patch(profile, { headers: await patchHeaders(owner), data: { addressLine: secondAddress } });
  expect(initial.status()).toBe(200);
  const before = await initial.json();
  const scopedRows = () => db.query('SELECT id,address_line FROM public.user_addresses WHERE user_id=$1 ORDER BY id', [owner.id]).then(result => result.rows);
  const previousRows = await scopedRows();
  await owner.page.reload();
  const { section, field, receipt } = await saveAddress(owner.page, missingAddress);
  const body = await receipt.json();
  expect({ status: receipt.status(), code: body.code, geocodingStatus: body.geocodingStatus })
    .toEqual({ status: 400, code: 'LEARNER_ADDRESS_UNRESOLVED', geocodingStatus: undefined });
  await expect(section.getByRole('alert')).toContainText(addressError);
  await expect(field).toHaveValue(missingAddress);
  const combined = await owner.page.request.patch(profile, { headers: await patchHeaders(owner), data: { addressLine: missingAddress, displayName: 'Tên đi kèm phải giữ nguyên' } });
  expect(combined.status()).toBe(400);
  expect(await (await read(owner)).json()).toMatchObject({ default_address_id: before.default_address_id, display_name: before.display_name });
  expect(await scopedRows()).toEqual(previousRows);
  await section.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(section.getByText(secondAddress, { exact: true })).toBeVisible();
});

for (const [id, endpoint, route, title] of [
  ['086', profile, '/learner/post-class', 'Đăng tin tìm gia sư & Tạo lớp học mới'],
  ['143', generalProfile, '/learner/profile', /Hồ sơ cá nhân/],
]) {
  test(`T-API-${id}-WEB-LIVE reports a 500 without substituting a local profile`, { timeout: 45_000 }, async () => {
    const { page } = other;
    const requestId = randomUUID();
    const pattern = url => url.pathname === endpoint;
    const failed = intercepted => intercepted.fulfill({ status: 500,
      json: { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Không tải được hồ sơ.', requestId },
    });
    await page.route(pattern, failed);
    try {
      await page.goto(route);
      await expect(page.getByRole('alert').filter({ hasText: requestId }).first()).toBeVisible();
      await expect(page.getByRole('heading', { name: title, level: 1 })).toHaveCount(0);
    } finally { await page.unroute(pattern, failed); }
    await page.goto(route);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  });
}
