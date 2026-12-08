import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startLiveBackend } from './s1-live/harness.mjs';
import { avatarStorageFixture, storageOrigin } from './s2-live/avatar-storage-fixture.mjs';
import { hash, seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const requireApi = createRequire(new URL('../../../api/package.json', import.meta.url));
const documents = '/api/tutors/me/documents';
const intentPath = `${documents}/upload-intents`;
const fileName = 'chung-chi-tong-hop.png';
const contexts = [];
const nativeFetch = globalThis.fetch;
let live, fixture, browser, owner, other, png;

async function session(role, name, phone) {
  const account = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => fixture.route(route, live.origin));
  const page = await context.newPage();
  const headers = await signIn(page, account, role, '/tutor/profile');
  return { page, headers, ...account };
}

before(async () => {
  fixture = avatarStorageFixture('tutor-credentials-private');
  live = await startLiveBackend(fixture.startProfile, undefined, undefined, undefined, { storageFixtureOrigin: storageOrigin });
  browser = await browserFixture();
  png = await requireApi('sharp')({ create: { width: 4, height: 4, channels: 3, background: '#325783' } }).png().toBuffer();
  await seedPolicies(live.profile.operator);
  owner = await session('tutor', 'Gia sư tài liệu tổng hợp', 571);
  other = await session('tutor', 'Gia sư ngoài phạm vi tổng hợp', 572);
}, { timeout: 110000 });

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

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
const mutation = async (actor, method, path, data) => {
  const response = await read(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  return actor.page.request.fetch(path, { method, data, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken } });
};
const payload = (name = fileName) => ({ operationId: randomUUID(), documentType: 'certificate', fileName: name, mimeType: 'image/png', sizeBytes: png.length });

test('API-287/285/006 enforces access, idempotency and validated credential bytes', { timeout: 55000 }, async () => {
  const intent = payload('api-credential-fixture.png');
  const body = { operationId: randomUUID() };
  expect((await nativeFetch(new URL(intentPath, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await owner.page.request.post(intentPath, { headers: { ...owner.headers, Origin: live.origin }, data: intent })).status()).toBe(403);
  for (const input of [{ sizeBytes: 0 }, { mimeType: 'text/plain' }, { operationId: 'bad' }, { userId: other.id }]) {
    expect((await mutation(owner, 'POST', intentPath, { ...intent, ...input })).status()).toBe(400);
  }
  const intentions = await Promise.all([mutation(owner, 'POST', intentPath, intent), mutation(owner, 'POST', intentPath, intent)]);
  expect(intentions.map(response => response.status())).toEqual([201, 201]);
  const grant = await intentions[0].json();
  expect(grant).toMatchObject({ id: expect.any(String), status: 'pending_upload', upload: { url: expect.any(String), expiresAt: expect.any(String) } });
  expect(await intentions[1].json()).toMatchObject({ id: grant.id });
  expect(await (await mutation(owner, 'POST', intentPath, intent)).json()).toMatchObject({ id: grant.id });
  expect((await mutation(owner, 'POST', intentPath, { ...intent, fileName })).status()).toBe(409);
  expect((await mutation(other, 'POST', intentPath, { ...payload(), replacesDocumentId: grant.id })).status()).toBe(404);
  const invalidIntent = await mutation(owner, 'POST', intentPath, payload('invalid-png-fixture.png'));
  expect(invalidIntent.status()).toBe(201);
  const invalidGrant = await invalidIntent.json();
  expect(fixture.put(invalidGrant.upload.url, 'image/png', Buffer.alloc(png.length))).toBe(true);
  expect((await mutation(owner, 'POST', `${documents}/${invalidGrant.id}/confirm`, { operationId: randomUUID() })).status()).toBe(422);
  expect((await read(owner, `${documents}/${invalidGrant.id}/content`)).status()).toBe(404);
  const item = `${documents}/${grant.id}`;
  const confirm = `${item}/confirm`;
  for (const [method, path] of [['POST', confirm], ['DELETE', item]]) {
    expect((await nativeFetch(new URL(path, live.origin), { method })).status).toBe(401);
    expect((await owner.page.request.fetch(path, { method, headers: { ...owner.headers, Origin: live.origin }, data: body })).status()).toBe(403);
    expect((await mutation(other, method, path, body)).status()).toBe(404);
    expect((await mutation(owner, method, path, { ...body, tutorId: other.tutorId })).status()).toBe(400);
  }
  const missing = await mutation(owner, 'POST', confirm, body);
  expect(missing.status()).toBe(409);
  expect(await missing.json()).toMatchObject({ code: 'CREDENTIAL_OBJECT_MISSING' });
  expect(fixture.put(grant.upload.url, 'image/png', png)).toBe(true);
  const confirms = await Promise.all([mutation(owner, 'POST', confirm, body), mutation(owner, 'POST', confirm, body)]);
  expect(confirms.map(result => result.status())).toEqual([200, 200]);
  expect(await confirms[0].json()).toEqual(await confirms[1].json());
  const db = live.profile.operator;
  expect((await db.query('SELECT id,sha256 FROM public.tutor_verification_documents WHERE id=$1', [grant.id])).rows).toEqual([{ id: grant.id, sha256: hash(png) }]);
  const removeIntent = { operationId: randomUUID() };
  const deletions = await Promise.all([mutation(owner, 'DELETE', item, removeIntent), mutation(owner, 'DELETE', item, removeIntent)]);
  expect(deletions.map(response => response.status())).toEqual([200, 200]);
  for (const deletion of deletions) {
    expect(await deletion.json()).toMatchObject({ id: grant.id, status: expect.stringMatching(/^(deletion_requested|purging|deleted)$/) });
  }
  const replay = await mutation(owner, 'DELETE', item, removeIntent);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ id: grant.id, status: expect.stringMatching(/^(deletion_requested|purging|deleted)$/) });
  expect((await db.query('SELECT count(*)::int AS count FROM tnm_private.tutor_credential_deletions WHERE document_id=$1', [grant.id])).rows).toEqual([{ count: 1 }]);
  expect((await read(owner, `${item}/content`)).status()).toBe(404);
});

test('API-287/285/006 Tutor desktop confirms real bytes, previews, and retains deletion across reload', { timeout: 45000 }, async () => {
  const { page } = owner;
  await page.reload();
  const panel = page.getByRole('region', { name: 'Bằng cấp & chứng chỉ' });
  const answer = (method, path) => page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === path);
  const fixtureStart = fixture.uploads.length;
  const confirmPath = /\/api\/tutors\/me\/documents\/[^/]+\/confirm$/;
  const attempts = [];
  const capture = request => {
    if (request.method() === 'POST' && confirmPath.test(new URL(request.url()).pathname)) attempts.push(request.postDataJSON());
  };
  page.on('request', capture);
  await page.route(confirmPath, route => route.fulfill({ status: 503, json: { requestId: 's2-credential-confirm-retry' } }), { times: 1 });
  const created = answer('POST', intentPath);
  await panel.locator('input[type="file"]').first().setInputFiles({ name: fileName, mimeType: 'image/png', buffer: png });
  const sent = await created;
  expect(sent.status()).toBe(201);
  expect(sent.request().postDataJSON()).toMatchObject({ fileName, mimeType: 'image/png', sizeBytes: png.length });
  const { id } = await sent.json();
  const item = `${documents}/${id}`;
  const card = panel.locator('.tutor-credentials-doc-card').filter({ hasText: fileName });
  const retry = panel.getByRole('button', { name: 'Thử lại', exact: true });
  await expect(retry).toBeVisible();
  expect(fixture.uploads).toHaveLength(fixtureStart + 1);
  expect(attempts).toHaveLength(1);
  const retried = answer('POST', `${item}/confirm`);
  await retry.click();
  expect((await retried).status()).toBe(200);
  await expect(card).toBeVisible();
  await expect(panel.getByText('Đã gửi xét duyệt', { exact: true })).toBeVisible();
  page.off('request', capture);
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(fixture.uploads).toHaveLength(fixtureStart + 1);
  expect(hash(fixture.uploads[fixtureStart].bytes)).toBe(hash(png));
  await expect(card.getByText('Đang ẩn', { exact: true })).toBeVisible();
  const bytes = await read(owner, `${item}/content`);
  expect(bytes.status()).toBe(200);
  expect(hash(await bytes.body())).toBe(hash(png));
  await card.getByRole('button', { name: 'Xem', exact: true }).click();
  const preview = page.getByRole('dialog', { name: `Xem ${fileName}` });
  await expect(preview.getByRole('img')).toBeVisible();
  await preview.getByRole('button', { name: 'Đóng' }).click();
  page.once('dialog', dialog => dialog.dismiss());
  await card.getByRole('button', { name: 'Xóa', exact: true }).click();
  await expect(card).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  const response = answer('DELETE', item);
  await card.getByRole('button', { name: 'Xóa', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(card).toHaveCount(0);
  expect((await read(owner, `${item}/content`)).status()).toBe(404);
});
