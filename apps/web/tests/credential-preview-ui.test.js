import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const { PDFDocument } = createRequire(new URL('../../api/package.json', import.meta.url))('pdf-lib');

test('PDF.js renders one page on demand in an opaque, network-blocked sandbox without PDF scripting', { timeout: 120000 }, async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]).drawText('Synthetic certificate');
  pdf.addPage([200, 200]).drawText('Second page');
  pdf.addJavaScript('blocked', 'globalThis.PDF_SCRIPT_EXECUTED = true; fetch("https://example.test/leak");');
  const bytes = await pdf.save();
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, appType: 'spa' });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const errors = [];
    const diagnostics = [];
    page.on('pageerror', error => errors.push(error.message));
    const consoleError = message => {
      if (message.type() === 'error' && diagnostics.length < 10) diagnostics.push(message.text().slice(0, 500));
    };
    page.on('console', consoleError);
    const base = `http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route(base + '/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="test-root"></div></body></html>' }));
    await page.goto(base);
    await page.evaluate(async () => {
      await import('/@react-refresh').then(m => { m.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true; });
      await import('/tests/credential-preview-harness.jsx');
    });
    await page.evaluate(data => window.showCredentialPreview(data), Array.from(bytes));
    const frame = page.frameLocator('iframe');
    await frame.getByText('Trang 1 / 2', { exact: true }).waitFor({ timeout: 30000 }).catch(error => {
      throw new Error(`${error.message}; browser errors=${JSON.stringify(errors)}; diagnostics=${JSON.stringify(diagnostics)}`);
    });
    page.off('console', consoleError);
    assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
    assert.equal(await frame.locator('canvas').count(), 1);
    const sandbox = page.frames().find(item => item.url() === 'about:srcdoc');
    const security = await sandbox.evaluate(async () => {
      let parentBlocked = false;
      let networkBlocked = false;
      try { void parent.document.body; } catch { parentBlocked = true; }
      try { await fetch('https://example.test/leak'); } catch { networkBlocked = true; }
      return { origin: self.origin, parentBlocked, networkBlocked, scriptExecuted: globalThis.PDF_SCRIPT_EXECUTED === true,
        area: document.getElementById('page').width * document.getElementById('page').height,
        annotations: document.querySelectorAll('a,input,form,object,embed').length };
    });
    assert.deepEqual({ ...security, area: 0 }, { origin: 'null', parentBlocked: true, networkBlocked: true, scriptExecuted: false, area: 0, annotations: 0 });
    assert.ok(security.area > 0 && security.area <= 4_000_000);
    await frame.getByRole('button', { name: 'Trang sau' }).click();
    await frame.getByText('Trang 2 / 2', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.equal(await page.locator('iframe').count(), 0);
    assert.deepEqual(errors, []);
  } finally { if (browser) await browser.close(); await server.close(); }
});
