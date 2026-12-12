import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const contexts = [];
const privateAddress = 'Địa chỉ riêng tổng hợp chỉ dùng để kiểm quyền đọc';
const privateName = 'Học viên đã xác minh kiểm thử';
let live, browser, verified, unverified, tutor, tutorSession, ownerId, addressId, disciplineId, levelId, offeringId;

async function open(account, role = 'learner') {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const target = role === 'learner' ? '/learner/search' : '/tutor/find-students';
  return { page, headers: await signIn(page, account, role, target) };
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Privacy fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  const a = await seedAccount(db, 'learner', privateName, 781);
  const b = await seedAccount(db, 'learner', 'Học viên chưa xác minh kiểm thử', 782);
  tutor = await seedAccount(db, 'tutor', 'Gia sư kiểm thử quyền riêng tư', 783);
  ownerId = a.id;
  const { rows: [discipline] } = await db.query("INSERT INTO public.disciplines(name,slug,level_scheme) VALUES('Toán quyền riêng tư','s2-find-privacy','academic') RETURNING id");
  const { rows: [level] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Cấp học quyền riêng tư','S2_FIND_PRIVACY') RETURNING id");
  const { rows: [address] } = await db.query('INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,$2,10.782,106.7) RETURNING id', [ownerId, privateAddress]);
  disciplineId = discipline.id;
  levelId = level.id;
  addressId = address.id;
  offeringId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Lớp kiểm thử quyền riêng tư','Nội dung tổng hợp cho quyền xem chi tiết.',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)', [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [offeringId, levelId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [offeringId]);
    await db.query("INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision) VALUES ($1,2,'16:00','Asia/Ho_Chi_Minh',1)", [offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  verified = await open(a);
  unverified = await open(b);
  tutorSession = await open(tutor, 'tutor');
  await db.query("UPDATE public.users SET identity_verification_status='unverified', identity_verified_at=NULL WHERE id=$1", [b.id]);
  const { rows: [identity] } = await db.query('SELECT identity_verification_status FROM public.users WHERE id=$1', [b.id]);
  expect(identity.identity_verification_status).toBe('unverified');
}, { timeout: 110000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally { try { await browser?.close(); } finally { try { await live?.stop(); } finally { globalThis.fetch = nativeFetch; } } }
});

test('TF-FIND-02 native detail requires verified Learner while list remains available', { timeout: 60000 }, async () => {
  const detail = `/api/tutors/${tutor.tutorId}`;
  const offering = `${detail}/offerings/${offeringId}`;
  const guest = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 } });
  contexts.push(guest);
  const page = await guest.newPage();
  for (const path of [detail, offering]) {
    expect((await page.request.get(path)).status()).toBe(401);
    expect((await unverified.page.request.get(path, { headers: unverified.headers })).status()).toBe(403);
    expect((await verified.page.request.get(path, { headers: verified.headers })).status()).toBe(200);
  }
  expect((await unverified.page.request.get('/api/tutors', { headers: unverified.headers })).status()).toBe(200);
});

test('TF-FIND-02 open class omits the Learner identity and owned home address before BIND', { timeout: 60000 }, async () => {
  const csrf = await verified.page.request.get('/api/auth/csrf/session', { headers: verified.headers });
  expect(csrf.status()).toBe(200);
  const response = await verified.page.request.post('/api/classes', {
    headers: { ...verified.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
    data: { operationId: randomUUID(), disciplineId, educationLevelIds: [levelId], title: 'Luyện đại số theo tuần',
      learningGoal: 'Luyện cách giải phương trình cơ bản và trình bày từng bước.',
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '16:00' }] },
      feePerSessionMinor: '180000', sessionMinutes: 45, format: 'in_person', addressId },
  });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  const { rows: [row] } = await live.profile.operator.query('SELECT learner_id, address_id FROM public.class_posts WHERE id=$1', [id]);
  expect(row).toEqual({ learner_id: ownerId, address_id: addressId });
  const detail = await tutorSession.page.request.get(`/api/classes/${id}`, { headers: tutorSession.headers });
  expect(detail.status()).toBe(200);
  const visible = await detail.text();
  expect(JSON.parse(visible)).toMatchObject({ id, status: 'open', request_id: null });
  for (const privateValue of [ownerId, addressId, privateName, privateAddress]) expect(visible).not.toContain(privateValue);
  expect(visible).not.toMatch(/"(?:learner_id|address_id|address_line|latitude|longitude|school_id)"/);
});
