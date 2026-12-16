import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const openTitle = 'Tin lớp tổng hợp đang tuyển';
const matchedTitle = 'Lớp tổng hợp đã ghép';
const disciplineName = 'Toán đối chiếu lịch';
const tutorName = 'Gia sư đối chiếu lịch tổng hợp';
const timetablePath = { learner: '/learner/schedule', tutor: '/tutor/timetable' };
const contexts = [];
let browser, live, learner, tutor, otherTutor, openClass, matchedClass, requestId, lessons;

async function session(role, name, phone) {
  const actor = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/my-classes' : '/tutor/classes');
  return { ...actor, page, headers };
}

async function post(actor, path, data) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const result = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { operationId: randomUUID(), ...data },
  });
  const body = await result.json();
  expect(result.ok(), body.code).toBe(true);
  return body;
}

async function createClasses(db) {
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES($1,'s2-desktop-classes','academic') RETURNING id", [disciplineName]);
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES('Cấp học tổng hợp','S2_DESKTOP_CLASSES') RETURNING id");
  const offeringId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Gói học đối chiếu lịch','Gói học tổng hợp để đối chiếu lịch chính thức.',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offeringId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  const classPayload = {
    disciplineId, educationLevelIds: [levelId], format: 'online', feePerSessionMinor: '180000', sessionMinutes: 45,
    schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
    learningGoal: 'Luyện các bài tổng hợp trong 4 tuần theo thời khóa biểu.',
  };
  openClass = await post(learner, '/api/classes', { title: openTitle, ...classPayload });
  matchedClass = await post(learner, '/api/classes', { title: matchedTitle, ...classPayload });
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES ($1),($2)', [learner.id, tutor.id]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [learner.id, deposit, 's2-desktop-classes-' + deposit]);
  const path = `/api/classes/${matchedClass.id}/applications`;
  const application = await post(tutor, path, { offeringId });
  const receipt = await post(learner, `${path}/${application.id}/accept`, { paymentConsent: true });
  requestId = receipt.requestId;
  const loadLessons = async () => (await db.query(`SELECT id,starts_at,ends_at,status FROM public.lessons
    WHERE request_id=$1 ORDER BY starts_at,id`, [requestId])).rows;
  await expect.poll(async () => (await loadLessons()).length, { timeout: 25_000 }).toBe(4);
  lessons = await loadLessons();
}


test('TE-E05-04 both roles compare completion, rating and all lesson dates across screens', { timeout: 180000 }, async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('fixture denied outbound request');
    return nativeFetch(input, options);
  };
  try {
    live = await startLiveBackend(startPortableAuthProfile, undefined, undefined, undefined, { lessonWorkflowFixture: true });
    const db = live.profile.operator;
    await seedPolicies(db);
    browser = await browserFixture();
    learner = await session('learner', 'Học viên đối chiếu E05', 571);
    tutor = await session('tutor', tutorName, 572);
    await createClasses(db);
    const first = lessons[0];
    // Seed a consistent historical snapshot in this disposable database; normal schedule mutation remains immutable.
    await db.query('BEGIN');
    try {
      await db.query("SET LOCAL session_replication_role = replica");
      await db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=(SELECT confirmed_schedule_slot_id FROM public.lessons WHERE id=$1)", [first.id]);
      await db.query("UPDATE public.lessons SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=$1", [first.id]);
      await db.query("UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at-interval '14 days' WHERE lesson_id=$1", [first.id]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    await db.query(`INSERT INTO tnm_private.lesson_teaching_outcomes(lesson_id,outcome,recorded_at,learner_account_id,operation_id,window_revision,assessment,rating,tutor_on_time,tutor_taught_full_duration)
      VALUES($1,'completed',now(),$2,$3,1,'Buổi học diễn ra đầy đủ và hiệu quả.',9,true,true)`, [first.id,learner.id,randomUUID()]);
    lessons = (await db.query('SELECT id,starts_at,ends_at,status FROM public.lessons WHERE request_id=$1 ORDER BY starts_at,id',[requestId])).rows;
    expect(lessons[0].ends_at.getTime()).toBeLessThan(Date.now());
    expect(lessons[1].starts_at.getTime()).toBeGreaterThan(Date.now());
    const outcome = (await db.query('SELECT outcome,rating FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1',[first.id])).rows;
    expect(outcome).toEqual([{ outcome:'completed', rating:9 }]);
    const page = learner.page;
    await page.goto('/learner/my-classes');
    const card = page.getByRole('article').filter({ has:page.locator('a[href="/learner/classes/' + matchedClass.id + '"]') });
    await expect(card.locator('progress')).toHaveAttribute('max','4');
    await expect(card.locator('progress')).toHaveAttribute('value','1');
    await page.goto('/learner/classes/' + matchedClass.id);
    await expect(page.locator('.session-scrubber-badge')).toHaveText('1 / 4 buổi hoàn tất');
    await expect(page.locator('.session-milestone-node')).toHaveCount(4);
    for (const index of lessons.keys()) {
      const milestone = page.getByRole('button',{name:'Buổi ' + (index+1),exact:true});
      await expect(milestone.locator('.session-milestone-status')).toHaveText(index === 0 ? 'Hoàn tất' : 'Đã xác nhận');
      await milestone.click();
      await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi ' + (index+1) + ' / 4');
      if (index === 0) {
        const panel = page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
        await expect(panel).toContainText('Buổi học diễn ra đầy đủ và hiệu quả. · 9 / 10');
        await expect(panel.getByRole('button',{name:'Xác nhận hoàn thành',exact:true})).toHaveCount(0);
      }
    }
    await tutor.page.goto('/tutor/classes');
    const link = tutor.page.getByRole('link',{name:'Quản lý lớp & Nhật ký học tập'});
    await expect(link).toHaveCount(1);
    await expect(tutor.page.getByRole('progressbar',{name:/^Tiến độ lớp /})).toHaveAttribute('value','1');
    await link.click();
    const tabs = tutor.page.locator('.tutor-lesson-milestones').getByRole('tab');
    await expect(tabs).toHaveCount(4);
    for (const [index, tab] of (await tabs.all()).entries()) {
      await expect(tab.locator('.tutor-lesson-milestone-status')).toHaveText(index === 0 ? 'Hoàn tất' : 'Đã xác nhận');
      await tab.click(); await expect(tab).toHaveAttribute('aria-selected','true');
      if (index === 0) {
        const panel = tutor.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
        await expect(panel).toContainText('Buổi học diễn ra đầy đủ và hiệu quả. · 9 / 10');
        await expect(panel.getByRole('button',{name:'Xác nhận hoàn thành',exact:true})).toHaveCount(0);
      }
    }
    for (const actor of [learner,tutor]) {
      const response = await actor.page.request.get('/api/lessons?requestId=' + requestId + '&order=asc', {headers:actor.headers});
      expect(response.status()).toBe(200);
      const records = (await response.json()).data;
      expect(records.map(row=>row.id)).toEqual(lessons.map(row=>row.id));
      expect(records.map(row=>Date.parse(row.starts_at))).toEqual(lessons.map(row=>row.starts_at.getTime()));
      expect(records.map(row=>row.status)).toEqual(['completed','scheduled','scheduled','scheduled']);
    }
    for (const [actor,path] of [[learner,'/learner/schedule'],[tutor,'/tutor/timetable']]) {
      await actor.page.clock.setFixedTime(lessons[0].starts_at);
      await actor.page.goto(path);
      let currentWeek = lessons[0].starts_at.getTime();
      for (const lesson of lessons) {
        while (lesson.starts_at.getTime() - currentWeek >= 7 * 86400000) {
          await actor.page.getByRole('button',{name:'Tuần sau'}).click();
          currentWeek += 7 * 86400000;
        }
        const label = new RegExp('(?:' + disciplineName + '|' + matchedTitle + ').*' + lesson.starts_at.toISOString().slice(0,10));
        const event = actor.page.locator('.weekly-timeline').getByRole('button',{name:label});
        await expect(event).toHaveCount(1);
        await event.click();
        const dialog = actor.page.getByRole('dialog');
        await expect(dialog.getByRole('link',{name:/Mở chi tiết lớp học/})).toHaveAttribute('href',actor === learner ? `/learner/classes/${requestId}?lesson=${lesson.id}&source=request` : `/tutor/classes/${lesson.id}`);
        await dialog.getByRole('button',{name:/Đóng/}).click();
      }
    }
    const completion = await learner.page.request.get('/api/lessons/' + first.id + '/completion',{headers:learner.headers});
    const completionBody = await completion.json();
    expect(completion.status(), JSON.stringify(completionBody)).toBe(200);
    expect(completionBody).toMatchObject({ teachingOutcome: { outcome:'completed', rating:9 } });
  } finally {
    try { await Promise.all(contexts.map(context=>context.close())); }
    finally { try { await browser?.close(); } finally { try { await live?.stop(); } finally { globalThis.fetch=nativeFetch; } } }
  }
});
