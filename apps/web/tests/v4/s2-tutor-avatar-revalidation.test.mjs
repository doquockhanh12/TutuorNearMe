import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const accountId = '10000000-0000-4000-8000-000000000002';
const accountContext = '20000000-0000-4000-8000-000000000002';
const bytes = (base64) => Buffer.from(base64, 'base64');
const oldAvatar = {
  id: 'f8400000-0000-4000-8000-000000000001', width: 4,
  png: bytes('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMwiyyEIwbiOACckxABtE4KgwAAAABJRU5ErkJggg=='),
};
const newAvatar = {
  id: 'f8400000-0000-4000-8000-000000000002', width: 6,
  png: bytes('iVBORw0KGgoAAAANSUhEUgAAAAYAAAAGCAIAAABvrngfAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWNoCVJEQwy0FQIAyqMivUQBt6gAAAAASUVORK5CYII='),
};
const mimeType = 'image/png';
const own = '/api/users/me/avatar';
const content = `${own}/content`;
const intents = `${own}/upload-intents`;
const confirmation = `${own}/${newAvatar.id}/confirm`;
const expectedOrigin = 'http://127.0.0.1:47550';
const fakeStorage = 'https://tnm-s2-storage-fixture.supabase.co';
const uploadToken = 'synthetic-avatar-grant';
const uploadUrl = `${fakeStorage}/storage/v1/object/upload/sign/user-avatars-private/${accountId}/${newAvatar.id}?token=${uploadToken}`;
const fileName = 'avatar-thay-the-tong-hop.png';
const operationId = expect.stringMatching(/^[a-f0-9-]{36}$/);

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

function activeMetadata(active) {
  return { userId: accountId, avatar: active && {
    id: active.id, status: 'active', mimeType, sizeBytes: active.png.length,
    url: content, createdAt: '2026-12-09T01:00:00.000Z', expiresIn: 60,
  } };
}

async function currentImage(image, expected, label) {
  await expect(image, `${label} must display the current authenticated avatar`).toHaveAttribute('src', /^blob:/, { timeout: 4000 });
  await expect.poll(() => image.evaluate(element => element.naturalWidth), { timeout: 4000 }).toBe(expected.width);
  return image.getAttribute('src');
}

async function revoked(page, url) {
  await expect.poll(() => page.evaluate(async source => {
    try { return !(await fetch(source)).ok; } catch { return true; }
  }, url)).toBe(true);
}

test('TUT-20 desktop preserves the active avatar after invalid input and revalidates header and profile across updates, tabs and deletion', { timeout: 45000 }, async () => {
  const { context, page, pageErrors } = await scenario(browser, { role: 'tutor' }, { width: 1440 });
  let active = oldAvatar;
  let sent = false;
  const writes = [];
  const readPaths = new Set([own, content]);
  const catalogs = /^http:\/\/127\.0\.0\.1:47550\/api\/catalog\/(?:disciplines|education-levels|skill-levels)(?:\?.*)?$/;
  await context.route(catalogs, route => route.fulfill({ json: [] }));
  const matchAvatar = /^http:\/\/127\.0\.0\.1:47550\/api\/users\/[^/]+\/avatar(?:\/[^?]*)?$/;
  await context.route(matchAvatar, async route => {
    const incoming = route.request();
    const path = new URL(incoming.url()).pathname;
    const method = incoming.method();
    const headers = incoming.headers();
    expect(headers['x-account-id']).toBe(accountId);
    expect(headers['x-account-context']).toBe(accountContext);
    const privateHeaders = { 'Cache-Control': 'private, no-store' };
    if (path === own && method === 'GET') return route.fulfill({ json: activeMetadata(active), headers: privateHeaders });
    if (path === content && method === 'GET') return active
      ? route.fulfill({ body: active.png, contentType: mimeType, headers: { ...privateHeaders, 'X-Content-Type-Options': 'nosniff' } })
      : route.fulfill({ status: 404, json: { code: 'AVATAR_NOT_FOUND' }, headers: privateHeaders });
    const body = incoming.postDataJSON();
    writes.push({ method, path, body });
    expect(headers['x-csrf-token']).toBe('fixture');
    if (path === intents && method === 'POST') {
      expect(body).toEqual({ fileName, mimeType, sizeBytes: newAvatar.png.length, operationId });
      expect(active).toBe(oldAvatar);
      return route.fulfill({ status: 201, json: { id: newAvatar.id, status: 'pending_upload', upload: {
        url: uploadUrl, token: uploadToken, expiresAt: '2026-12-09T03:00:00.000Z',
      } }, headers: privateHeaders });
    }
    if (path === confirmation && method === 'POST') {
      expect(body).toEqual({ operationId });
      expect(sent).toBe(true);
      active = newAvatar;
      return route.fulfill({ json: activeMetadata(active).avatar, headers: privateHeaders });
    }
    if (path === own && method === 'DELETE') {
      expect(body).toEqual({ operationId });
      expect(active).toBe(newAvatar);
      active = null;
      return route.fulfill({ json: { id: newAvatar.id, status: 'deleted' }, headers: privateHeaders });
    }
    throw new Error('Unexpected authenticated avatar endpoint in TUT-20 fixture');
  });
  await context.route(uploadUrl, async route => {
    const request = route.request();
    const headers = {
      'Access-Control-Allow-Origin': expectedOrigin, 'Access-Control-Allow-Methods': 'PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type, x-upsert',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    expect(request.method()).toBe('PUT');
    expect(request.headers()['x-upsert']).toBe('false');
    expect(request.headers().authorization).toBeUndefined();
    expect(request.headers().cookie).toBeUndefined();
    expect(request.postDataBuffer()).toEqual(newAvatar.png);
    expect(sent).toBe(false);
    sent = true;
    return route.fulfill({ status: 200, headers });
  });

  const preview = await context.newPage();
  const editPath = '/tutor/profile';
  const previewPath = `${editPath}?view=preview`;
  const header = tab => tab.getByRole('button', { name: /^Tài khoản / }).filter({ has: tab.locator('span.u408-dot') });
  const editImage = page.locator('main img[alt^="Ảnh đại diện của "]');
  const previewImage = preview.locator('main .tutor-profile-preview-avatar img');
  const seenReads = { edit: [], preview: [] };
  for (const [tab, key] of [[page, 'edit'], [preview, 'preview']]) {
    tab.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'GET' && readPaths.has(path)) seenReads[key].push(path);
    });
  }

  try {
    await page.goto(editPath);
    await preview.goto(previewPath);
    const upload = page.getByLabel('Đổi ảnh đại diện', { exact: true });
    await expect(upload).toBeAttached();
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);

    const previousEdit = await currentImage(editImage, oldAvatar, 'Profile editor');
    await currentImage(previewImage, oldAvatar, 'Profile preview in the second tab');
    const previousHeader = await currentImage(header(page).locator('img'), oldAvatar, 'Tutor account header');
    await currentImage(header(preview).locator('img'), oldAvatar, 'Tutor account header in the second tab');

    await upload.setInputFiles({ name: 'khong-phai-anh.txt', mimeType: 'text/plain', buffer: Buffer.from('Dữ liệu trơ tổng hợp') });
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Ảnh đại diện chỉ hỗ trợ PNG hoặc JPEG tối đa 10 MiB.');
    expect(writes).toEqual([]);
    expect(active).toBe(oldAvatar);
    await currentImage(editImage, oldAvatar, 'Profile editor after invalid selection');
    await currentImage(header(page).locator('img'), oldAvatar, 'Tutor header after invalid selection');

    const confirming = page.waitForResponse(response => new URL(response.url()).pathname === confirmation && response.request().method() === 'POST');
    void confirming.catch(() => {});
    await upload.setInputFiles({ name: fileName, mimeType, buffer: newAvatar.png });
    expect((await confirming).status()).toBe(200);
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'Đã cập nhật ảnh đại diện.' })).toBeVisible();
    const uploadedEdit = await currentImage(editImage, newAvatar, 'Profile editor after confirmed replacement');
    const uploadedHeader = await currentImage(header(page).locator('img'), newAvatar, 'Tutor header after confirmed replacement');
    await revoked(page, previousEdit);
    if (previousHeader !== previousEdit) await revoked(page, previousHeader);
    const previewBeforeReload = seenReads.preview.length;
    await preview.reload();
    await currentImage(previewImage, newAvatar, 'Profile preview after reload in second tab');
    await currentImage(header(preview).locator('img'), newAvatar, 'Tutor header after reload in second tab');
    expect(seenReads.preview.slice(previewBeforeReload)).toEqual(expect.arrayContaining([own, content]));

    const removal = page.waitForResponse(response => new URL(response.url()).pathname === own && response.request().method() === 'DELETE');
    void removal.catch(() => {});
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('main').getByRole('button', { name: 'Xóa ảnh', exact: true }).click();
    expect((await removal).status()).toBe(200);
    await expect(editImage).toHaveCount(0);
    await expect(header(page).locator('img')).toHaveCount(0);
    await expect(header(page).getByRole('img', { name: /^Ảnh đại diện của / })).toBeVisible();
    await revoked(page, uploadedEdit);
    if (uploadedHeader !== uploadedEdit) await revoked(page, uploadedHeader);
    const previewBeforeRemovalReload = seenReads.preview.length;
    await preview.reload();
    await expect(preview.getByRole('heading', { name: 'Hồ sơ & lịch sử giảng dạy', exact: true })).toBeVisible();
    await expect.poll(() => seenReads.preview.slice(previewBeforeRemovalReload)).toContain(own);
    await expect(previewImage).toHaveCount(0);
    await expect(header(preview).locator('img')).toHaveCount(0);
    await expect(header(preview).getByRole('img', { name: /^Ảnh đại diện của / })).toBeVisible();
    expect(seenReads.preview.slice(previewBeforeRemovalReload)).not.toContain(content);
    expect(active).toBeNull();
    expect(writes.map(({ method, path }) => [method, path])).toEqual([['POST', intents], ['POST', confirmation], ['DELETE', own]]);
    expect(pageErrors).toEqual([]);
  } finally { await context.close(); }
});
