import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const documentId = 'f5200000-0000-4000-8000-000000000001';
const fileName = 'chung-chi-da-xac-minh-tong-hop.png';
const documents = '/api/tutors/me/documents';
const item = documents + '/' + documentId;
const profilePath = '/tutor/profile';
const document = {
  id: documentId, fileName, documentType: 'certificate', mimeType: 'image/png', sizeBytes: 68,
  status: 'verified', reviewStatus: 'verified', canRemove: true, canPublish: false,
};
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test('TUT-17 verified certificate retains its pending state after a hard desktop reload', { timeout: 30_000 }, async () => {
  const browser = await browserFixture();
  const { context, page, pageErrors } = await scenario(browser, { role: 'tutor' });
  const mutations = [];
  const listStates = [];
  let pending = false;
  const pendingDocument = { ...document, status: 'deletion_requested', canRemove: false };
  try {
    // The profile workspace loads these catalogs as raw arrays, unlike paged reads.
    const arrayCatalogs = new Set(['/api/catalog/disciplines', '/api/catalog/education-levels', '/api/catalog/skill-levels']);
    await context.route(url => arrayCatalogs.has(url.pathname), route => route.fulfill({ json: [] }));
    await context.route(url => url.pathname === documents, async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const row = pending ? pendingDocument : document;
      listStates.push(row.status);
      return route.fulfill({
        json: { data: [row], meta: { page: 1, limit: 20, hasMore: false } },
        headers: { 'cache-control': 'private, no-store' },
      });
    });
    await context.route(url => url.pathname === item, async route => {
      const request = route.request();
      if (request.method() !== 'DELETE') return route.fallback();
      const { operationId } = request.postDataJSON();
      mutations.push(operationId);
      if (mutations.length === 1) return route.abort('failed');
      pending = true;
      return route.fulfill({
        json: { id: documentId, status: pendingDocument.status, canRemove: false, retryAfter: 7200 },
        headers: { 'cache-control': 'private, no-store' },
      });
    });

    await page.goto(profilePath);
    const panel = page.getByRole('region', { name: 'Bằng cấp & chứng chỉ' });
    const activeRow = panel.getByRole('listitem').filter({ hasText: fileName });
    const remove = activeRow.getByRole('button', { name: 'Xóa', exact: true });
    await expect(activeRow.getByText('Đã xác minh', { exact: true })).toBeVisible();
    await expect(activeRow.getByRole('button', { name: 'Xem', exact: true })).toBeVisible();

    page.once('dialog', dialog => dialog.dismiss());
    await remove.click();
    assert.deepEqual(mutations, []);
    await expect(remove).toBeEnabled();

    page.once('dialog', dialog => dialog.accept());
    await remove.click();
    await expect(panel.getByRole('alert')).toContainText('Vui lòng thử lại');
    assert.equal(mutations.length, 1);
    assert.match(mutations[0], idPattern);

    page.once('dialog', dialog => dialog.accept());
    await remove.click();
    await expect(panel.getByRole('heading', { name: 'Đang xóa', exact: true })).toBeVisible();
    await expect(panel.getByRole('listitem').filter({ hasText: fileName })).toContainText('Đang chờ xóa');
    assert.deepEqual(mutations, [mutations[0], mutations[0]]);
    await expect.poll(() => listStates.filter(state => state === 'deletion_requested').length).toBeGreaterThan(0);

    const pendingReads = listStates.filter(state => state === 'deletion_requested').length;
    const navigation = await page.reload();
    assert.equal(navigation.status(), 200);
    await expect(page).toHaveURL(url => url.pathname === profilePath);
    await expect.poll(() => listStates.filter(state => state === 'deletion_requested').length).toBeGreaterThan(pendingReads);
    await expect(panel.getByRole('heading', { name: 'Đang xóa', exact: true })).toBeVisible();
    const pendingRow = panel.getByRole('listitem').filter({ hasText: fileName });
    await expect(pendingRow).toHaveCount(1);
    await expect(pendingRow).toContainText('Đang chờ xóa');
    await expect(pendingRow.getByRole('button', { name: 'Xem', exact: true })).toHaveCount(0);
    await expect(pendingRow.getByRole('button', { name: 'Xóa', exact: true })).toHaveCount(0);
    assert.deepEqual(mutations, [mutations[0], mutations[0]]);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
    await browser.close();
  }
});
