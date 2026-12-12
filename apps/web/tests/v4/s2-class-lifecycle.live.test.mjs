import { registerClassLifecycleCases } from './s2-class-lifecycle.cases.mjs';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const contexts = [];
const fee = '180000';
let live, browser, owner, tutor, otherTutor, disciplineId, levelId;

const get = (actor, path) => actor.page.request.get(path, { headers: actor.headers });

async function sessionCsrf(actor) {
  const response = await get(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  return (await response.json()).csrfToken;
}

async function mutate(actor, path, data) {
  const csrf = await sessionCsrf(actor);
  return actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrf },
    data,
  });
}

async function open(account, role, target) {
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, target);
  await expect(page.getByRole('main')).toBeVisible();
  return { page, headers, id: account.id, tutorId: account.tutorId };
}

function studentDeclaration() {
  return {
    fullName: 'Học viên tổng hợp kiểm vòng đời', ageCategory: 'adult', schoolAttendance: 'not_enrolled',
    educationLevelId: levelId, authorizedToEnroll: true, voluntaryParticipation: true,
  };
}

async function createClass(classTitle, slot = { weekday: 2, startsAt: '17:00' }) {
  const result = await mutate(owner, '/api/classes', {
    operationId: randomUUID(), title: classTitle, disciplineId, educationLevelIds: [levelId], format: 'online',
    learningGoal: 'Giải phương trình theo các bài tập tổng hợp để kiểm phạm vi hồ sơ ứng tuyển.',
    feePerSessionMinor: fee, sessionMinutes: 45, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [slot] },
    studentDeclaration: studentDeclaration(),
  });
  expect(result.status()).toBe(201);
  const post = await result.json();
  expect(post).toMatchObject({ status: 'open', moderation_status: 'approved' });
  // Give each independent case a clean submission window without bypassing screening.
  await live.profile.operator.query(`UPDATE tnm_private.listing_publication_screenings
    SET checked_at='2026-12-06T00:00:00Z' WHERE listing_kind='class_post' AND listing_id=$1`, [post.id]);
  return post.id;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Class lifecycle fixture denied outbound request');
    }
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  browser = await browserFixture();
  await seedPolicies(db);
  owner = await open(await seedAccount(db, 'learner', 'Người học có đơn ứng tuyển', 451), 'learner', '/learner/my-classes');
  tutor = await open(await seedAccount(db, 'tutor', 'Gia sư nộp đơn tổng hợp', 453), 'tutor', '/tutor/find-students');
  otherTutor = await open(await seedAccount(db, 'tutor', 'Gia sư ngoài phạm vi ứng tuyển', 454), 'tutor', '/tutor/find-students');
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])',
    [[owner.id, tutor.id, otherTutor.id]]);
  ({ rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Đại số ứng tuyển','s2-applications-read','academic') RETURNING id",
  ));
  ({ rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ('Cấp học ứng tuyển','S2_APPLICATIONS_LEVEL') RETURNING id",
  ));
  await db.query('BEGIN');
  try {
    for (const actor of [tutor, otherTutor]) {
      const offeringId = actor.offeringId = randomUUID();
      await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
        VALUES($1,$2,$3,'Đại số ứng tuyển',45,'active')`, [offeringId, actor.tutorId, disciplineId]);
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,$2)', [offeringId, fee]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
        VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});


registerClassLifecycleCases(() => ({ live, owner, tutor, otherTutor, disciplineId, levelId, mutate, get, createClass, studentDeclaration }));
