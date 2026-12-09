import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium, expect } from '@playwright/test';

test('LES-07 online attendance uploads a fresh image and finalizes without location', { timeout: 30000 }, async () => {
  const vite = await createServer({ root: new URL('../..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), server: { host: '127.0.0.1', port: 0, hmr: false }, configFile: false, esbuild: { jsx: 'automatic' }, plugins: [{
    name: 'attendance-fixture', resolveId(id) { if (id === 'virtual:attendance-fixture') return '\0attendance-fixture'; },
    load(id) { if (id === '\0attendance-fixture') return `import React from 'react'; import { createRoot } from 'react-dom/client';
      import AttendanceCapture from '/src/features/wallet/AttendanceCapture.jsx'; import { setSessionCsrf } from '/src/api/client.js';
      setSessionCsrf('fixture'); createRoot(document.getElementById('root')).render(React.createElement(AttendanceCapture, { lessonId: 'lesson', attendance: { format: 'online', events: [] }, onRecorded: () => { window.recorded = true; } }));`; },
  }] });
  await vite.listen();
  const address = vite.httpServer.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = await chromium.launch(existsSync(edge) ? { executablePath: edge } : {});
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', error => console.error('Browser fixture error:', error.message));
  const calls = [];
  try {
    await page.addInitScript(() => {
      window.locationCalls = 0;
      Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition() { window.locationCalls++; } } });
    });
    await page.route('**/fixture', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/@id/virtual:attendance-fixture"></script>' }));
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const path = new URL(route.request().url()).pathname;
      calls.push(path);
      let json;
      if (path.endsWith('/upload-intent')) json = { captureId: 'capture', evidenceId: 'evidence', captureNonce: 'nonce', gpsRequired: false, gpsReady: false, state: 'open', expiresAt: '2099-01-01T00:00:00Z' };
      else if (path.endsWith('/content')) json = { evidenceId: 'evidence' };
      else if (path.endsWith('/attendance')) json = { recordedAt: '2030-01-01T00:00:00Z', verificationResult: 'verified' };
      else return route.fulfill({ status: 400, json: { code: 'UNEXPECTED_REQUEST' } });
      return route.fulfill({ json });
    });
    await page.goto(`${origin}/fixture`);
    const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2; return canvas.toDataURL('image/png').split(',')[1]; });
    await page.locator('input[type=file]').setInputFiles({ name: 'fresh.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, { timeout: 8000 });
    await page.getByRole('button', { name: 'Bắt đầu chụp & gửi điểm danh' }).click();
    await expect.poll(() => page.evaluate(() => window.locationCalls > 0 || window.recorded === true || Boolean(document.querySelector('[role=alert]'))), { timeout: 5000 }).toBe(true);
    assert.equal(await page.evaluate(() => window.locationCalls), 0);
    assert.equal(await page.evaluate(() => window.recorded), true, await page.locator('[role=alert]').allTextContents());
    assert.deepEqual(calls, ['/api/lessons/lesson/attendance/evidence/upload-intent', '/api/lessons/lesson/evidence/evidence/content', '/api/lessons/lesson/attendance']);
  } finally {
    await browser.close();
    await vite.close();
  }
});
