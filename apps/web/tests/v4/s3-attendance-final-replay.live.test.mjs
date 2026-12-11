import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { expect } from '@playwright/test';

const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('LES-10 native browser recovers a committed attendance after a lost response', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra khôi phục kết quả điểm danh.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request), lesson = lessons[0].id, path = `/api/lessons/${lesson}/attendance`;
  const objects = new Map(), originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if (url.pathname === '/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({ id: 'lesson-evidence-private', public: false }));
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (url.pathname.startsWith(prefix)) {
      const key = url.pathname.slice(prefix.length), method = options?.method || 'GET';
      if (method === 'POST') { if (objects.has(key)) return Promise.resolve(new Response(null, { status: 409 })); objects.set(key, Buffer.from(options.body)); return Promise.resolve(new Response(null, { status: 200 })); }
      const bytes = objects.get(key); if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
      return Promise.resolve(new Response(method === 'HEAD' ? null : bytes, { status: 200, headers: { etag: '"fixture"', 'content-length': String(bytes.length) } }));
    }
    return originalFetch(input, options);
  };
  try {
    const page = tutor.page;
    await page.goto(`/tutor/classes/${lesson}`);
    const panel = page.getByRole('form', { name: 'Điểm danh buổi học' });
    const image = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#718c68' } }).png().toBuffer();
    await panel.getByLabel(/Ảnh minh chứng/).setInputFiles({ name: 'capture.png', mimeType: 'image/png', buffer: image });
    let committed, sent;
    await page.route(url => url.pathname === path, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      sent = route.request().postDataJSON();
      const response = await route.fetch();
      committed = { status: response.status(), body: await response.json() };
      await route.fulfill({ status: 503, json: { statusCode: 503, code: 'UNAVAILABLE', message: 'Tạm thời chưa thể xác nhận kết quả.', requestId: 'ATT-LOST-503' } });
    }, { times: 1 });
    const final = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'POST');
    await panel.getByRole('button', { name: 'Bắt đầu chụp & gửi điểm danh' }).click();
    expect((await final).status()).toBe(503);
    expect(committed.status, `real attendance status ${committed.status}, code ${committed.body.code || 'none'}`).toBe(200);
    expect(committed.body.verificationResult).toBe('verified');
    await expect(panel.getByRole('alert')).toBeVisible();
    const before = (await db.query('SELECT capture_id,event_type,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lesson])).rows;
    expect(before).toEqual([{ capture_id: sent.captureId, event_type: 'check_in', verification_result: 'verified' }]);
    const status = page.waitForResponse(r => new URL(r.url()).pathname === `${path}/captures/${sent.captureId}` && r.request().method() === 'GET');
    await panel.getByRole('button', { name: 'Kiểm tra lại trạng thái phiên' }).click();
    const read = await status, recovered = await read.json();
    expect(read.status(), `capture GET status ${read.status()}, code ${recovered.code || 'none'}`).toBe(200);
    expect(recovered).toMatchObject({ captureId: sent.captureId, state: 'completed', result: { verificationResult: 'verified' } });
    await expect(page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' }).getByText(/Check-in.*Đã xác minh/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' }).getByText(/Check-in.*Đã xác minh/)).toBeVisible();
    expect((await db.query('SELECT capture_id,event_type,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lesson])).rows).toEqual(before);
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch = originalFetch; }
});
