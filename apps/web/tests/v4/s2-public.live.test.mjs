import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const prefix = 'Fixture V43-S2';
const discipline = `${prefix} môn hoạt động`;
const archivedDiscipline = `${prefix} môn lưu trữ`;
const level = `${prefix} cấp học`;
const skill = `${prefix} cấp kỹ năng`;
const school = `${prefix} trường hoạt động`;
const archivedSchool = `${prefix} trường lưu trữ`;
const schoolAlias = 'S2-school-lookup';

test('TF-PUBLIC-01 TF-PUBLIC-04 T-API-071-WEB-LIVE T-API-072-WEB-LIVE T-API-073-WEB-LIVE T-API-074-WEB-LIVE queries the real API and isolated PostgreSQL from both desktop landings', { timeout: 180_000 }, async () => {
  const backend = await startLiveBackend(startPortableAuthProfile);
  let browser;
  try {
    const db = backend.profile.operator;
    await seedPolicies(db);
    const learner = await seedAccount(db, 'learner', 'Học viên kiểm danh mục', 445);
    await db.query(`INSERT INTO public.disciplines (name, slug, level_scheme, is_active)
      VALUES ($1, 's2-live-active', 'academic', true), ($2, 's2-live-archive', 'academic', false)`, [discipline, archivedDiscipline]);
    await db.query(`INSERT INTO public.education_levels (name, code, is_selectable) VALUES ($1, 'S2_LIVE_EDU', true)`, [level]);
    await db.query(`INSERT INTO public.skill_levels (name, code) VALUES ($1, 'S2_LIVE_SKILL')`, [skill]);
    await db.query(`INSERT INTO tnm_private.school_catalog (school_name, school_levels, school_type, administrative_area, source_ref, status, aliases)
      VALUES ($1, ARRAY['UNIVERSITY'], 'PUBLIC', 'Vùng fixture', 'https://school.example.test/fixture', 'active', ARRAY[$3]),
             ($2, ARRAY['UNIVERSITY'], 'PUBLIC', 'Vùng fixture', 'https://school.example.test/fixture', 'archived', ARRAY[$3])`, [school, archivedSchool, schoolAlias]);

    const protectedResponse = await fetch(`${backend.origin}/api/admin/catalog/schools`);
    assert.equal(protectedResponse.status, 401);
    const sample = await fetch(`${backend.origin}/api/catalog/schools?q=${schoolAlias}`);
    assert.equal(sample.status, 200, 'Guest can filter the actual school catalog');
    const { data } = await sample.json();
    assert.deepEqual(data.map(row => row.schoolName), [school]);
    assert.deepEqual(Object.keys(data[0]).sort(), ['administrativeArea', 'isSelectable', 'revision', 'schoolCode', 'schoolId', 'schoolLevels', 'schoolName', 'schoolType']);

    browser = await browserFixture();
    const context = await browser.newContext({ baseURL: backend.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === backend.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      for (const path of ['/learner', '/tutor']) {
        await page.goto(path);
        const filters = page.getByRole('region', { name: 'Danh mục học tập' });
        await expect(filters.getByRole('option', { name: discipline })).toHaveCount(1);
        await expect(filters.getByRole('option', { name: archivedDiscipline })).toHaveCount(0);
        await expect(filters.getByRole('option', { name: level })).toHaveCount(1);
        await expect(filters.getByRole('list', { name: 'Trình độ kỹ năng' })).toContainText(skill);
        await filters.getByRole('searchbox', { name: 'Tên trường' }).fill(schoolAlias);
        await filters.getByRole('button', { name: 'Tìm trường' }).click();
        await expect(filters.getByRole('list', { name: 'Trường học' })).toContainText(school);
        await expect(filters.getByRole('list', { name: 'Trường học' })).not.toContainText(archivedSchool);
      }
      await signIn(page, learner, 'learner');
      await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
      const searchFilters = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
      await expect(searchFilters.getByRole('checkbox', { name: discipline, exact: true })).toBeVisible();
      await expect(searchFilters.getByRole('checkbox', { name: archivedDiscipline, exact: true })).toHaveCount(0);

      await db.query("UPDATE public.disciplines SET is_active=false WHERE slug='s2-live-active'");
      await db.query("UPDATE tnm_private.school_catalog SET status='archived' WHERE school_name=$1", [school]);
      await page.reload();
      await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
      await expect(searchFilters.getByRole('checkbox', { name: level, exact: true })).toBeVisible();
      await expect(searchFilters.getByRole('checkbox', { name: discipline, exact: true })).toHaveCount(0);

      for (const path of ['/learner', '/tutor']) {
        await page.goto(path);
        const filters = page.getByRole('region', { name: 'Danh mục học tập' });
        await expect(filters.getByLabel('Môn học', { exact: true })).toBeEnabled();
        await expect(filters.getByRole('option', { name: discipline, exact: true })).toHaveCount(0);
        await filters.getByRole('searchbox', { name: 'Tên trường' }).fill(schoolAlias);
        const reply = page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.pathname === '/api/catalog/schools' && url.searchParams.get('q') === schoolAlias;
        });
        await filters.getByRole('button', { name: 'Tìm trường' }).click();
        const archived = await reply;
        assert.equal(archived.status(), 200);
        assert.deepEqual((await archived.json()).data, []);
        await expect(filters).toContainText('Không tìm thấy trường');
      }
      assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
  } finally {
    try { await browser?.close(); } finally { await backend.stop(); }
  }
});
