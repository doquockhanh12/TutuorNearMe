import { test } from 'node:test';
import { expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learner = '10000000-0000-4000-8000-000000000001';
const tutor = '10000000-0000-4000-8000-000000000010';
const requestId = '79000000-0000-4000-8000-000000000012';
const lessonId = '79000000-0000-4000-8000-000000000013';
const marker = 'C14 DEMO SHOULD NEVER APPEAR';
const lesson = { id: lessonId, request_id: requestId, tutor_id: tutor, learner_id: learner,
  learning_title_snapshot: 'Lớp nguồn API riêng', starts_at: '2026-12-09T10:00:00.000Z', ends_at: '2026-12-09T10:45:00.000Z',
  fee_per_session_minor: '180000', format: 'in_person', status: 'scheduled' };
const list = data => ({ data, meta: { page: 1, limit: 50, hasMore: false } });

for (const [flow, role, pagePath, broken, expectedMessage] of [
  ['CAL', 'tutor', '/tutor/timetable', '/api/lessons', 'Không tải được thời khóa biểu.'],
  ['CAL', 'learner', '/learner/schedule', '/api/lessons', 'Không tải được thời khóa biểu.'],
  ['MATCH', 'learner', '/requests', '/api/requests', 'Không tải được yêu cầu học.'],
  ['ATT', 'admin', '/admin/finance', '/api/admin/lessons/attendance/review-queue', 'Chưa xác nhận được kết quả.'],
  ['HOME', 'tutor', `/tutor/classes/${lessonId}`, `/api/lessons/${lessonId}/materials`, 'Nguồn HOME tạm thời không phản hồi.'],
  ['DONE', 'tutor', `/tutor/classes/${lessonId}`, `/api/lessons/${lessonId}/completion`, 'Chưa xác nhận được kết quả.'],
]) {
  test(`C-14 ${flow} ${role} API outage does not render DEMO data`, { timeout: 45000 }, async () => {
    const browser = await browserFixture();
    const { page, context, pageErrors } = await scenario(browser, { role });
    const state = structuredClone(createDemoState(new Date('2026-12-09T12:00:00+07:00')));
    for (const item of state.lessons) { item.subject = marker; item.learner = marker; item.date = '2026-12-09'; }
    for (const item of state.requests) { item.subject = marker; item.goal = marker; }
    for (const item of state.classPosts) { item.title = marker; item.subject = marker; }
    await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key: DOMAIN_STORAGE_KEY, state });
    const requestIdHeader = `C14-${flow}-OUTAGE`;
    let failures = 0;
    try {
      await page.clock.setFixedTime(new Date('2026-12-09T12:00:00+07:00'));
      await context.route('**/api/**', async route => {
        const request = route.request(), path = new URL(request.url()).pathname;
        if (request.method() === 'GET' && path === broken) {
          failures++;
          return route.fulfill({ status: flow === 'CAL' || flow === 'HOME' ? 503 : 500,
            headers: { 'X-Request-Id': requestIdHeader }, json: { code: 'SERVICE_UNAVAILABLE', message: `Nguồn ${flow} tạm thời không phản hồi.`, requestId: requestIdHeader } });
        }
        if (request.method() !== 'GET') return route.fallback();
        if (path === '/api/admin/finance') return route.fulfill({ json: {
          platformFeeBps: 1250, balances: [], months: [], reconciliation: { unbalanced_posted: 0, empty_posted: 0 }
        } });
        if (path === '/api/lessons') return route.fulfill({ json: list([lesson]) });
        if (path === `/api/lessons/${lessonId}`) return route.fulfill({ json: lesson });
        if (path === `/api/requests/${requestId}`) return route.fulfill({ json: { id: requestId, tutor_id: tutor, learner_id: learner, status: 'accepted', fee_per_session_minor: '180000' } });
        if (path === `/api/lessons/${lessonId}/completion`) return route.fulfill({ json: { lessonId, status: 'scheduled', completionWindow: null, teachingOutcome: { outcome: null }, attendance: null } });
        if (path === `/api/lessons/${lessonId}/materials`) return route.fulfill({ json: { items: [], page: 1, limit: 20, hasMore: false } });
        if (path === `/api/lessons/${lessonId}/attendance`) return route.fulfill({ json: { lessonId, format: 'in_person', events: [] } });
        if (path === `/api/lessons/${lessonId}/no-show`) return route.fulfill({ json: { lessonId, decisions: [], appeals: [] } });
        return route.fallback();
      });
      await page.goto(pagePath);
      if (flow === 'ATT') await page.getByRole('tab', { name: 'Điểm danh chờ xem xét', exact: true }).click();
      await expect.poll(() => failures).toBeGreaterThan(0);
      const main = page.getByRole('main');
      await expect(main).toContainText(expectedMessage);
      await expect(main).toContainText(requestIdHeader);
      await expect(main).not.toContainText(marker);
      if (flow === 'CAL') {
        await expect(main.getByText(/Tuần này không có buổi/)).toHaveCount(0);
        const before = failures;
        await main.getByRole('button', { name: 'Thử lại' }).click();
        await expect.poll(() => failures).toBeGreaterThan(before);
      }
      if (flow === 'ATT') await expect(main.getByRole('button', { name: 'Mở hồ sơ' })).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } finally { await context.close(); await browser.close(); }
  });
}
