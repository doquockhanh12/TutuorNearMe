import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const base = '/api/requests';
const originalFetch = globalThis.fetch;
const fee = '180000';
const total = 720000;
const disciplineName = 'Đại số kiểm tra yêu cầu';
const fundingName = 'Học phí yêu cầu học';
const confirmName = 'Xác nhận giữ toàn bộ học phí';
const cancelName = 'Hủy yêu cầu';
const contexts = [];
const launchedOfferings = [];
let live, browser, db, learner, tutor;
const lessonWorkflowFixture = process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE === '1';

const pathFor = (id, action) => `${base}/${id}${action ? `/${action}` : ''}`;
const detailFor = id => `/requests/${id}`;
const responseFor = (page, method, path) => page.waitForResponse(response =>
  response.request().method() === method && new URL(response.url()).pathname === path);

async function open(role, account) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/requests' : '/requests');
  await expect(page.getByRole('main')).toBeVisible();
  return { ...account, page, context, headers };
}

async function post(actor, path, data, status) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const response = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, data,
  });
  const payload = await response.json();
  expect(response.status(), `POST ${path.replace(/\/[a-f0-9-]{36}/g, '/:id')} ${payload.code || ''}`).toBe(status);
  return payload;
}

async function requestData(id) {
  const response = await learner.page.request.get(pathFor(id), { headers: learner.headers });
  expect(response.status()).toBe(200);
  return response.json();
}

async function create(offer, goal) {
  const value = await post(learner, base, { operationId: randomUUID(), offeringId: offer.id,
    scheduleSlotIds: [offer.slot], format: 'online', goal }, 201);
  expect(value).toMatchObject({ status: 'pending', feePerSessionMinor: fee, currency: 'VND' });
  return value.id;
}

async function approve(id) {
  expect(await post(tutor, pathFor(id, 'accept'), { operationId: randomUUID() }, 200))
    .toMatchObject({ status: 'pending', consentStatus: 'approved' });
}

async function deposit(amount) {
  const id = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    $3,$4)`, [learner.id, id, amount, `s2-direct-fund-${id}`]);
}

async function booking(id) {
  const { rows: reservations } = await db.query(`SELECT amount_minor::text AS amount,session_count AS sessions,status
    FROM tnm_private.request_tuition_reservations WHERE request_id=$1`, [id]);
  const { rows: lessons } = await db.query(`SELECT id,status,starts_at,ends_at
    FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id`, [id]);
  const { rows: ledger } = await db.query(`SELECT t.transaction_type AS type,t.status,t.currency,
    array_agg(e.amount_minor::text ORDER BY e.amount_minor) AS entries
    FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
    WHERE t.reference_id=$1 GROUP BY t.id ORDER BY t.transaction_type,t.id`, [id]);
  return { reservations, lessons, ledger };
}

const hold = { type: 'escrow_hold', status: 'posted', currency: 'VND', entries: ['-720000', '720000'] };
const refund = { ...hold, type: 'refund' };
const reserve = status => ({ amount: '720000', sessions: 4, status });

async function available() {
  const { rows: [row] } = await db.query(`SELECT coalesce(sum(e.amount_minor),0)::text AS balance
    FROM public.financial_accounts a JOIN public.ledger_entries e ON e.financial_account_id=a.id
    JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted'
    WHERE a.owner_user_id=$1 AND a.account_type='user_available' AND a.currency='VND'`, [learner.id]);
  return row.balance;
}

async function openDetail(id, page = learner.page) {
  await delay(1000);
  const loaded = responseFor(page, 'GET', pathFor(id));
  await page.goto(detailFor(id));
  expect((await loaded).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Chi tiết yêu cầu học', exact: true })).toBeVisible();
  return page.getByRole('main');
}

async function expectCompletedScheduling(id, timeout = 30_000) {
  await expect.poll(async () => {
    const response = await learner.page.request.get(pathFor(id, 'scheduling'), { headers: learner.headers });
    expect(response.status()).toBe(200);
    const { status, errorCode } = await response.json();
    return { status, errorCode };
  }, { timeout, intervals: [250, 500, 1000, 2000] }).toEqual({ status: 'completed', errorCode: null });
}

async function expectBound(id) {
  await expect.poll(async () => (await booking(id)).lessons.length, { timeout: 25_000 }).toBe(4);
  const value = await booking(id);
  expect(value.reservations).toEqual([reserve('bound')]);
  expect(value.lessons.map(lesson => lesson.status)).toEqual(Array(4).fill('scheduled'));
  expect(value.lessons.slice(1).map((lesson, index) => lesson.starts_at - value.lessons[index].starts_at))
    .toEqual(Array(3).fill(7 * 86_400_000));
  return value;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Direct funding fixture denied an outbound request');
    }
    return originalFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile, undefined, undefined, undefined, {
    controlScheduling: true, lessonWorkflowFixture,
  });
  browser = await browserFixture();
  db = live.profile.operator;
  await seedPolicies(db);
  learner = await open('learner', await seedAccount(db, 'learner', 'Học viên thử giữ phí', 658));
  tutor = await open('tutor', await seedAccount(db, 'tutor', 'Gia sư thử giữ phí', 659));
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1),($2)', [learner.id, tutor.id]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const { rows: [discipline] } = await db.query(`INSERT INTO public.disciplines(name,slug,level_scheme)
    VALUES($1,'s2-direct-fund','academic') RETURNING id`, [disciplineName]);
  const { rows: [level] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Lớp 9 thử giữ phí','S2_DIRECT_FUND') RETURNING id");
  for (const [title, weekday, time] of [
    ['Đại số gói luyện căn thức', 1, '18:00'], ['Đại số gói luyện hệ phương trình', 2, '16:00'],
    ['Đại số gói luyện phân tích đa thức', 4, '17:00'], ['Đại số gói luyện bất phương trình', 6, '10:00'],
  ]) {
    const id = randomUUID(), slot = randomUUID();
    await db.query('BEGIN');
    try {
      await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
        VALUES($1,$2,$3,$4,'Nội dung tổng hợp cho kiểm tra giữ học phí.',45,'active')`, [id, tutor.tutorId, discipline.id, title]);
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)', [id, fee]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [id, level.id]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [id]);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
        VALUES($1,$2,$3,$4,'Asia/Ho_Chi_Minh',1)`, [slot, id, weekday, time]);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    launchedOfferings.push({ id, slot, title, time });
  }
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = originalFetch; }
    }
  }
});

export {
  available, approve, booking, cancelName, confirmName, create, db, deposit, detailFor, expectBound,
  expectCompletedScheduling, fundingName, hold, launchedOfferings, learner, live, openDetail, pathFor, post, refund, requestData,
  reserve, responseFor, total, tutor,
};
