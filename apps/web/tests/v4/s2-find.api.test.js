import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f2100000-0000-4000-8000-000000000001';
const offeringId = 'f2100000-0000-4000-8000-000000000002';
const disciplineId = 'f2100000-0000-4000-8000-000000000003';
const levelId = 'f2100000-0000-4000-8000-000000000004';
const learnerId = '10000000-0000-4000-8000-000000000001';
const route = '/api/users/me/saved-offerings';
const meta = { page: 1, limit: 20, hasMore: false };
const title = 'Đại số ưu tiên từ máy chủ';
const earlier = 'Kết quả tìm kiếm cũ';
const profile = {
  id: tutorId, offeringId, experience_months: 24,
  users_tutor_profiles_user_idTousers: { display_name: 'Gia sư S2 kiểm thử' },
  tutor_offerings: [{
    id: offeringId, title, discipline_id: disciplineId, session_minutes: 45,
    disciplines: { name: 'Toán kiểm thử' }, tutor_offering_formats: [{ format: 'in_person' }],
    tutor_offering_education_levels: [], class_listing_prices: { fee_per_session_minor: '180000', currency: 'VND' },
  }],
  distanceKm: 3.5, travelMinutes: 12, distanceStatus: 'available',
};

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('FIND desktop combines real API filters, ignores a slow earlier response and persists an Offering bookmark', async () => {
  const { context, page } = await scenario(browser, { role: 'learner' }, { width: 1440 });
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  const requests = [];
  const saved = new Set();
  try {
    await context.route('**/api/catalog/disciplines', r =>
      r.fulfill({ json: [{ id: disciplineId, name: 'Toán kiểm thử', is_active: true }] }));
    await context.route('**/api/catalog/education-levels', r =>
      r.fulfill({ json: [{ id: levelId, name: 'Cấp học tìm gia sư', is_selectable: true }] }));
    await context.route(/\/api\/tutors(?:\?|$)/, async r => {
      const params = new URL(r.request().url()).searchParams;
      requests.push({ type: 'search', query: Object.fromEntries(params) });
      if (params.get('q') === 'lượt cũ') {
        waiting.resolve();
        await release.promise;
        const old = { ...profile, tutor_offerings: [{ ...profile.tutor_offerings[0], title: earlier }] };
        try { await r.fulfill({ json: { data: [old], meta } }); }
        catch (error) { if (!/aborted|handled|closed/i.test(error.message)) throw error; }
        return;
      }
      await r.fulfill({ json: { data: [profile], meta } });
    });
    await context.route(/\/api\/users\/me\/saved-offerings(?:[/?]|$)/, r => {
      const req = r.request();
      const url = new URL(req.url());
      const method = req.method();
      assert.equal(req.headers()['x-account-id'], learnerId);
      requests.push({ type: 'saved', method, path: url.pathname });
      if (method === 'GET') {
        const requested = url.searchParams.get('offeringIds');
        const data = [...saved].filter(id => !requested || requested.split(',').includes(id)).map(id => ({ offeringId: id }));
        return r.fulfill({ json: { data, meta } });
      }
      assert.equal(url.pathname, route + '/' + offeringId);
      assert.deepEqual(req.postDataJSON(), {});
      assert.ok(['PUT', 'DELETE'].includes(method));
      if (method === 'PUT') saved.add(offeringId);
      else saved.delete(offeringId);
      return r.fulfill({ status: 204 });
    });

    await page.goto('/learner/search');
    const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
    await search.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('Tại nhà', { timeout: 5000 });
    await search.getByRole('combobox', { name: 'Bán kính', exact: true }).selectOption('5', { timeout: 5000 });
    await search.getByLabel(/Học phí/).fill('200000');
    await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
    await filters.getByRole('checkbox', { name: 'Toán kiểm thử' }).check();
    await filters.getByRole('checkbox', { name: 'Cấp học tìm gia sư' }).check();
    await filters.getByRole('button', { name: 'Đóng bộ lọc' }).last().click();
    const query = search.locator('#tutor-search');
    const submit = search.getByRole('button', { name: 'Tìm gia sư' });
    await query.fill('lượt cũ');
    await submit.click();
    await waiting.promise;
    await query.fill('Toán kiểm thử');
    await submit.click();

    const card = page.locator('.tutor-card').filter({ hasText: title });
    await expect(card).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/API local|TEST MONEY/i);
    release.resolve();
    await expect(page.getByText(earlier, { exact: true })).toHaveCount(0);
    await expect(card.getByText('3,5 km · khoảng 12 phút')).toBeVisible();
    const latest = requests.findLast(entry => entry.type === 'search').query;
    assert.equal(latest.q, 'Toán kiểm thử');
    assert.equal(latest.maxFee, '200000');
    assert.equal(latest.maxDistanceKm, '5');
    assert.equal(latest.format, 'in_person');
    assert.equal(latest.disciplineIds, disciplineId);
    assert.equal(latest.educationLevelIds, levelId);
    assert.ok(Object.keys(latest).every(key => !/latitude|longitude|address|coordinate/i.test(key)));

    const save = card.getByRole('button', { name: 'Lưu ' + title });
    await save.click();
    const remove = card.getByRole('button', { name: 'Bỏ lưu ' + title });
    await expect(remove).toHaveAttribute('aria-pressed', 'true');
    await expect(card.getByRole('link', { name: /Xem chi tiết/i }).first()).toHaveAttribute('href', `/tutors/${tutorId}?offering=${offeringId}`);
    assert.deepEqual([...saved], [offeringId]);

    await page.reload();
    await query.fill('Toán kiểm thử');
    await submit.click();
    await expect(remove).toHaveAttribute('aria-pressed', 'true');
    await remove.click();
    await expect(save).toHaveAttribute('aria-pressed', 'false');
    assert.equal(saved.size, 0);
    assert.deepEqual(requests.filter(entry => entry.type === 'saved' && entry.method !== 'GET').map(entry => entry.method), ['PUT', 'DELETE']);
    assert.equal(requests.some(entry => /\/api\/tutors\/[^/]+\/availability/.test(entry.path ?? '')), false);
  } finally {
    release.resolve();
    await context.close();
  }
});
