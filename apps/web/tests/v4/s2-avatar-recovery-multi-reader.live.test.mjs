import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startLiveBackend } from './s1-live/harness.mjs';
import { avatarStorageFixture, storageOrigin } from './s2-live/avatar-storage-fixture.mjs';
import { hash, seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const apiRequire = createRequire(new URL('../../../api/package.json', import.meta.url));
const own = '/api/users/me/avatar';
const uploadPath = own + '/upload-intents';
const contexts = [];
let fixture, live, browser, tutor, learner, pixels;

async function session(role, name, phone) {
  const actor = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => fixture.route(route, live.origin));
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'tutor' ? '/tutor/profile' : '/learner/search');
  await expect(page.getByRole('main')).toBeVisible();
  return { ...actor, page, headers };
}

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
async function mutation(actor) {
  const response = await read(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  const headers = { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken };
  return (method, path, data, context = {}) => actor.page.request.fetch(path, { method, headers: { ...headers, ...context }, data });
}

before(async () => {
  fixture = avatarStorageFixture();
  live = await startLiveBackend(fixture.startProfile, undefined, undefined, undefined, { storageFixtureOrigin: storageOrigin });
  browser = await browserFixture();
  pixels = await apiRequire('sharp')({ create: { width: 4, height: 4, channels: 3, background: '#345798' } }).png().toBuffer();
  await seedPolicies(live.profile.operator);
  tutor = await session('tutor', 'Gia sư ảnh đại diện tổng hợp', 441);
  learner = await session('learner', 'Người học xem ảnh tổng hợp', 442);
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { fixture?.restore(); }
    }
  }
});

test('API-296 API-295 API-009 enforce valid upload, ownership, validation and one active avatar', { timeout: 40_000 }, async () => {
  const scopeWrite = await mutation(learner);
  const payload = { operationId: randomUUID(), fileName: 'anh-tong-hop.png', mimeType: 'image/png', sizeBytes: pixels.length };
  for (const [method, path] of [['POST', uploadPath], ['POST', own + '/' + randomUUID() + '/confirm'], ['DELETE', own]]) {
    expect((await nativeFetch(new URL(path, live.origin), { method })).status).toBe(401);
    expect((await learner.page.request.fetch(path, { method, headers: { ...learner.headers, Origin: live.origin }, data: payload })).status()).toBe(403);
    const incorrectContext = await scopeWrite(method, path, payload, tutor.headers);
    expect(incorrectContext.status()).toBe(409);
    expect(await incorrectContext.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  }
  const write = await mutation(learner);
  for (const bad of [{ mimeType: 'text/plain' }, { sizeBytes: 10485761 }, { sizeBytes: 0 }, { operationId: 'invalid' }, { userId: tutor.id }]) {
    const invalid = await write('POST', uploadPath, { ...payload, ...bad });
    expect(invalid.status(), (await invalid.json()).code).toBe(400);
  }
  const first = await Promise.all([write('POST', uploadPath, payload), write('POST', uploadPath, payload)]);
  expect(first.map(response => response.status())).toEqual([201, 201]);
  const [grant, replay] = await Promise.all(first.map(response => response.json()));
  expect(grant).toMatchObject({ id: replay.id, status: 'pending_upload' });
  expect((await write('POST', uploadPath, { ...payload, fileName: 'tep-thay-doi.png' })).status()).toBe(409);
  const confirm = own + '/' + grant.id + '/confirm';
  const operation = { operationId: randomUUID() };
  const tutorWrite = await mutation(tutor);
  expect((await tutorWrite('POST', confirm, operation)).status()).toBe(404);
  expect((await write('POST', confirm, { ...operation, userId: tutor.id })).status()).toBe(400);
  const missing = await write('POST', confirm, operation);
  expect(missing.status()).toBe(409);
  expect(await missing.json()).toMatchObject({ code: 'AVATAR_OBJECT_MISSING' });
  expect(await (await read(learner, own)).json()).toMatchObject({ userId: learner.id, avatar: null });
  const invalid = await write('POST', uploadPath, { ...payload, operationId: randomUUID() });
  expect(invalid.status()).toBe(201);
  const bad = await invalid.json();
  expect(fixture.put(bad.upload.url, 'image/png', Buffer.alloc(pixels.length))).toBe(true);
  expect((await write('POST', own + '/' + bad.id + '/confirm', { operationId: randomUUID() })).status()).toBe(422);
  expect(fixture.put(grant.upload.url, 'image/png', pixels)).toBe(true);
  const attempts = await Promise.all([write('POST', confirm, operation), write('POST', confirm, operation)]);
  expect(attempts.map(response => response.status())).toEqual([200, 200]);
  expect(await attempts[0].json()).toEqual(await attempts[1].json());
  const db = live.profile.operator;
  const active = () => db.query(`SELECT id,sha256 FROM tnm_private.user_avatar_uploads
    WHERE user_id=$1 AND state='active'`, [learner.id]);
  expect((await active()).rows).toEqual([{ id: grant.id, sha256: hash(pixels) }]);
  const metadata = await read(learner, own);
  const ownRecord = await metadata.json();
  expect(metadata.status()).toBe(200);
  expect(metadata.headers()['cache-control']).toBe('private, no-store');
  expect(ownRecord).toEqual({ userId: learner.id, avatar: {
    id: grant.id, status: 'active', mimeType: 'image/png', sizeBytes: pixels.length,
    createdAt: expect.any(String), url: '/api/users/' + learner.id + '/avatar/content', expiresIn: 60,
  } });
  const shared = await read(tutor, '/api/users/' + learner.id + '/avatar');
  expect(shared.status()).toBe(200);
  expect(await shared.json()).toEqual(ownRecord);
  for (const [actor, path] of [[learner, own + '/content'], [tutor, ownRecord.avatar.url]]) {
    const content = await read(actor, path);
    expect(content.status()).toBe(200);
    expect(content.headers()).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    expect(hash(await content.body())).toBe(hash(pixels));
    expect((await read(actor, path + '?unexpected=true')).status()).toBe(400);
  }
  expect((await write('DELETE', own, { operationId: randomUUID(), userId: tutor.id })).status()).toBe(400);
  const removal = { operationId: randomUUID() };
  const reversed = await Promise.all([write('DELETE', own, removal), write('DELETE', own, removal)]);
  expect(reversed.map(response => response.status())).toEqual([200, 200]);
  expect(await reversed[0].json()).toEqual(await reversed[1].json());
  expect((await active()).rows).toEqual([]);
  expect(await (await read(learner, own)).json()).toEqual({ userId: learner.id, avatar: null });
  expect((await read(tutor, ownRecord.avatar.url)).status()).toBe(404);
});

test('T-API-296-WEB-SYNC T-API-295-WEB-SYNC T-API-009-WEB-SYNC T-API-142-WEB-LIVE attach, recover and remove the desktop avatar', { timeout: 35_000 }, async () => {
  const { page } = tutor;
  await page.goto('/tutor/profile');
  const upload = page.getByLabel('Tải ảnh đại diện', { exact: true });
  const filename = 'avt-desktop-tong-hop.png';
  const intent = page.waitForResponse(response => new URL(response.url()).pathname === uploadPath && response.request().method() === 'POST');
  const confirmed = page.waitForResponse(response => /^\/api\/users\/me\/avatar\/[^/]+\/confirm$/.test(new URL(response.url()).pathname)
    && response.request().method() === 'POST');
  const contentPattern = '**' + own + '/content';
  let interceptedContent = 0;
  const failContent = route => {
    interceptedContent += 1;
    return route.fulfill({
    status: 500, headers: { 'x-request-id': 's2-avatar-content-fixture' }, json: { message: 'Không đọc được nội dung ảnh đại diện.' },
    });
  };
  await page.route(contentPattern, failContent);
  try {
  await upload.setInputFiles({ name: filename, mimeType: 'image/png', buffer: pixels });
  const started = await intent;
  expect(started.status()).toBe(201);
  expect(started.request().postDataJSON()).toEqual({
    operationId: expect.any(String), fileName: filename, mimeType: 'image/png', sizeBytes: pixels.length,
  });
  const ready = await confirmed;
  expect(ready.status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật ảnh đại diện.' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert').filter({ hasText: 's2-avatar-content-fixture' })).toBeVisible();
  expect(interceptedContent).toBeGreaterThan(0);
  await page.unroute(contentPattern, failContent);
  await page.getByRole('button', { name: 'Thử lại ảnh đại diện', exact: true }).click();
  const image = page.locator('main img[alt="Ảnh đại diện của Gia sư ảnh đại diện tổng hợp"]');
  await expect(image).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBe(4);
  const removal = page.waitForResponse(response => new URL(response.url()).pathname === own && response.request().method() === 'DELETE');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Xóa ảnh', exact: true }).click();
  expect((await removal).status()).toBe(200);
  await expect(image).toHaveCount(0);
  await expect(page.getByLabel('Tải ảnh đại diện', { exact: true })).toBeAttached();
  } finally {
    await page.unroute(contentPattern, failContent);
    const current = await read(tutor, own);
    expect(current.status()).toBe(200);
    if ((await current.json()).avatar) {
      const write = await mutation(tutor);
      expect((await write('DELETE', own, { operationId: randomUUID() })).status()).toBe(200);
    }
  }
});

test('T-API-141-WEB-LIVE keeps the metadata error distinct and retries within the Tutor profile', { timeout: 35_000 }, async () => {
  const { page } = tutor;
  const metadataPattern = '**' + own;
  let interceptedMetadata = 0;
  const failMetadata = route => {
    if (route.request().method() !== 'GET') return route.fallback();
    interceptedMetadata += 1;
    return route.fulfill({
    status: 500, headers: { 'x-request-id': 's2-avatar-metadata-fixture' }, json: { message: 'Không đọc được ảnh đại diện.' },
    });
  };
  await page.route(metadataPattern, failMetadata);
  try {
  await page.goto('/tutor/profile');
  const main = page.getByRole('main');
  await expect(main.getByRole('alert').filter({ hasText: 's2-avatar-metadata-fixture' })).toBeVisible();
  expect(interceptedMetadata).toBeGreaterThan(0);
  await page.unroute(metadataPattern, failMetadata);
  const retried = page.waitForResponse(response => new URL(response.url()).pathname === own && response.request().method() === 'GET');
  await main.getByRole('button', { name: 'Thử lại ảnh đại diện', exact: true }).click();
  expect((await retried).status()).toBe(200);
  await expect(main.getByRole('alert').filter({ hasText: 's2-avatar-metadata-fixture' })).toHaveCount(0);
  } finally {
    await page.unroute(metadataPattern, failMetadata);
  }
});

test('T-API-139-SCOPE-ID T-API-140-SCOPE-ID distinguish absence, revoked access, and Storage outage for an authenticated viewer', { timeout: 120_000 }, async () => {
  const target = `/api/users/${tutor.id}/avatar`;
  const content = `${target}/content`;
  const noAvatar = async () => {
    const response = await read(learner, target);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    expect(await response.json()).toEqual({ userId: tutor.id, avatar: null });
    const missing = await read(learner, content);
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'AVATAR_NOT_FOUND' });
  };
  await noAvatar();

  const id = randomUUID();
  const key = `${tutor.id}/${id}`;
  const storagePath = `/storage/v1/object/user-avatars-private/${key}`;
  const db = live.profile.operator;
  await db.query(`INSERT INTO tnm_private.user_avatar_uploads
    (id,user_id,operation_id,expected_generation,file_name,mime_type,size_bytes,sha256,storage_key,state)
    VALUES ($1,$2,$3,0,'anh-tong-hop.png','image/png',$4,$5,$6,'active')`,
    [id, tutor.id, randomUUID(), pixels.length, hash(pixels), key]);
  await db.query(`INSERT INTO tnm_private.user_avatar_slots(user_id,generation,current_avatar_id) VALUES ($1,1,$2)
    ON CONFLICT (user_id) DO UPDATE SET generation=1,current_avatar_id=excluded.current_avatar_id`, [tutor.id, id]);
  fixture.objects.set(key, { mimeType: 'image/png', bytes: pixels });

  try {
    const metadata = await read(learner, target);
    expect(metadata.status()).toBe(200);
    expect(metadata.headers()['cache-control']).toBe('private, no-store');
    expect(await metadata.json()).toEqual({ userId: tutor.id, avatar: {
      id, status: 'active', mimeType: 'image/png', sizeBytes: pixels.length,
      createdAt: expect.any(String), url: content, expiresIn: 60,
    } });
    const present = await read(learner, content);
    expect(present.status()).toBe(200);
    expect(present.headers()).toMatchObject({ 'cache-control': 'private, no-store', 'content-type': 'image/png' });
    expect(hash(await present.body())).toBe(hash(pixels));

    // The exact resource that just succeeded is still private to a signed-out caller.
    for (const path of [target, content]) {
      const guest = await nativeFetch(new URL(path, live.origin));
      expect(guest.status).toBe(401);
      expect(guest.headers.get('content-type')).not.toContain('image/');
      expect(await guest.text()).not.toContain(id);
    }

    const fixtureFetch = globalThis.fetch;
    globalThis.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin === storageOrigin && url.pathname === storagePath) return Promise.resolve(new Response(null, { status: 503 }));
      return fixtureFetch(input, options);
    };
    try {
      const outage = await read(learner, content);
      expect(outage.status()).toBe(503);
      expect(await outage.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE', requestId: expect.any(String) });
      const active = await read(learner, target);
      expect(active.status()).toBe(200);
      expect(await active.json()).toMatchObject({ userId: tutor.id, avatar: { id, status: 'active' } });
    } finally { globalThis.fetch = fixtureFetch; }
  } finally {
    const write = await mutation(tutor);
    expect((await write('DELETE', own, { operationId: randomUUID() })).status()).toBe(200);
  }
  await noAvatar();
});
