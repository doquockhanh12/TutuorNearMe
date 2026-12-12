import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = '10000000-0000-4000-8000-000000000010';
const activeId = 'c1200000-0000-4000-8000-000000000001';
const doneId = 'c1200000-0000-4000-8000-000000000002';
const pendingId = 'c1200000-0000-4000-8000-000000000003';
const meta = { page: 1, limit: 20, hasMore: false };
const lessons = [
  { id: activeId, request_id: 'c1200000-0000-4000-8000-000000000011', status: 'scheduled', learning_title_snapshot: 'Lớp đang dạy kiểm thử', starts_at: '2026-12-09T10:00:00Z', ends_at: '2026-12-09T10:45:00Z' },
  { id: doneId, request_id: 'c1200000-0000-4000-8000-000000000012', status: 'completed', learning_title_snapshot: 'Lớp hoàn tất kiểm thử', starts_at: '2026-12-08T10:00:00Z', ends_at: '2026-12-08T10:45:00Z' },
].map(row => ({ ...row, tutor_id: tutorId, learner_id: 'c1200000-0000-4000-8000-000000000021', format: 'online' }));
const pending = { id: pendingId, tutor_id: tutorId, status: 'pending', goal: 'Yêu cầu chờ kiểm thử', disciplines: { name: 'Yêu cầu chờ kiểm thử' } };

test('TUT-12 desktop class tab counts remain consistent across scoped views', { timeout: 60000 }, async () => {
  const browser = await browserFixture();
  const { context, page, pageErrors } = await scenario(browser, { role: 'tutor' });
  try {
    const lessonQueries = [];
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await context.route(url => url.pathname === '/api/requests', route => route.fulfill({ json: { data: [pending], meta } }));
    await context.route(url => url.pathname === '/api/lessons', route => {
      const params = new URL(route.request().url()).searchParams;
      lessonQueries.push(params.toString());
      let data = lessons;
      if (params.has('from')) data = data.filter(row => row.starts_at >= params.get('from'));
      if (params.has('status')) data = data.filter(row => row.status === params.get('status'));
      if (params.has('statuses')) data = data.filter(row => params.get('statuses').split(',').includes(row.status));
      return route.fulfill({ json: { data, meta, summary: { stats: { activeLessons: 1, completedLessons: 1, pendingCount: 1 } } } });
    });
    await page.goto('/tutor/classes');
    const tabs = page.getByRole('tablist', { name: 'Trạng thái lớp dạy' });
    const verifyCounts = async () => {
      await expect(tabs.getByRole('tab', { name: /Đang giảng dạy/ })).toContainText('1');
      await expect(tabs.getByRole('tab', { name: /Lịch sử lớp học/ })).toContainText('1');
      await expect(tabs.getByRole('tab', { name: /Yêu cầu chờ xác nhận/ })).toContainText('1');
    };
    await verifyCounts();
    const teaching = page.locator('[data-class-section="teaching"]');
    await expect(teaching).toContainText('Lớp đang dạy kiểm thử');
    await expect(teaching.getByRole('link', { name: 'Quản lý lớp & Nhật ký học tập' })).toHaveAttribute('href', `/tutor/classes/${activeId}`);
    await expect(page.locator('[data-class-section="history"]')).toContainText('Lớp hoàn tất kiểm thử');
    await tabs.getByRole('tab', { name: /Đang giảng dạy/ }).click();
    await expect(page).toHaveURL(/tab=teaching/);
    await expect(teaching).toContainText('Lớp đang dạy kiểm thử');
    await verifyCounts();
    await expect.poll(() => lessonQueries.some(query => new URLSearchParams(query).get('status') === 'scheduled')).toBe(true);
    await tabs.getByRole('tab', { name: /Lịch sử lớp học/ }).click();
    await expect(page.locator('[data-class-section="history"]')).toContainText('Lớp hoàn tất kiểm thử');
    await verifyCounts();
    await expect.poll(() => lessonQueries.some(query => new URLSearchParams(query).get('statuses') === 'completed,cancelled,no_show')).toBe(true);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});

test('TUT-12 desktop dashboard and timetable keep pending requests out of official lessons', { timeout: 60000 }, async () => {
  const browser = await browserFixture();
  const { context, page, pageErrors } = await scenario(browser, { role: 'tutor' });
  try {
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await context.route(url => url.pathname === '/api/requests', route => route.fulfill({ json: { data: [pending], meta } }));
    await context.route(url => url.pathname === '/api/lessons', route => {
      const params = new URL(route.request().url()).searchParams;
      const data = lessons.filter(row => (!params.has('from') || row.starts_at >= params.get('from')) && (!params.has('to') || row.starts_at <= params.get('to')));
      return route.fulfill({ json: { data, meta, summary: { stats: { activeLessons: 1, completedLessons: 1, pendingCount: 1 } } } });
    });
    await page.goto('/tutor/dashboard');
    const upcoming = page.getByRole('region', { name: 'Ca dạy sắp tới' });
    await expect(upcoming).toContainText('Lớp đang dạy kiểm thử');
    await expect(upcoming).not.toContainText('Yêu cầu chờ kiểm thử');
    const upcomingLink = upcoming.getByRole('link', { name: /Lớp đang dạy kiểm thử/ });
    await expect(upcomingLink).toHaveAttribute('href', `/tutor/classes/${lessons[0].request_id}`);
    await upcomingLink.click();
    await expect(page).toHaveURL(new RegExp(`/tutor/classes/${lessons[0].request_id}$`));
    await expect(page.getByRole('progressbar', { name: 'Tiến độ lớp học' })).toBeVisible();
    await page.goto('/tutor/timetable');
    const timeline = page.locator('.weekly-timeline');
    await expect(timeline.getByRole('button', { name: /Lớp đang dạy kiểm thử/ })).toHaveCount(1);
    await expect(timeline).not.toContainText('Yêu cầu chờ kiểm thử');
    await timeline.getByRole('button', { name: /Lớp đang dạy kiểm thử/ }).click();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Mở chi tiết lớp học' })).toHaveAttribute('href', `/tutor/classes/${activeId}`);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
  }
});

test('TUT-12 summary outage does not block the filtered teaching list', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  const { context, page } = await scenario(browser, { role: 'tutor' });
  let failSummary = false;
  try {
    await context.route(url => url.pathname === '/api/lessons', route => {
      const params = new URL(route.request().url()).searchParams;
      if (failSummary && params.get('page') === '1' && !params.has('status') && !params.has('statuses')) {
        return route.fulfill({ status: 503, json: { message: 'Tổng hợp tạm thời không khả dụng' } });
      }
      return route.fulfill({ json: { data: params.get('status') === 'scheduled' ? [lessons[0]] : lessons, meta } });
    });
    await page.goto('/tutor/classes');
    await expect(page.locator('[data-class-section="teaching"]')).toContainText('Lớp đang dạy kiểm thử');
    failSummary = true;
    await page.getByRole('tab', { name: /Đang giảng dạy/ }).click();
    await expect(page.locator('[data-class-section="teaching"]')).toContainText('Lớp đang dạy kiểm thử');
    await expect(page.getByRole('tab', { name: /Lịch sử lớp học/ }).locator('span')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  } finally {
    await context.close();
    await browser.close();
  }
});
