import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startLiveBackend } from './s1-live/harness.mjs';
import { avatarStorageFixture, storageOrigin } from './s2-live/avatar-storage-fixture.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

let fixture, live, browser, context, actor, page, headers;
const endpoint = '/api/users/me/avatar/upload-intents';

before(async () => {
  fixture = avatarStorageFixture();
  live = await startLiveBackend(fixture.startProfile, undefined, undefined, undefined, { storageFixtureOrigin: storageOrigin });
  browser = await browserFixture();
  await seedPolicies(live.profile.operator);
  actor = await seedAccount(live.profile.operator, 'tutor', 'Gia sư giới hạn dữ liệu', 443);
  context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await context.route('**/*', route => fixture.route(route, live.origin));
  page = await context.newPage();
  headers = await signIn(page, actor, 'tutor', '/tutor/profile');
  await expect(page.getByRole('main')).toBeVisible();
}, { timeout: 110_000 });

after(async () => {
  try { await context?.close(); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { fixture?.restore(); }
    }
  }
});

test('authenticated avatar upload intent rejects malformed and oversized JSON without creating an upload', { timeout: 30_000 }, async () => {
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  const requestHeaders = { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken, 'Content-Type': 'application/json' };
  const rows = async () => (await live.profile.operator.query(
    'SELECT count(*)::int AS count FROM tnm_private.user_avatar_uploads WHERE user_id = $1', [actor.id],
  )).rows[0].count;
  const initialRows = await rows();
  const initialUploads = fixture.uploads.length;
  const post = data => page.request.post(endpoint, { headers: requestHeaders, data });

  const malformed = await post('{"operationId":');
  expect(malformed.status()).toBe(400);
  expect(await rows()).toBe(initialRows);
  expect(fixture.uploads).toHaveLength(initialUploads);

  const oversized = JSON.stringify({ operationId: randomUUID(), fileName: 'synthetic.png', mimeType: 'image/png', sizeBytes: 1, padding: 'x'.repeat(128 * 1024) });
  expect(Buffer.byteLength(oversized)).toBeGreaterThan(120 * 1024);
  expect(Buffer.byteLength(oversized)).toBeLessThan(150 * 1024);
  const response = await post(oversized);
  expect(response.status()).toBe(413);
  expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  expect(await rows()).toBe(initialRows);
  expect(fixture.uploads).toHaveLength(initialUploads);
});
