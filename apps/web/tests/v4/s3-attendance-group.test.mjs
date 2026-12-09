import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = '10000000-0000-4000-8000-000000000010';
const learnerId = '10000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000032';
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

test('TE-E05-03 Tutor opens the group end, sees its real check-in and submits checkout with the displayed revision', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'tutor' });
    const intents = [];
    const detailReads = [];
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const reply = json => route.fulfill({ json });
      if (request.method() === 'POST' && path.endsWith('/attendance/evidence/upload-intent')) {
        intents.push({ path, body: request.postDataJSON() });
        return route.fulfill({ status: 409, json: { code: 'ATTENDANCE_GROUP_CHANGED' } });
      }
      if (request.method() !== 'GET') return route.fallback();
      if (path === '/api/lessons') return reply({ data: lessons, meta: { page: 1, limit: 50, hasMore: false } });
      for (const row of lessons) {
        if (path === idPath(row.id)) {
          detailReads.push(row.id);
          return reply({ ...row, attendanceGroup: { groupLessonIds: [first, last], groupRevision, startsAt: timestamp, endsAt: lessons[1].ends_at } });
        }
        if (path === `${idPath(row.id)}/completion`) return reply({
          lessonId: row.id, status: 'scheduled', evidence: [], attendance: { format: 'online', events: row.id === first ? [checkIn] : [] },
        });
      }
      if (path === `/api/requests/${requestId}`) return reply({ id: requestId, tutor_id: tutorId, learner_id: learnerId, status: 'accepted' });
      return route.fallback();
    });
    await page.goto(`/tutor/classes/${last}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel.getByText(/Check-in · .*Đã xác minh/)).toHaveCount(1);
    const form = panel.getByRole('form', { name: 'Điểm danh buổi học' });
    await expect(form.getByLabel('Thao tác')).toHaveValue('check_out');
    await form.locator('input[type=file]').setInputFiles({ name: 'checkout.png', mimeType: 'image/png', buffer: Buffer.from('synthetic fixture') });
    await form.getByRole('button', { name: 'Bắt đầu chụp & gửi điểm danh' }).click();
    await expect.poll(() => intents).toEqual([{ path: `${idPath(last)}/attendance/evidence/upload-intent`, body: {
      eventType: 'check_out', groupRevision, operationId: expect.stringMatching(/^[\da-f-]{36}$/i),
    } }]);
    expect(detailReads).toContain(last);
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
