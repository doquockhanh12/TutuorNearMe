import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('LES-22 Tutor desktop API and DEMO lesson navigation and supported boundaries', { timeout: 150_000 }, async () => {
  const { approve, booking, create, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Đối chiếu các thao tác buổi học.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const api = tutor.page;
  await api.goto(`/tutor/classes/${lessons[0].id}`);
  const apiTabs = api.locator('.tutor-lesson-milestones').getByRole('tab');
  await expect(apiTabs).toHaveCount(4);
  for (const tab of await apiTabs.all()) { await tab.click(); await expect(tab).toHaveAttribute('aria-selected', 'true'); await expect(tab.locator('.tutor-lesson-milestone-status')).toHaveText('Đã xác nhận'); }
  await apiTabs.nth(0).click();
  const note = 'Củng cố bài tập tổng hợp ở buổi tiếp theo.';
  await api.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...').fill(note);
  await api.getByRole('button', { name: 'Lưu ghi chú riêng' }).click();
  await expect(api.getByText('Đã lưu ghi chú riêng lên máy chủ.')).toBeVisible();
  await api.reload();
  await expect(api.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...')).toHaveValue(note);
  const apiRegion = api.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
  await expect(apiRegion.getByRole('form', { name: 'Điểm danh buổi học' })).toBeVisible();
  await expect(apiRegion).toContainText('Học phí chỉ được đối soát');
  expect((await booking(request)).ledger).toEqual([hold]);

  const artifact = resolve(process.env.S3_TUTOR_DEMO_DIST || 'tmp/s3-integrated/v13-demo-dist');
  const origin = 'http://127.0.0.1:47550', browser = tutor.context.browser();
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage(), calls = [], errors = [];
  try {
    const now = new Date('2026-12-11T12:00:00+07:00'), state = createDemoState(now);
    const user = state.users.find(u => u.id === 'demo-tutor');
    const demoLessons = state.lessons.filter(l => l.courseId === 'course-toan-luyende').slice(0, 4);
    expect(demoLessons).toHaveLength(4);
    state.lessons = demoLessons; state.classPosts = state.classPosts.filter(p => p.id === demoLessons[0].classPostId);
    await page.clock.setFixedTime(now);
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.fulfill({ status: 204 });
      if (url.pathname.startsWith('/api/')) { calls.push(url.pathname); return route.fulfill({ status: 500 }); }
      const path = request.isNavigationRequest() ? resolve(artifact, 'index.html') : resolve(artifact, '.' + url.pathname);
      if (!path.startsWith(artifact + sep)) return route.fulfill({ status: 404 });
      try { const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }; return route.fulfill({ body: await readFile(path), contentType: types[extname(path)] }); }
      catch (error) { if (error.code !== 'ENOENT') throw error; return route.fulfill({ status: 204 }); }
    });
    await page.addInitScript(({ state, user, key }) => {
      if (sessionStorage.getItem('tnm.tutor-parity.ready')) return;
      localStorage.setItem(key, JSON.stringify(state)); localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user, accounts: [user] }));
      sessionStorage.setItem('tnm.tutor-parity.ready', '1');
    }, { state, user, key: DOMAIN_STORAGE_KEY });
    await page.goto(`/tutor/classes/${demoLessons[0].id}`);
    const tabs = page.locator('.tutor-lesson-milestones').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const tab of await tabs.all()) { await tab.click(); await expect(tab).toHaveAttribute('aria-selected', 'true'); await expect(tab.locator('.tutor-lesson-milestone-status')).toHaveText(/^(Đã xác nhận|Sắp diễn ra)$/); }
    await tabs.nth(0).click();
    await page.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...').fill(note);
    await page.getByRole('button', { name: 'Lưu ghi chú riêng' }).click();
    await expect(page.getByText('Đã lưu ghi chú buổi học thành công.')).toBeVisible();
    await page.reload();
    await expect(page.getByPlaceholder('Ghi chú kế hoạch bài dạy, nội dung cần củng cố buổi sau...')).toHaveValue(note);
    const absence = page.getByRole('region', { name: 'Báo vắng buổi học' });
    await absence.getByRole('button', { name: 'Báo vắng', exact: true }).click();
    await absence.getByLabel('Lý do báo vắng').fill('Có việc cá nhân cần điều chỉnh lịch học.');
    await absence.getByRole('button', { name: 'Gửi báo vắng', exact: true }).click();
    await expect(absence).toContainText('Có việc cá nhân cần điều chỉnh lịch học.');
    await page.reload(); await expect(page.getByRole('region', { name: 'Báo vắng buổi học' })).toContainText('Có việc cá nhân cần điều chỉnh lịch học.');
    expect(calls).toEqual([]); expect(errors).toEqual([]);
    await expect(page.getByText(/không hỗ trợ.*(minh chứng|điểm danh|học phí)|(minh chứng|điểm danh|học phí).*không hỗ trợ/i).first()).toBeVisible();
  } finally { await context.close(); }
});
