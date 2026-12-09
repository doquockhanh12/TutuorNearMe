import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = '10000000-0000-4000-8000-000000000010';
const learnerId = '10000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000032';
const classId = '79000000-0000-4000-8000-000000000035';
const first = '79000000-0000-4000-8000-000000000033';
const last = '79000000-0000-4000-8000-000000000034';
const groupRevision = 'a'.repeat(64);
const idPath = id => `/api/lessons/${id}`;
const timestamp = '2030-12-09T03:00:00Z';
const session = { request_id: requestId, tutor_id: tutorId, learner_id: learnerId,
  learning_title_snapshot: 'Nhóm buổi liền nhau', fee_per_session_minor: '180000', format: 'online', status: 'scheduled' };
const lessons = [
  { ...session, id: first, starts_at: timestamp, ends_at: '2030-12-09T03:45:00Z' },
  { ...session, id: last, starts_at: '2030-12-09T03:45:00Z', ends_at: '2030-12-09T04:30:00Z' },
];
const checkIn = { attendanceId: 'check-in', eventType: 'check_in', verificationResult: 'verified', recordedAt: timestamp };

test('TE-E05-03 a checkout with the displayed revision updates both lesson views without duplicating events', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    const intents = [];
    const detailReads = [];
    let checkout;
    const handleApi = async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (request.method() === 'POST' && path.endsWith('/attendance/evidence/upload-intent')) {
        intents.push({ path, body: request.postDataJSON() });
        return reply({ captureId: 'end-capture', evidenceId: 'end-evidence', captureNonce: 'end-nonce',
          gpsRequired: false, state: 'open', expiresAt: '2099-01-01T00:00:00Z' });
      }
      if (request.method() === 'POST' && path.endsWith('/evidence/end-evidence/content')) {
        return reply({ evidenceId: 'end-evidence' });
      }
      if (request.method() === 'POST' && path === `${idPath(last)}/attendance`) {
        checkout = { attendanceId: 'check-out', eventType: 'check_out', verificationResult: 'verified', recordedAt: lessons[1].ends_at };
        return reply(checkout);
      }
      if (request.method() !== 'GET') return route.fallback();
      if (path === '/api/lessons') return reply({ data: lessons, meta: { page: 1, limit: 50, hasMore: false } });
      if (path === `/api/classes/${classId}`) return reply({ ...session, id: classId, title: session.learning_title_snapshot,
        status: 'matched', moderation_status: 'approved' });
      for (const row of lessons) {
        if (path === idPath(row.id)) {
          detailReads.push(row.id);
          return reply({ ...row, attendanceGroup: { groupLessonIds: [first, last], groupRevision, startsAt: timestamp, endsAt: lessons[1].ends_at } });
        }
        if (path === `${idPath(row.id)}/completion`) return reply({
          lessonId: row.id, status: 'scheduled', evidence: [], attendance: {
            format: 'online', events: row.id === first ? [checkIn] : checkout ? [checkout] : [],
          },
        });
      }
      if (path === `/api/requests/${requestId}`) return reply({ id: requestId, tutor_id: tutorId, learner_id: learnerId, status: 'accepted' });
      return route.fallback();
    };
    await context.route('**/api/**', handleApi);
    await page.goto(`/tutor/classes/${last}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel.getByText(/Check-in · .*Đã xác minh/)).toHaveCount(1);
    const form = panel.getByRole('form', { name: 'Điểm danh buổi học' });
    await expect(form.getByLabel('Thao tác')).toHaveValue('check_out');
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 2;
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await form.locator('input[type=file]').setInputFiles({ name: 'checkout.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await form.getByRole('button', { name: 'Bắt đầu chụp & gửi điểm danh' }).click();
    await expect.poll(() => intents).toEqual([{ path: `${idPath(last)}/attendance/evidence/upload-intent`, body: {
      eventType: 'check_out', groupRevision, operationId: expect.stringMatching(/^[\da-f-]{36}$/i),
    } }]);
    const verify = activePanel => expect(activePanel.getByText(/Check-out · .*Đã xác minh/)).toHaveCount(1);
    await verify(panel);
    await page.goto(`/tutor/classes/${first}`);
    await verify(panel);
    const learner = await scenario(browser, { role: 'learner' });
    await learner.context.route('**/api/**', handleApi);
    await learner.page.goto(`/learner/classes/${classId}?lesson=${last}`);
    await verify(learner.page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' }));
    expect(learner.pageErrors).toEqual([]);
    expect(detailReads).toContain(last);
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
