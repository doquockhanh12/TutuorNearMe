import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

test('verified deletion confirms, retries the same operation and shows pending after refresh', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, appType: 'spa' });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    let status = 'verified';
    const operations = [];
    await page.route(/\/api\/(?:auth|tutors)\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'token' } });
      if (request.method() === 'DELETE') {
        operations.push(request.postDataJSON().operationId);
        if (operations.length === 1) return route.abort();
        status = 'deletion_requested';
        return route.fulfill({ json: { id: 'doc', status, canRemove: false, retryAfter: 7200 } });
      }
      return route.fulfill({ json: { data: [{ id: 'doc', fileName: 'degree.pdf', documentType: 'degree', sizeBytes: 1, status, canRemove: status === 'verified' }], meta: { hasMore: false } } });
    });
    const url = `http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route(url + '/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
    await page.goto(url);
    await page.evaluate(async () => {
      document.body.innerHTML = '<div id="test-root"></div>';
      await import('/@react-refresh').then(m => { m.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true; });
      await import('/tests/tutor-credentials-harness.jsx');
    });
    await page.getByText('degree.pdf').waitFor();
    assert.equal(await page.getByText('Thay thế', { exact: true }).count(), 0);
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: 'Xóa', exact: true }).click();
    assert.equal(operations.length, 0);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Xóa', exact: true }).click();
    await page.getByRole('alert').waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Xóa', exact: true }).click();
    await page.getByRole('heading', { name: 'Đang xóa' }).waitFor();
    assert.equal(operations.length, 2);
    assert.equal(operations[0], operations[1]);
    assert.equal(await page.getByRole('button', { name: 'Xem' }).count(), 0);
    await page.getByRole('button', { name: 'Làm mới' }).click();
    await page.getByText('Đang chờ xóa').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Xóa', exact: true }).count(), 0);
  } finally { if (browser) await browser.close(); await server.close(); }
});



