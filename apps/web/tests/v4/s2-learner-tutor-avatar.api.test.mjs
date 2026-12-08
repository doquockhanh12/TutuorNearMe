import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f6200000-0000-4000-8000-000000000001';
const tutorAccountId = 'f6200000-0000-4000-8000-000000000002';
const offeringId = 'f6200000-0000-4000-8000-000000000003';
const persona = 'Gia sư ảnh hồ sơ tổng hợp';
const profileRoute = `/tutors/${tutorId}`;
const offeringRoute = `${profileRoute}?offering=${offeringId}`;
const detailPath = `/api${profileRoute}`;
const offeringPath = `${detailPath}/offerings/${offeringId}`;
const avatarPath = `/api/users/${tutorAccountId}/avatar`;
const contentPath = `${avatarPath}/content`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');

const avatar = Object.freeze({
  id: 'f6200000-0000-4000-8000-000000000004', status: 'active', mimeType: 'image/png', sizeBytes: png.length,
  createdAt: '2026-12-08T02:00:00.000Z', url: contentPath, expiresIn: 60,
});
const profileRecord = {
  id: tutorId, users_tutor_profiles_user_idTousers: { id: tutorAccountId, display_name: persona }, tutor_offerings: [],
};
const offeringRecord = {
  id: offeringId, title: 'Đại số ảnh hồ sơ tổng hợp', description: 'Gói học tổng hợp',
  tutor: { id: tutorId, displayName: persona, rating: { average: null, count: 0 } },
  discipline: { id: 'f6200000-0000-4000-8000-000000000005', name: 'Toán' },
  educationLevels: [], formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '180000', currency: 'VND', schedule: null,
};

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function desktop({ offeringAllowed = true, avatarResult, contentResult } = {}) {
  const fixture = await scenario(browser, { role: 'learner' }, { width: 1440 });
  const { context, page } = fixture;
  const calls = [];
  const recordRead = route => {
    const headers = route.request().headers();
    const path = new URL(route.request().url()).pathname;
    calls.push({ path, actor: headers['x-account-id'], hasContext: Boolean(headers['x-account-context']) });
  };
  await context.route(`**${detailPath}`, route => { recordRead(route); return route.fulfill({ json: profileRecord }); });
  await context.route(`**${offeringPath}`, route => {
    recordRead(route);
    return offeringAllowed ? route.fulfill({ json: offeringRecord })
      : route.fulfill({ status: 403, json: { code: 'IDENTITY_VERIFICATION_REQUIRED' } });
  });
  await context.route(`**${avatarPath}`, route => {
    recordRead(route);
    return route.fulfill(avatarResult?.() || { json: { userId: tutorAccountId, avatar } });
  });
  await context.route(`**${contentPath}`, route => {
    recordRead(route);
    return route.fulfill(contentResult?.() || {
      status: 200, contentType: 'image/png', body: png, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  });
  const attemptedResources = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/users\/[^/]+\/avatar(?:\/content)?$/.test(path)) attemptedResources.push(path);
  });
  return { ...fixture, calls, attemptedResources };
}

const profilePicture = page => page.getByRole('img', { name: `Ảnh đại diện của ${persona}`, exact: true });
async function showsRealAvatar(page) {
  const picture = profilePicture(page);
  await expect(picture).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => picture.evaluate(image => image.naturalWidth)).toBe(1);
}
const avatarCalls = calls => calls.filter(call => call.path === avatarPath || call.path === contentPath);

test('T-API-139-WEB-LIVE T-API-140-WEB-LIVE Tutor and Offering desktop links use the authenticated account ID and same-origin avatar', { timeout: 25000 }, async () => {
  const { context, page, calls, attemptedResources, pageErrors } = await desktop();
  try {
    for (const path of [profileRoute, offeringRoute]) {
      const start = calls.length;
      await page.goto(path);
      await expect(page.getByRole('heading', { name: persona, exact: true })).toBeVisible();
      await showsRealAvatar(page);
      const routeCalls = calls.slice(start);
      assert.deepEqual(routeCalls.map(call => call.path), path === profileRoute
        ? [detailPath, avatarPath, contentPath]
        : [offeringPath, detailPath, avatarPath, contentPath]);
      for (const call of avatarCalls(routeCalls)) {
        assert.equal(call.actor, '10000000-0000-4000-8000-000000000001');
        assert.equal(call.hasContext, true);
      }
    }
    assert.deepEqual(attemptedResources, [avatarPath, contentPath, avatarPath, contentPath]);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('API-139 API-140 desktop shows source request IDs and retries metadata and bytes in place', { timeout: 25000 }, async () => {
  let metaError = true;
  let contentError = true;
  const { context, page, calls } = await desktop({
    avatarResult: () => metaError ? { status: 500, json: { requestId: 's2-avatar-metadata-source' } } : undefined,
    contentResult: () => contentError ? { status: 500, json: { requestId: 's2-avatar-content-source' } } : undefined,
  });
  const retry = page.getByRole('button', { name: 'Thử lại ảnh đại diện' });
  const feedback = requestId => page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: requestId });
  try {
    await page.goto(offeringRoute);
    await expect(feedback('s2-avatar-metadata-source')).toBeVisible();
    assert.deepEqual(avatarCalls(calls).map(call => call.path), [avatarPath]);
    metaError = false;
    await retry.click();
    await expect(feedback('s2-avatar-content-source')).toBeVisible();
    await expect(feedback('s2-avatar-metadata-source')).toHaveCount(0);
    contentError = false;
    await retry.click();
    await showsRealAvatar(page);
    await expect(retry).toHaveCount(0);
    await expect(feedback('s2-avatar-content-source')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: persona, exact: true })).toBeVisible();
    assert.deepEqual(avatarCalls(calls).map(call => call.path), [avatarPath, avatarPath, contentPath, avatarPath, contentPath]);
  } finally { await context.close(); }
});

test('API-139 API-140 desktop accepts absent metadata and 404 bytes, and declines a nonmatching same-origin descriptor', { timeout: 22000 }, async () => {
  let record = null;
  const { context, page, attemptedResources } = await desktop({
    avatarResult: () => ({ json: { userId: tutorAccountId, avatar: record } }),
    contentResult: () => ({ status: 404, json: { code: 'AVATAR_NOT_FOUND' } }),
  });
  try {
    await page.goto(profileRoute);
    await expect.poll(() => attemptedResources).toEqual([avatarPath]);
    await expect(page.getByRole('img', { name: `Ảnh đại diện của ${persona}` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Thử lại ảnh đại diện' })).toHaveCount(0);

    record = { ...avatar, url: '/api/users/me/avatar/content' };
    await page.reload();
    await expect(page.getByRole('button', { name: 'Thử lại ảnh đại diện' })).toBeVisible();
    await expect(page.locator('.profile-identity img[src^="blob:"]')).toHaveCount(0);
    assert.deepEqual(attemptedResources, [avatarPath, avatarPath]);

    record = avatar;
    const missing = page.waitForResponse(response => new URL(response.url()).pathname === contentPath, { timeout: 5000 });
    await page.reload();
    expect((await missing).status()).toBe(404);
    await expect(page.getByRole('img', { name: `Ảnh đại diện của ${persona}` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Thử lại ảnh đại diện' })).toHaveCount(0);
    assert.deepEqual(attemptedResources, [avatarPath, avatarPath, avatarPath, contentPath]);
  } finally { await context.close(); }
});

test('API-139 API-140 desktop does not start the avatar lookup before Offering authorization', { timeout: 22000 }, async () => {
  const { context, page, calls, attemptedResources } = await desktop({ offeringAllowed: false });
  try {
    await page.goto(offeringRoute);
    await expect(page.getByRole('heading', { name: 'Chưa thể xem hồ sơ' })).toBeVisible();
    assert.deepEqual(calls.map(call => call.path), [offeringPath]);
    assert.deepEqual(attemptedResources, []);
  } finally { await context.close(); }
});
