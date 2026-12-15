import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('lesson materials: both roles can download, tutor uploads both kinds, homework remains separate', { timeout: 60000 }, async () => {
  const server = await createServer({ configFile: false, plugins: [react(), {
    name: 'lesson-material-test-page',
    resolveId(id) { if (id === 'virtual:material-test') return '\0virtual:material-test'; },
    load(id) {
      if (id === '\0virtual:material-test') return `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import LessonHomework from '/src/features/domain/LessonHomework.jsx';
        createRoot(document.getElementById('root')).render(React.createElement(LessonHomework, { lessonId: 'lesson-1', role: new URLSearchParams(location.search).get('role') }));`;
    },
    configureServer(vite) {
      vite.middlewares.use('/material-test', (req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end(`<div id="root"></div><script type="module">
          import RefreshRuntime from '/@react-refresh';
          RefreshRuntime.injectIntoGlobalHook(window);
          window.$RefreshReg$ = () => {};
          window.$RefreshSig$ = () => type => type;
          window.__vite_plugin_react_preamble_installed__ = true;
          await import('/@id/virtual:material-test');
        </script>`);
      });
    },
  }], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
    const items = [
      { id: 'main', kind: 'lesson_material', originalName: 'Chinh.pdf', readyAt: '2026-11-30T10:00:00Z', onTime: true },
      { id: 'extra', kind: 'reference', originalName: 'Bo-sung.pdf', readyAt: '2026-11-30T11:00:00Z', onTime: false },
      { id: 'hw', kind: 'homework', originalName: 'Bai-tap.pdf', submissionDeadlineAt: '2026-12-01T10:00:00Z' },
    ];
    const uploads = [];
    const downloads = [];
    const context = await browser.newContext({ baseURL, acceptDownloads: true });
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return route.fallback();
      if (path === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'csrf' } });
      if (path === '/api/lessons/lesson-1/materials' && request.method() === 'GET') return route.fulfill({ json: { items } });
      if (path === '/api/lessons/lesson-1/materials' && request.method() === 'POST') {
        const body = request.postData();
        const field = name => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]+)`).exec(body)?.[1];
        uploads.push({ kind: field('kind'), operationId: field('operationId'), originalName: field('originalName'), body, csrf: request.headers()['x-csrf-token'] });
        items.push({ id: `uploaded-${uploads.length}`, kind: field('kind'), originalName: field('originalName'), onTime: false });
        return route.fulfill({ json: {}, status: 201 });
      }
      if (path.endsWith('/submissions')) return route.fulfill({ status: 403, json: { message: 'Bài nộp không khả dụng' } });
      if (path.endsWith('/download')) {
        downloads.push(path);
        return route.fulfill({ body: 'fixture', headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="safe.pdf"' } });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    const tutor = await context.newPage();
    await tutor.goto('/material-test?role=tutor');
    const materials = tutor.getByRole('region', { name: 'Tài liệu buổi học' });
    await expect(materials.getByText('Chinh.pdf')).toBeVisible();
    await expect(materials.getByText(/Tài liệu chính.*Đúng hạn/)).toBeVisible();
    await expect(materials.getByText(/Tài liệu bổ sung.*Nộp muộn/)).toBeVisible();
    await expect(tutor.getByRole('heading', { name: 'Bai-tap.pdf' })).toBeVisible();
    await expect(materials.getByText('Bai-tap.pdf')).toHaveCount(0);
    for (const [kind, name] of [['lesson_material', 'new-main.pdf'], ['reference', 'new-extra.pdf']]) {
      await materials.getByRole('button', { name: 'Thêm tài liệu' }).click();
      await materials.getByLabel('Loại tài liệu').selectOption(kind);
      await materials.getByLabel('Chọn tệp tài liệu').setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from('fixture') });
      await materials.getByRole('button', { name: 'Tải tài liệu lên' }).click();
      await expect(materials.getByText(name)).toBeVisible();
    }
    assert.deepEqual(uploads.map(({ kind, originalName }) => [kind, originalName]), [['lesson_material', 'new-main.pdf'], ['reference', 'new-extra.pdf']]);
    for (const upload of uploads) {
      assert.match(upload.operationId, /^[0-9a-f-]{36}$/i);
      assert.equal(upload.csrf, 'csrf');
      assert.match(upload.body, /name="file"; filename=/);
    }
    const learner = await context.newPage();
    await learner.goto('/material-test?role=learner');
    const learnerMaterials = learner.getByRole('region', { name: 'Tài liệu buổi học' });
    await expect(learnerMaterials.getByText('Chinh.pdf')).toBeVisible();
    await expect(learnerMaterials.getByRole('button', { name: 'Thêm tài liệu' })).toHaveCount(0);
    for (const [page, region, name] of [[tutor, materials, 'Chinh.pdf'], [learner, learnerMaterials, 'Bo-sung.pdf']]) {
      const downloading = page.waitForEvent('download');
      await region.locator('article').filter({ hasText: name }).getByRole('button', { name: 'Tải tài liệu' }).click();
      assert.equal((await downloading).suggestedFilename(), 'safe.pdf');
    }
    assert.deepEqual(downloads, ['/api/lessons/lesson-1/materials/main/download', '/api/lessons/lesson-1/materials/extra/download']);
    await context.close();
  } finally {
    await browser?.close();
    await server.close();
  }
});
