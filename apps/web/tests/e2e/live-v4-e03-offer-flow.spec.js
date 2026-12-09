import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from '../v4/s2-live/marketplace-fixture.mjs';

const title = 'Đại số trực tuyến cần lưu trữ';
const siblingTitle = 'Đại số trực tuyến còn công bố';
const subject = 'Đại số đối chiếu Offering';
const tuition = '180000';
const requestsPath = '/api/requests';
const walletDeposit = 1000000;

async function seedOffering(db, tutorId, discipline, level, input) {
  const id = randomUUID(), slot = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,$4,$5,45,$6)`, [id, tutorId, discipline, input.title, input.description, input.status]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)', [id, input.fee]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [id, level]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [id]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      VALUES($1,$2,$3,$4,'Asia/Ho_Chi_Minh',1)`, [slot, id, input.weekday, input.startsAt]);
    await db.query('COMMIT');
    return { id, slot };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function post(live, actor, path, data, status) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const response = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { operationId: randomUUID(), ...data },
  });
  expect(response.status(), `${path} setup status`).toBe(status);
  return response.json();
}

async function seedWallet(db, learner, tutor) {
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1),($2)', [learner.id, tutor.id]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    $3,$4)`, [learner.id, deposit, walletDeposit, 's2-offer-flow-' + deposit]);
}

async function classSnapshot(db, requestId) {
  const { rows: [request] } = await db.query(`SELECT id,offering_id,source_type,status,currency,fee_per_session_minor::text AS fee
    FROM public.tutoring_requests WHERE id=$1`, [requestId]);
  const { rows: lessons } = await db.query(`SELECT id,starts_at,ends_at,status
    FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id`, [requestId]);
  const { rows: reservations } = await db.query(`SELECT status FROM tnm_private.request_tuition_reservations WHERE request_id=$1`, [requestId]);
  const { rows: ledger } = await db.query('SELECT id,status FROM public.ledger_transactions ORDER BY id');
  return { request, lessons, reservations, ledger };
}

function watch(page, method, path) {
  return page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === path);
}

test('TF-OFFER-03 TF-OFFER-04 archive wins a stale desktop request and preserves the funded class across both profiles and search', async ({ browser }) => {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Offering fixture denied outbound request');
    return nativeFetch(input, options);
  };
  let live;
  const contexts = [];
  try {
    live = await startLiveBackend(startPortableAuthProfile);
    const db = live.profile.operator;
    await seedPolicies(db);
    const learnerAccount = await seedAccount(db, 'learner', 'Học viên kiểm lưu trữ Offering', 624);
    const tutorName = 'Gia sư kiểm lưu trữ Offering';
    const tutorAccount = await seedAccount(db, 'tutor', tutorName, 625);
    const { rows: [{ id: discipline }] } = await db.query(
      "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES($1,'s2-offer-flow-math','academic') RETURNING id", [subject]);
    const { rows: [{ id: level }] } = await db.query(
      "INSERT INTO public.education_levels(name,code) VALUES('Cấp học kiểm lưu trữ','S2_OFFER_FLOW_LEVEL') RETURNING id");
    const offering = await seedOffering(db, tutorAccount.tutorId, discipline, level, {
      title, description: 'Luyện các bước giải bài toán bằng ví dụ trên lớp trực tuyến.', fee: tuition, status: 'draft', weekday: 3, startsAt: '18:00',
    });
    const sibling = await seedOffering(db, tutorAccount.tutorId, discipline, level, {
      title: siblingTitle, description: 'Thực hành đọc phép tính đại số qua các bài tập riêng.', fee: '310000', status: 'active', weekday: 5, startsAt: '19:00',
    });
    async function session(account, role, path) {
      const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      contexts.push(context);
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      return { page, context, headers: await signIn(page, account, role, path) };
    }
    const learner = await session(learnerAccount, 'learner', '/learner/search');
    const tutor = await session(tutorAccount, 'tutor', '/tutor/profile');
    const learnerPage = learner.page, tutorPage = tutor.page;
    const searchPage = await learner.context.newPage();
    const classPage = await learner.context.newPage();
    const publicProfile = `/tutors/${tutorAccount.tutorId}`;
    const selectedProfile = `${publicProfile}?offering=${offering.id}`;
    const publicOffering = `/api${publicProfile}/offerings/${offering.id}`;
    const ownOffering = `/api/tutors/me/offerings/${offering.id}`;
    const searchUrl = '/learner/search?' + new URLSearchParams({ disciplineId: discipline, educationLevelId: level });
    const tutorCard = tutorPage.locator('.tutor-offering-card').filter({ hasText: title });
    const resultCard = name => searchPage.locator('.tutor-card').filter({ hasText: name });
    const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
    const reloadSearch = async () => {
      const result = searchPage.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/tutors' && url.searchParams.get('disciplineIds') === discipline;
      });
      await searchPage.goto(searchUrl);
      const response = await result;
      expect(response.status()).toBe(200);
      return (await response.json()).data.map(row => row.offeringId).sort();
    };

    await test.step('publish from Tutor Profile and confirm the same exact Offering on Search and public Profile', async () => {
      await expect(tutorCard).toContainText('Bản nháp');
      expect((await read(learner, publicOffering)).status()).toBe(404);
      expect(await reloadSearch()).toEqual([sibling.id]);
      const publishing = watch(tutorPage, 'POST', `${ownOffering}/publish`);
      await tutorCard.getByRole('button', { name: 'Công bố gói môn', exact: true }).click();
      expect((await publishing).status()).toBe(200);
      await expect(tutorCard).toContainText('Đang mở tuyển sinh');
      expect(await reloadSearch()).toEqual([offering.id, sibling.id].sort());
      await expect(resultCard(title)).toContainText('180.000');
      await expect(resultCard(siblingTitle)).toContainText('310.000');
      await learnerPage.goto(selectedProfile);
      await expect(learnerPage.getByRole('combobox', { name: 'Lớp học gia sư công bố' })).toHaveValue(offering.id);
      await expect(learnerPage.locator('#profile-calendar').getByRole('checkbox', { name: /18:00/ })).toBeVisible();
    });

    const oldClass = await test.step('create, consent and fund a real direct class before archiving its Offering', async () => {
      await seedWallet(db, learnerAccount, tutorAccount);
      const request = await post(live, learner, requestsPath, {
        offeringId: offering.id, scheduleSlotIds: [offering.slot], format: 'online', goal: 'Bốn buổi thực hành đã thống nhất với gia sư.',
      }, 201);
      expect(request).toMatchObject({ status: 'pending', feePerSessionMinor: tuition, currency: 'VND' });
      const requestPath = `${requestsPath}/${request.id}`;
      expect(await post(live, tutor, `${requestPath}/accept`, {}, 200)).toMatchObject({ consentStatus: 'approved' });
      await post(live, learner, `${requestPath}/fund`, {}, 200);
      await expect.poll(async () => (await classSnapshot(db, request.id)).lessons.length, { timeout: 25_000 }).toBe(4);
      const stored = await classSnapshot(db, request.id);
      expect(stored.request).toMatchObject({ id: request.id, offering_id: offering.id, source_type: 'direct', status: 'accepted', currency: 'VND', fee: tuition });
      expect(stored.lessons.map(row => row.status)).toEqual(Array(4).fill('scheduled'));
      expect(stored.reservations).toEqual([{ status: 'bound' }]);
      await classPage.goto(`/learner/classes/${request.id}`);
      await expect.soft(classPage.locator('.learner-class-detail-identity')).toContainText(tutorName);
      await expect(classPage.locator('.session-milestone-node')).toHaveCount(4);
      return stored;
    });

    await test.step('send Direct Request in desktop UI while the Tutor archives the same Offering', async () => {
      const goal = 'Yêu cầu mới được gửi đúng lúc gói dạy lưu trữ.';
      await learnerPage.goto('/requests/new?' + new URLSearchParams({ tutor: tutorAccount.tutorId, offering: offering.id }));
      await learnerPage.locator('#profile-calendar').getByRole('checkbox', { name: /18:00/ }).check();
      const form = learnerPage.locator('#profile-request');
      await form.getByLabel(/Mong muốn học tập/).fill(goal);
      const entryUrl = learnerPage.url();
      let body;
      let release;
      const resume = new Promise(resolve => { release = resolve; });
      const hold = async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        body = route.request().postDataJSON();
        await resume;
        await route.continue();
      };
      await learnerPage.route(`**${requestsPath}`, hold);
      try {
        const submitting = watch(learnerPage, 'POST', requestsPath);
        await form.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }).click();
        await expect.poll(() => body).toMatchObject({ offeringId: offering.id, scheduleSlotIds: [offering.slot], format: 'online', goal });
        const archiving = watch(tutorPage, 'POST', `${ownOffering}/archive`);
        await tutorCard.getByRole('button', { name: 'Lưu trữ gói môn', exact: true }).click();
        const archived = await archiving;
        expect(archived.status()).toBe(200);
        expect(await archived.json()).toMatchObject({ id: offering.id, status: 'archived' });
        release();
        const rejected = await submitting;
        expect([404, 409]).toContain(rejected.status());
        expect(await rejected.json()).toMatchObject({ statusCode: rejected.status(), message: expect.any(String) });
        await expect(learnerPage).toHaveURL(entryUrl);
        await expect.soft(form.getByRole('alert')).toContainText(/không còn|không tìm thấy|đã lưu trữ/i, { timeout: 3000 });
      } finally {
        release();
        await learnerPage.unroute(`**${requestsPath}`, hold);
      }
      const { rows } = await db.query('SELECT id FROM public.tutoring_requests WHERE offering_id=$1 ORDER BY id', [offering.id]);
      expect(rows).toEqual([{ id: oldClass.request.id }]);
    });

    await test.step('refresh Tutor Profile, Learner Profile, Search and the original funded class', async () => {
      await tutorPage.reload();
      await expect(tutorCard).toContainText('Đã lưu trữ');
      expect(await (await read(tutor, ownOffering)).json()).toMatchObject({ id: offering.id, status: 'archived', feePerSessionMinor: tuition });
      expect(await reloadSearch()).toEqual([sibling.id]);
      await expect(resultCard(title)).toHaveCount(0);
      await expect(resultCard(siblingTitle)).toContainText('310.000');
      const stale = watch(learnerPage, 'GET', publicOffering);
      await learnerPage.goto(selectedProfile);
      expect((await stale).status()).toBe(404);
      await expect(learnerPage.getByRole('heading', { name: 'Chưa thể xem hồ sơ', exact: true })).toBeVisible();
      await expect(learnerPage.locator('#profile-request')).toHaveCount(0);
      await learnerPage.goto(publicProfile);
      await expect(learnerPage.getByRole('heading', { name: tutorName, exact: true })).toBeVisible();
      const available = learnerPage.getByRole('combobox', { name: 'Lớp học gia sư công bố' });
      await expect(available.locator(`option[value="${offering.id}"]`)).toHaveCount(0);
      await expect(available.locator(`option[value="${sibling.id}"]`)).toHaveCount(1);
      await classPage.reload();
      await expect.soft(classPage.locator('.learner-class-detail-identity')).toContainText(tutorName);
      await expect(classPage.locator('.session-milestone-node')).toHaveCount(4);
      expect(await classSnapshot(db, oldClass.request.id)).toEqual(oldClass);
    });

    await test.step('a failed Search source shows its request ID and recovers the same published result', async () => {
      const unavailable = async route => {
        const url = new URL(route.request().url());
        if (url.pathname !== '/api/tutors' || url.searchParams.get('disciplineIds') !== discipline) return route.fallback();
        await route.fulfill({ status: 500, json: { requestId: 'fixture-s2-offer-search-source' } });
      };
      await searchPage.route('**/api/tutors?*', unavailable);
      await searchPage.reload();
      await expect(searchPage.getByRole('status').filter({ hasText: 'fixture-s2-offer-search-source' })).toBeVisible();
      await expect(searchPage.locator('.tutor-card')).toHaveCount(0);
      await searchPage.unroute('**/api/tutors?*', unavailable);
      expect(await reloadSearch()).toEqual([sibling.id]);
      await expect(resultCard(siblingTitle)).toBeVisible();
    });
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});
