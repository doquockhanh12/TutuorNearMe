import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { browserFixture } from './s0-browser-fixture.js';

test('LES-22 Tutor DEMO timetable opens each booked lesson and excludes pending', { timeout: 80_000 }, async () => {
  const now = new Date('2026-12-14T09:00:00+07:00'), state = createDemoState(now);
  const user = state.users.find(item => item.id === 'demo-tutor');
  const lessons = state.lessons.filter(item => item.courseId === 'course-toan-luyende').slice(0, 4).map((item, index) => {
    const date = `2026-12-${14 + index}`;
    return { ...item, date, startsAt: `${date}T15:00:00+07:00`, endsAt: `${date}T15:45:00+07:00`, start: 900, end: 945, status: 'confirmed', sessionIndex: index + 1, totalSessions: 4 };
  });
  expect(lessons).toHaveLength(4);
  state.lessons = lessons;
  state.requests = [{ ...state.requests[0], id: 'pending-timetable-fixture', tutorId: user.tutorProfileId, subject: 'Lớp chưa ghép kiểm thử', status: 'pending', classPostId: null }];
  state.classPosts = state.classPosts.filter(post => post.id === lessons[0].classPostId);
  const artifact = resolve(process.env.S3_TUTOR_DEMO_DIST || 'tmp/s3-integrated/v14-demo-dist');
  const origin = 'http://127.0.0.1:47550', browser = await browserFixture();
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage(), apiCalls = [], errors = [];
  try {
    await page.clock.setFixedTime(now);
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.fulfill({ status: 204 });
      if (url.pathname.startsWith('/api/')) { apiCalls.push(url.pathname); return route.fulfill({ status: 500 }); }
      const path = request.isNavigationRequest() ? resolve(artifact, 'index.html') : resolve(artifact, '.' + url.pathname);
      if (!path.startsWith(artifact + sep)) return route.fulfill({ status: 404 });
      try { const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.woff2':'font/woff2' }; return route.fulfill({ body: await readFile(path), contentType: types[extname(path)] }); }
      catch (error) { if (error.code !== 'ENOENT') throw error; return route.fulfill({ status: 204 }); }
    });
    await page.addInitScript(({ state, user, key }) => {
      if (sessionStorage.getItem('tnm.tutor-timetable.ready')) return;
      localStorage.setItem(key, JSON.stringify(state)); localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user, accounts: [user] }));
      sessionStorage.setItem('tnm.tutor-timetable.ready', '1');
    }, { state, user, key: DOMAIN_STORAGE_KEY });
    await page.goto('/tutor/timetable');
    const timeline = page.locator('.weekly-timeline');
    const verify = async () => {
      await expect(timeline.locator('.weekly-timeline-block.lesson').first()).toBeVisible();
      await expect(timeline.locator('.weekly-timeline-block.lesson')).toHaveCount(4);
      await expect(timeline.getByRole('button', { name: /Lớp chưa ghép kiểm thử/ })).toHaveCount(0);
      for (const lesson of lessons) {
        const block = timeline.getByRole('button', { name: new RegExp(`${lesson.subject}.*${lesson.learner}.*${lesson.date}.*15:00`) });
        await expect(block).toHaveCount(1); await block.click();
        const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
        await expect(dialog).toContainText(lesson.subject); await expect(dialog).toContainText(lesson.learner);
        await expect(dialog).toContainText(`${lesson.date.slice(8,10)}/${lesson.date.slice(5,7)}/${lesson.date.slice(0,4)}`);
        await expect(dialog).toContainText('15:00–15:45');
        await dialog.getByRole('button', { name: 'Đóng chi tiết lớp học' }).click();
      }
    };
    await verify(); await page.reload(); await verify();
    for (const [index, lesson] of lessons.entries()) {
      await page.goto(`/tutor/classes/${lesson.id}`);
      await expect(page.locator('.tutor-lesson-milestones').getByRole('tab').nth(index)).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(new RegExp(`/tutor/classes/${lesson.id}$`));
    }
    expect(apiCalls).toEqual([]); expect(errors).toEqual([]);
  } finally { await context.close(); await browser.close(); }
});
