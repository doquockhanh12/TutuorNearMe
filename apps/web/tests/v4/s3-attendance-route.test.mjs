import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutor = '10000000-0000-4000-8000-000000000010';
const learner = '10000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000022';
const lessonId = '79000000-0000-4000-8000-000000000023';
const base = `/api/lessons/${lessonId}`;
const lesson = {
  id: lessonId, request_id: requestId, tutor_id: tutor, learner_id: learner,
  learning_title_snapshot: 'Buổi học trực tuyến', starts_at: '2030-12-09T03:00:00Z', ends_at: '2030-12-09T03:45:00Z',
  fee_per_session_minor: '180000', format: 'online', status: 'scheduled',
};

test('LES-07 Tutor can open and submit online attendance from the desktop lesson detail', { timeout: 30_000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    const writes = [];
    let events = [];
    await page.addInitScript(() => {
      window.gpsCalls = 0;
      Object.defineProperty(navigator, 'geolocation', { value: {
        getCurrentPosition() { window.gpsCalls += 1; },
      } });
    });
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (request.method() === 'GET') {
        if (path === '/api/lessons') return reply({ data: [lesson], meta: { page: 1, limit: 50, hasMore: false } });
        if (path === base) return reply(lesson);
        if (path === `/api/requests/${requestId}`) return reply({ id: requestId, tutor_id: tutor, learner_id: learner, status: 'accepted' });
        if (path === `${base}/completion`) return reply({
          lessonId, status: 'scheduled', attendance: { format: 'online', events }, evidence: [],
        });
      } else if (request.method() === 'POST' && path.startsWith(base)) {
        writes.push(path);
        if (path.endsWith('/upload-intent')) return reply({
          captureId: 'capture', captureNonce: 'nonce', evidenceId: 'evidence', state: 'open',
          gpsRequired: false, gpsReady: false, expiresAt: '2099-01-01T00:00:00Z',
        });
        if (path.endsWith('/content')) return reply({ evidenceId: 'evidence' });
        if (path.endsWith('/attendance')) {
          const event = { attendanceId: 'event', eventType: 'check_in', verificationResult: 'verified', recordedAt: lesson.starts_at };
          events = [event];
          return reply(event);
        }
      }
      return route.fallback();
    });
    await page.goto(`/tutor/classes/${lessonId}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel).toContainText('Chưa có thông tin về thời hạn phản hồi');
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 2;
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await panel.getByLabel(/Ảnh minh chứng \(chụp mới/).setInputFiles({
      name: 'attendance.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    }, { timeout: 5000 });
    await panel.getByRole('button', { name: 'Bắt đầu chụp & gửi điểm danh' }).click({ timeout: 5000 });
    await expect(panel.getByText(/Check-in · .*Đã xác minh/)).toBeVisible();
    expect(writes).toEqual([`${base}/attendance/evidence/upload-intent`, `${base}/evidence/evidence/content`, `${base}/attendance`]);
    expect(await page.evaluate(() => window.gpsCalls)).toBe(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
