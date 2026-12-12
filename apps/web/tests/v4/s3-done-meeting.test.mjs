import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learner = '10000000-0000-4000-8000-000000000001';
const classId = '79000000-0000-4000-8000-000000000001';
const requestId = '79000000-0000-4000-8000-000000000002';
const lessonId = '79000000-0000-4000-8000-000000000003';
const tutorId = '79000000-0000-4000-8000-000000000004';
const url = 'https://example.test/lesson-room';
const list = data => ({ data, meta: { page: 1, limit: 50, hasMore: false } });

test('LES online room follows the server-provided lesson link on desktop', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'learner' });
    let meeting = url;
    const participants = { learner_id: learner, tutor_id: tutorId };
    const subject = { disciplines: { name: 'Đại số' } };
    const tutor = { tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: 'Gia sư' } } };
    const lesson = () => ({ id: lessonId, request_id: requestId, ...participants, ...subject, ...tutor,
      starts_at: '2026-12-09T03:00:00.000Z', ends_at: '2026-12-09T03:45:00.000Z',
      fee_per_session_minor: '180000', format: 'online', status: 'scheduled', meeting_url: meeting });
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') return route.fallback();
      const reply = json => route.fulfill({ json });
      if (path === `/api/classes/${classId}`) return reply({ id: classId, request_id: requestId,
        title: 'Lớp trực tuyến', ...participants, ...subject, status: 'matched', moderation_status: 'approved', format: 'online' });
      if (path === `/api/requests/${requestId}`) return reply({ id: requestId, ...participants, ...subject, ...tutor,
        status: 'accepted', source_type: 'class_application', fee_per_session_minor: '180000' });
      if (path === '/api/lessons') return reply(list([lesson()]));
      if (path === `/api/lessons/${lessonId}`) return reply(lesson());
      if (path === `/api/lessons/${lessonId}/completion`) return reply({ lessonId, status: 'scheduled',
        completionWindow: null, teachingOutcome: { outcome: null }, attendance: null });
      if (path === `/api/lessons/${lessonId}/no-show`) return reply({ lessonId, requestId, decisions: [], appeals: [] });
      if (path === '/api/appeals') return reply(list([]));
      return route.fallback();
    });
    const path = `/learner/classes/${classId}?lesson=${lessonId}`;
    await page.goto(path);
    const room = page.getByRole('link', { name: url, exact: true });
    await expect(room).toHaveAttribute('href', url);
    await expect(room).toHaveAttribute('rel', 'noopener noreferrer');
    meeting = null;
    await page.reload();
    await expect(room).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
});
