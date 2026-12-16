import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const title = 'Lớp đại số kiểm đồng thời hai tab';
const subject = 'Đại số kiểm xếp lịch liên vai trò';
const levelName = 'Cấp độ luyện đại số liên vai trò';
const fee = 180000;
const classList = '/learner/my-classes';

test('TE-E04-01 desktop rejects B, selects A and binds one paid schedule', { timeout: 175_000 }, async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('BIND fixture blocked outbound request');
    return originalFetch(input, options);
  };
  let live, browser;
  try {
    live = await startLiveBackend(startPortableAuthProfile, undefined, undefined, undefined, { controlScheduling: true });
    browser = await browserFixture();
    const db = live.profile.operator;
    await seedPolicies(db);
    const owner = await seedAccount(db, 'learner', 'Học viên thử một lịch duy nhất', 672);
    const tutorNames = ['Gia sư ứng tuyển thứ nhất', 'Gia sư ứng tuyển thứ hai'];
    const teachers = [];
    for (const [index, name] of tutorNames.entries()) teachers.push(await seedAccount(db, 'tutor', name, 673 + index));
    const { rows: [{ id: disciplineId }] } = await db.query(`INSERT INTO public.disciplines(name,slug,level_scheme)
      VALUES($1,'s2-cross-role-bind','academic') RETURNING id`, [subject]);
    const { rows: [{ id: levelId }] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES($1,'S2_CROSS_ROLE_BIND') RETURNING id", [levelName]);
    await db.query('UPDATE tnm_private.learner_student_profiles SET education_level_id=$2 WHERE account_id=$1', [owner.id, levelId]);
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [[owner.id, ...teachers.map(tutor => tutor.id)]]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND')", [owner.id]);
    const deposit = randomUUID();
    await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
      (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
      (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
      $3,$4)`, [owner.id, deposit, fee * 8, 's2-cross-role-' + deposit]);

    async function enter(account, role, path) {
      const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 },
        timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      return { account, context, page, headers: await signIn(page, account, role, path) };
    }
    const learner = await enter(owner, 'learner', '/learner/post-class');
    const tutorActors = [];
    for (const teacher of teachers) tutorActors.push(await enter(teacher, 'tutor', '/tutor/find-students'));
    for (const tutor of tutorActors) {
      tutor.offeringId = randomUUID();
      await db.query('BEGIN');
      try {
        await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
          VALUES($1,$2,$3,'Gói luyện đại số thứ hai',45,'active')`, [tutor.offeringId, tutor.account.tutorId, disciplineId]);
        await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)', [tutor.offeringId, fee]);
        await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [tutor.offeringId, levelId]);
        await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [tutor.offeringId]);
        await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
          VALUES($1,$2,1,'17:00','Asia/Ho_Chi_Minh',1)`, [randomUUID(), tutor.offeringId]);
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }
    }

    const page = learner.page;
    const calls = [];
    for (const tab of [page, ...tutorActors.map(tutor => tutor.page)]) tab.on('request', request => calls.push(new URL(request.url()).pathname));
    const watch = (tab, path) => tab.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path);
    await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
    await page.getByRole('button', { name: 'Điền từ hồ sơ học viên' }).click();
    await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: levelName });
    await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
    await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
    await page.getByLabel(/Học phí cố định/).fill(String(fee));
    await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện giải đại số và kiểm lịch được chốt qua Website.');
    await page.getByRole('button', { name: 'Chỉnh sửa buổi học', exact: true }).click();
    const weekly = page.getByRole('dialog', { name: 'Thời khóa biểu học tập', exact: true });
    await weekly.getByRole('button', { name: 'Xóa buổi T5 lúc 18:00', exact: true }).click();
    await weekly.getByRole('button', { name: 'Xác nhận lịch học', exact: true }).click();
    await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
    const preview = page.getByRole('dialog').filter({ hasText: title });
    await preview.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
    const classReply = watch(page, '/api/classes');
    await preview.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
    const created = await classReply;
    expect(created.status()).toBe(201);
    expect(created.request().postDataJSON().schedule.slots).toHaveLength(1);
    const { id: classId } = await created.json();
    const classUrl = `/learner/classes/${classId}`;
    await expect(page).toHaveURL(new RegExp(`${classUrl}$`));
    await expect(page.locator('.session-milestone-node')).toHaveCount(0);
    const applications = `/api/classes/${classId}/applications`;
    const applicationIds = [];
    for (const tutor of tutorActors) {
      const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
      expect(csrf.status()).toBe(200);
      const response = await tutor.page.request.post(applications, {
        headers: { ...tutor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
        data: { operationId: randomUUID(), offeringId: tutor.offeringId, coverNote: 'Đề xuất tổng hợp theo mức học phí của tin.' },
      });
      expect(response.status()).toBe(201);
      applicationIds.push((await response.json()).id);
    }

    await delay(1100);
    await page.goto(classList);
    const card = page.getByRole('article').filter({ has: page.locator(`a[href="${classUrl}"]`) });
    await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
    const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
    const rejected = watch(page, `${applications}/${applicationIds[1]}/reject`);
    await dialog.getByRole('article').filter({ hasText: tutorNames[1] }).getByRole('button', { name: 'Từ chối ứng viên' }).click();
    expect((await rejected).status()).toBe(200);
    expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationIds[1]])).rows).toEqual([{ status: 'rejected' }]);
    await dialog.getByRole('checkbox', { name: /Tôi đồng ý giữ toàn bộ học phí/ }).check();
    let requestId;
    const reservation = async () => (await db.query(`SELECT amount_minor::text AS amount,session_count AS sessions,status
      FROM tnm_private.request_tuition_reservations WHERE request_id=$1`, [requestId])).rows;
    const ledger = async () => (await db.query(`SELECT t.transaction_type AS type,t.status,t.currency,
      array_agg(e.amount_minor::text ORDER BY e.amount_minor) AS entries
      FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
      WHERE t.reference_id=$1 GROUP BY t.id ORDER BY t.transaction_type,t.id`, [requestId])).rows;
    const hold = [{ type: 'escrow_hold', status: 'posted', currency: 'VND', entries: ['-720000', '720000'] }];
    await live.scheduling.pause();
    try {
      const accepted = watch(page, `${applications}/${applicationIds[0]}/accept`);
      await dialog.getByRole('article').filter({ hasText: tutorNames[0] }).getByRole('button', { name: 'Xác nhận giữ học phí & chọn gia sư' }).click();
      const response = await accepted;
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).toMatchObject({ paymentConsent: true });
      ({ requestId } = await response.json());
      expect((await db.query('SELECT status,tutor_id FROM public.tutoring_requests WHERE id=$1', [requestId])).rows)
        .toEqual([{ status: 'pending', tutor_id: teachers[0].tutorId }]);
      expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
        .toEqual([{ status: 'open', selected_application_id: applicationIds[0] }]);
      const boundYet = await db.query('SELECT id FROM public.lessons WHERE request_id=$1', [requestId]);
      expect(boundYet.rows).toEqual([]);
      expect(await reservation()).toEqual([{ amount: '720000', sessions: 4, status: 'reserved' }]);
      expect(await ledger()).toEqual(hold);
    } finally { await live.scheduling.resume(); }
    const readLessons = async () => (await db.query(`SELECT l.id,l.starts_at,l.ends_at,l.status,a.amount_minor::text AS amount
      FROM public.lessons l JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=l.request_id
      WHERE l.request_id=$1 ORDER BY l.starts_at,l.id`, [requestId])).rows;
    await expect.poll(async () => (await readLessons()).length, { timeout: 25000 }).toBe(4);
    const lessons = await readLessons();
    expect(lessons.map(lesson => ({ status: lesson.status, amount: lesson.amount, minutes: (lesson.ends_at - lesson.starts_at) / 60000 })))
      .toEqual(Array(4).fill({ status: 'scheduled', amount: String(fee), minutes: 45 }));
    expect(lessons.slice(1).map((lesson, index) => lesson.starts_at - lessons[index].starts_at)).toEqual(Array(3).fill(7 * 86400000));
    expect((await db.query('SELECT id,tutor_id,learner_id,status FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows)
      .toEqual([{ id: requestId, tutor_id: teachers[0].tutorId, learner_id: owner.id, status: 'accepted' }]);
    expect((await db.query(`SELECT count(*)::int AS count FROM public.ledger_transactions
      WHERE reference_id=$1 AND transaction_type='escrow_hold' AND status='posted'`, [requestId])).rows).toEqual([{ count: 1 }]);
    expect(await reservation()).toEqual([{ amount: '720000', sessions: 4, status: 'bound' }]);
    expect(await ledger()).toEqual(hold);
    expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
      .toEqual([{ status: 'matched', selected_application_id: applicationIds[0] }]);
    expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1 AND tutor_id=$2', [classId, teachers[1].tutorId])).rows).toEqual([]);
    expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationIds[1]])).rows).toEqual([{ status: 'rejected' }]);
    await page.goto(classUrl);
    await expect(page.locator('.session-milestone-node')).toHaveCount(4);
    const winningTutor = tutorActors[0].page;
    for (const [tab, path] of [[page, '/learner/schedule'], [winningTutor, '/tutor/timetable']]) {
      await tab.clock.setFixedTime(lessons[0].starts_at);
      await tab.goto(path);
      await tab.reload();
      for (const [index, lesson] of lessons.entries()) {
        const label = new RegExp(`(?:${subject}|${title}).*${lesson.starts_at.toISOString().slice(0, 10)}`);
        const event = tab.locator('.weekly-timeline').getByRole('button', { name: label });
        await expect(event).toHaveCount(1);
        await event.click();
        const dialog = tab.getByRole('dialog');
        const detail = dialog.getByRole('link', { name: /Mở chi tiết lớp học/ });
        await expect(detail).toHaveAttribute('href', tab === page ? `/learner/classes/${requestId}?lesson=${lesson.id}&source=request` : `/tutor/classes/${lesson.id}`);
        await dialog.getByRole('button', { name: /Đóng/ }).click();
        if (index < 3) await tab.getByRole('button', { name: 'Tuần sau' }).click();
      }
    }
    expect(calls.filter(path => /^\/api\/(?:conversations|commercial-offers|ai)(?:\/|$)/.test(path))).toEqual([]);
    console.log('TE-E04-01 rejected B and selected A; one exact hold and four matching paid lesson IDs on both timetables');
  } finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = originalFetch; }
    }
  }
});
