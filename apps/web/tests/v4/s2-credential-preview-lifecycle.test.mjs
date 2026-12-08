import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const documents = '/api/tutors/me/documents';
const profile = '/tutor/profile';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBXsAAAAASUVORK5CYII=', 'base64');
const records = ['A', 'B'].map((name, index) => ({
  id: `7a180000-0000-4000-8000-00000000000${index + 1}`,
  fileName: `Chứng chỉ tổng hợp ${name}.png`,
  documentType: 'certificate', mimeType: 'image/png', sizeBytes: png.length,
  status: 'verified', reviewStatus: 'verified', canRemove: true, canPublish: false,
}));
const [first, second] = records;
const catalogs = new Set(['/api/catalog/disciplines', '/api/catalog/education-levels', '/api/catalog/skill-levels']);
const contentPath = doc => `${documents}/${doc.id}/content`;

test('TUT-18 desktop cancels an old private preview, recovers after a network failure and clears it after session expiry', { timeout: 30_000 }, async () => {
  const browser = await browserFixture();
  const account = { role: 'tutor' };
  const { context, page, pageErrors } = await scenario(browser, account, { width: 1440 });
  const held = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let mode = 'hold-first';
  const reads = [];
  try {
    await context.route(url => catalogs.has(url.pathname), route => route.fulfill({ json: [] }));
    await context.route(url => url.pathname === documents, route => route.fulfill({
      json: { data: records, meta: { page: 1, limit: 20, hasMore: false } },
    }));
    for (const doc of records) {
      await context.route(url => url.pathname === `${documents}/${doc.id}/access`, route => (
        mode === 'expired'
          ? route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID', message: 'Phiên đã hết hạn.' } })
          : route.fulfill({ json: { url: contentPath(doc) } })
      ));
      await context.route(url => url.pathname === contentPath(doc), async route => {
        assert.equal(route.request().method(), 'GET');
        reads.push(doc.id);
        if (mode === 'hold-first' && doc === first) {
          entered.resolve();
          await held.promise;
          return route.abort('aborted').catch(() => {});
        }
        if (mode === 'network-error') return route.abort('failed');
        return route.fulfill({ status: 200, contentType: 'image/png', body: png, headers: { 'Cache-Control': 'private, no-store' } });
      });
    }

    await page.goto(profile);
    const panel = page.getByRole('region', { name: 'Bằng cấp & chứng chỉ' });
    const open = doc => panel.getByRole('listitem').filter({ hasText: doc.fileName }).getByRole('button', { name: 'Xem', exact: true }).click();
    const oldRead = page.waitForEvent('requestfailed', req => new URL(req.url()).pathname === contentPath(first));
    void oldRead.catch(() => {});
    await open(first);
    await entered.promise;
    await open(second);
    const blocked = await oldRead;
    assert.match(blocked.failure()?.errorText ?? '', /ABORTED|CANCELED/i);
    held.resolve();
    const secondDialog = page.getByRole('dialog', { name: `Xem ${second.fileName}` });
    await expect(secondDialog.getByRole('img')).toHaveAttribute('src', /^blob:/);
    await expect(page.getByRole('dialog', { name: `Xem ${first.fileName}` })).toHaveCount(0);
    await secondDialog.getByRole('button', { name: 'Đóng', exact: true }).click();

    mode = 'network-error';
    await open(first);
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    mode = 'ready';
    await open(first);
    const firstDialog = page.getByRole('dialog', { name: `Xem ${first.fileName}` });
    await expect(firstDialog.getByRole('img')).toHaveAttribute('src', /^blob:/);
    mode = 'expired';
    account.role = 'guest';
    await expect.poll(async () => new URL(page.url()).pathname === '/login'
      || (await panel.getByRole('alert').allTextContents()).some(text => /phiên|đăng nhập|quyền xem tài liệu đã thay đổi/i.test(text)),
    { timeout: 9000 }).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    account.role = 'learner';
    await page.goto('/learner/search');
    await expect(page).toHaveURL(url => url.pathname === '/learner/search');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('dialog', { name: `Xem ${first.fileName}` })).toHaveCount(0);
    await expect(page.getByRole('img', { name: first.fileName })).toHaveCount(0);
    assert.deepEqual(reads, [first.id, second.id, first.id, first.id]);
    assert.deepEqual(pageErrors, []);
  } finally {
    held.resolve();
    await context.close();
    await browser.close();
  }
});
