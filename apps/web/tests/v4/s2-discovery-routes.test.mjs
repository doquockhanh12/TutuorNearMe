import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f4100000-0000-4000-8000-000000000001';
const offeringId = 'f4100000-0000-4000-8000-000000000002';
const disciplineId = 'f4100000-0000-4000-8000-000000000004';
const offeringPath = `/api/tutors/${tutorId}/offerings/${offeringId}`;
const cases = [
  ['WEB-030', '/learner/map', 'Bản đồ gia sư gần bạn'],
  ['WEB-035', '/learner/search', 'Khám phá gia sư giỏi, nâng tầm kết quả học tập'],
  ['WEB-068', `/tutors/${tutorId}?offering=${offeringId}`, 'Gia sư kiểm thử route desktop'],
];

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

for (const role of ['learner', 'guest', 'tutor']) {
  test(`WEB-030 WEB-035 WEB-068 desktop route access and reload for ${role}`, { timeout: 30000 }, async () => {
    const { context, page, pageErrors, consoleErrors } = await scenario(browser, { role }, { width: 1440 });
    try {
      for (const path of ['/api/catalog/disciplines', '/api/catalog/education-levels']) {
        await context.route(`**${path}`, route => route.fulfill({ json: [] }));
      }
      await context.route(`**${offeringPath}`, route => route.fulfill({ json: {
        id: offeringId, title: 'Đại số kiểm thử route desktop', description: 'Mô tả tổng hợp',
        tutor: { id: tutorId, displayName: 'Gia sư kiểm thử route desktop', rating: { average: null, count: 0 } },
        discipline: { id: disciplineId, name: 'Đại số' }, educationLevels: [], formats: ['online'],
        feePerSessionMinor: '180000', currency: 'VND', sessionMinutes: 45, schedule: null,
      } }));
      for (const [id, path, title] of cases) {
        await page.goto(path);
        if (role === 'learner') {
          const ready = page.getByRole('main').getByRole('heading', { name: title, exact: true });
          await ready.waitFor({ timeout: 8000 });
          await page.reload();
          await ready.waitFor({ timeout: 8000 });
          const viewport = await page.evaluate(() => ({
            width: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth,
          }));
          assert.deepEqual(viewport, { width: 1440, overflow: false });
        } else if (role === 'guest') {
          await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === path, { timeout: 8000 });
        } else {
          await page.waitForURL(url => url.pathname === '/tutor/dashboard', { timeout: 8000 });
        }
        console.log(`${id} ${role} desktop PASS`);
      }
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
    } finally { await context.close(); }
  });
}
