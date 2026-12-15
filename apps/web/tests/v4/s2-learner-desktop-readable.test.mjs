import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const uid = suffix => `4a390000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const classId = uid(1), requestId = uid(2), lessonId = uid(3), tutorId = uid(4), offeringId = uid(5), subjectId = uid(6), levelId = uid(7);
const learnerId = '10000000-0000-4000-8000-000000000001';
const name = 'Nguyễn Đặng Trần Phạm Thảo Vy Thanh Hương Hoàng Minh Anh';
const classTitle = 'Ôn tập hình học, đại số và giải bài tập theo chương trình nâng cao';
const lessonTitle = 'Chứng minh các tính chất đối xứng và phương trình đường tròn';
const subject = { id: subjectId, name: 'Hình học và đại số nâng cao', slug: 'hinh-hoc', level_scheme: 'academic' };
const level = { id: levelId, name: 'Trung học phổ thông', code: 'DISPLAY_FIXTURE_ONLY', is_selectable: true };
const offeringPath = `/api/tutors/${tutorId}/offerings/${offeringId}`;
const tutor = { id: tutorId, displayName: name, rating: { average: null, count: 0 } };
const offering = { id: offeringId, title: classTitle, description: lessonTitle, tutor, discipline: subject, educationLevels: [level], formats: ['online'],
  feePerSessionMinor: '180000', currency: 'VND', sessionMinutes: 45, schedule: null };
const classRow = { id: classId, request_id: requestId, title: classTitle, status: 'matched', moderation_status: 'approved', format: 'online',
  disciplines: subject, feePerSessionMinor: '180000' };
const request = { id: requestId, learner_id: learnerId, tutor_id: tutorId, status: 'accepted', disciplines: subject, fee_per_session_minor: '180000' };
const lesson = { id: lessonId, request_id: requestId, learner_id: learnerId, tutor_id: tutorId, status: 'scheduled', learning_title_snapshot: lessonTitle,
  starts_at: '2026-12-09T17:00:00+07:00', ends_at: '2026-12-09T17:45:00+07:00', fee_per_session_minor: '180000', format: 'online' };
const directory = resolve(process.env.S2_LRN39_ARTIFACT_DIR || 'tmp/s2-lrn39-desktop');
const envelope = data => ({ data, meta: { page: 1, limit: 20, hasMore: false } });
const secondOffering = 'Luyện đọc hiểu văn bản tiếng Việt và lập dàn ý nghị luận';
const tutorRows = [classTitle, secondOffering].map((title, index) => ({ id: tutorId, offeringId: uid(12 + index),
  users_tutor_profiles_user_idTousers: { display_name: name }, tutor_offerings: [{ id: uid(12 + index), title,
    discipline_id: subjectId, session_minutes: 45, disciplines: subject, tutor_offering_formats: [{ format: 'online' }],
    class_listing_prices: { fee_per_session_minor: '180000', currency: 'VND' } }] }));

async function measure(locator) {
  return locator.evaluate(element => {
    const view = document.documentElement;
    const rect = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = [...range.getClientRects()].filter(item => item.width && item.height);
    const visual = el => getComputedStyle(el);
    const colors = [visual(element).color];
    for (let parent = element; parent; parent = parent.parentElement) {
      const background = visual(parent).backgroundColor;
      if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') { colors.push(background); break; }
    }
    const parse = value => value?.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1).map(Number);
    const luminance = rgb => rgb.map((part, index) => {
      const value = part / 255;
      const linear = value < 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return linear * [0.2126, 0.7152, 0.0722][index];
    }).reduce((a, b) => a + b, 0);
    const [fg, bg] = colors.map(parse);
    let contrast = null;
    if (fg && bg) { const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a); contrast = (light + 0.05) / (dark + 0.05); }
    return { width: view.clientWidth, overflow: view.scrollWidth - view.clientWidth,
      textClipped: lines.some(line => line.left < Math.max(0, rect.left) - 2 || line.right > Math.min(view.clientWidth, rect.right) + 2),
      font: Number.parseFloat(visual(element).fontSize), contrast: contrast === null ? null : Number(contrast.toFixed(2)) };
  });
}

test('LRN-39 protected desktop pages preserve Vietnamese text, focus, and distinct feedback in both themes and at 200% reflow', { timeout: 115_000 }, async () => {
  await mkdir(directory, { recursive: true });
  const browser = await browserFixture();
  const failures = [];
  try {
    for (const settings of [{ width: 1440, height: 900, theme: 'light', zoom: 100 }, { width: 1440, height: 900, theme: 'dark', zoom: 100 },
      { width: 720, height: 450, theme: 'light', zoom: 200 }, { width: 720, height: 450, theme: 'dark', zoom: 200 }]) {
      const { width, height, theme, zoom } = settings;
      const { context, page, pageErrors } = await scenario(browser, { role: 'learner' }, settings);
      page.setDefaultTimeout(4000);
      const work = [];
      let release;
      try {
        await page.setViewportSize({ width, height });
        await page.clock.setFixedTime(new Date('2026-12-09T12:00:00+07:00'));
        const sources = {
          '/api/catalog/disciplines': [subject], '/api/catalog/education-levels': [level], '/api/catalog/skill-levels': [],
          '/api/renewal-proposals': [],
          '/api/learners/me/profile': { id: learnerId, account_type: 'learner', studentProfile: { fullName: name, ageCategory: 'adult',
            schoolAttendance: 'not_enrolled', educationLevelId: levelId, authorizedToEnroll: true, voluntaryParticipation: true } },
          [offeringPath]: offering, [`/api/classes/${classId}`]: classRow, [`/api/requests/${requestId}`]: request,
          [`/api/lessons/${lessonId}/completion`]: { status: 'scheduled', evidence: [] },
          [`/api/lessons/${lessonId}/absence-notices`]: { lessonId, lessonStatus: 'scheduled', cancellationStatus: 'none', notices: [] },
          [`/api/lessons/${lessonId}/materials`]: { items: [] },
        };
        await context.route(url => Object.hasOwn(sources, url.pathname), route => route.fulfill({ json: sources[new URL(route.request().url()).pathname] }));
        await context.route(url => url.pathname === '/api/classes', route => route.fulfill({ json: envelope([classRow,
          { ...classRow, id: uid(10), status: 'open', request_id: null, title: 'Củng cố hình học phẳng và số học học kỳ hai' }]) }));
        await context.route(url => url.pathname === '/api/lessons', route => route.fulfill({ json: envelope([lesson]) }));
        const requested = Promise.withResolvers();
        const hold = Promise.withResolvers();
        release = hold.resolve;
        let searching = 0;
        await context.route(url => url.pathname === '/api/tutors' && url.searchParams.has('q'), async route => {
          searching += 1;
          if (searching === 1) return route.fulfill({ json: envelope(tutorRows) });
          if (searching === 2) {
            requested.resolve();
            await hold.promise;
            return route.fulfill({ status: 503, json: { requestId: 'lrn39-safe-source-reference' } });
          }
          return route.fulfill({ json: envelope([]) });
        });

        async function inspect(label, component) {
          await expect(component).toBeVisible();
          const metrics = await measure(component);
          work.push({ label, ...metrics });
          if (metrics.overflow > 1 || metrics.textClipped || metrics.font < 12) failures.push(`${theme} ${zoom}% ${label}: ${JSON.stringify(metrics)}`);
          if (metrics.contrast !== null && metrics.contrast < 3) failures.push(`${theme} ${zoom}% ${label} contrast ${metrics.contrast}`);
        }
        async function inspectPage(label, heading) {
          await inspect(label, heading);
          const main = page.getByRole('main');
          const alerts = await main.getByRole('alert').allTextContents();
          if (alerts.length) failures.push(`${theme} ${zoom}% ${label} initial alerts: ${JSON.stringify(alerts)}`);
          await expect(main).not.toContainText(/DISPLAY_FIXTURE_ONLY|schoolId|LC-AUD|INTERNAL_DRAFT_NOTICE|Sandbox|TEST MONEY/);
        }
        await page.goto('/learner/search');
        await inspectPage('search', page.getByRole('heading', { name: /Khám phá gia sư giỏi/ }));
        const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
        const field = search.locator('#tutor-search');
        await field.fill('Đại số tổng hợp');
        await search.getByRole('button', { name: 'Tìm gia sư' }).click();
        await inspect('search result 1', page.getByRole('heading', { name: classTitle, exact: true }));
        await inspect('search result 2', page.getByRole('heading', { name: secondOffering, exact: true }));
        await field.fill('Hình học tiếng Việt tổng hợp');
        await search.getByRole('button', { name: 'Tìm gia sư' }).click();
        await requested.promise;
        await expect(page.getByRole('status').filter({ hasText: 'Đang tìm gia sư' })).toBeVisible();
        await expect(page.getByText('lrn39-safe-source-reference')).toHaveCount(0);
        release();
        await expect(page.getByText('lrn39-safe-source-reference')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toHaveCount(0);
        await page.getByRole('button', { name: 'Thử lại' }).click();
        await expect(page.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toBeVisible();
        await expect(page.getByText('lrn39-safe-source-reference')).toHaveCount(0);

        await page.goto(`/tutors/${tutorId}?offering=${offeringId}`);
        await inspectPage('tutor profile long name', page.getByRole('heading', { name, exact: true }));
        await page.goto('/learner/my-classes');
        await inspectPage('class list long title', page.getByRole('link', { name: classTitle, exact: true }));
        await page.goto(`/learner/classes/${classId}?lesson=${lessonId}`);
        await inspectPage('class detail long title', page.getByRole('heading', { name: classTitle, exact: true }));
        await page.goto('/learner/schedule');
        await inspectPage('schedule heading', page.getByRole('heading', { name: 'Thời khóa biểu tuần này' }));
        const event = page.getByRole('button', { name: new RegExp(lessonTitle) }).first();
        await expect(event).toBeVisible();
        await event.press('Enter');
        const lessonDialog = page.getByRole('dialog', { name: lessonTitle });
        await inspect('schedule dialog long title', lessonDialog.getByRole('heading', { name: lessonTitle }));
        await expect(lessonDialog.getByText('Đã xác nhận', { exact: true }).first()).toBeVisible();
        await expect(lessonDialog.getByRole('button', { name: /Vào phòng học trực tuyến/ })).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(event).toBeFocused();

        await page.goto('/learner/post-class');
        await inspectPage('post form', page.getByRole('heading', { name: 'Đăng tin tìm gia sư & Tạo lớp học mới' }));
        await page.getByLabel('Tên lớp học').fill(classTitle);
        const edit = page.getByRole('button', { name: 'Chỉnh sửa buổi học' });
        await edit.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Thời khóa biểu học tập' });
        const close = dialog.getByRole('button', { name: 'Đóng popup thời khóa biểu' });
        await expect(close).toBeFocused();
        assert.equal(await close.evaluate(button => button.matches(':focus-visible')), true);
        await inspect('post schedule dialog', dialog.getByRole('heading', { name: 'Thời khóa biểu học tập' }));
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        const second = await context.newPage();
        try {
          await second.goto('/learner/schedule');
          const other = theme === 'light' ? 'dark' : 'light';
          await second.evaluate(value => localStorage.setItem('tnm.theme', value), other);
          await expect(page.locator('html')).toHaveAttribute('data-theme', other);
          await expect(close).toBeFocused();
          await expect(dialog).toBeVisible();
          await page.bringToFront();
          await page.screenshot({ path: resolve(directory, `${theme}-${zoom}-modal.png`) });
        } finally {
          await second.close();
        }
        await page.keyboard.press('Tab');
        await expect(dialog.locator(':focus-visible')).toBeVisible();
        const removeSlot = dialog.getByRole('button', { name: /^Xóa buổi / });
        await expect(removeSlot).toHaveCount(2);
        await removeSlot.first().press('Enter');
        await expect(removeSlot).toHaveCount(1);
        await removeSlot.first().press('Enter');
        await expect(removeSlot).toHaveCount(0);
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Xác nhận lịch học' }).click();
        const missingSchedule = dialog.getByRole('alert');
        await expect(missingSchedule).toHaveText('Chọn ít nhất một buổi học mỗi tuần.');
        await inspect('post schedule form error', missingSchedule);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(edit).toBeFocused();
        await expect(page.getByLabel('Tên lớp học')).toHaveValue(classTitle);
        assert.deepEqual(pageErrors, []);
        console.log(`LRN-39 ${theme} ${zoom}% ${width}×${height} ${JSON.stringify(work)}`);
      } catch (error) {
        failures.push(`${theme} ${zoom}% ${new URL(page.url()).pathname}: ${error.message.split('\n').slice(0, 8).join(' ')}`);
        console.log(`LRN-39 observed ${theme} ${zoom}% ${JSON.stringify({ work, problem: failures.at(-1) })}`);
        await page.screenshot({ path: resolve(directory, `${theme}-${zoom}-failure.png`) });
      } finally {
        release?.();
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, [], 'Desktop Learner text and controls stay readable and feedback appears only after a relevant operation');
});
