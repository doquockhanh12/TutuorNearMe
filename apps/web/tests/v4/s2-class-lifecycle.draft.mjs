import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';

const classes = '/api/classes';
const classDetail = id => `/learner/classes/${id}`;
const classApplications = id => `${classes}/${id}/applications`;
const saveClass = page => page.getByRole('button', { name: 'Lưu nội dung lớp' });
const cancelClass = page => page.getByRole('button', { name: 'Hủy tin trước xác nhận' });
const classEditForm = page => page.locator('form').filter({ has: saveClass(page) });

async function findClassCard(page, title, id) {
  const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill(title);
  await search.locator('button[type="submit"]').click();
  const card = page.getByRole('article').filter({ hasText: id });
  await expect(card).toHaveCount(1);
  return card;
}

export function registerClassLifecycleCases(getFixture) {
  test('LRN-17 LRN-18 TUT-09 desktop class terms stay fixed through a stale edit and BIND', { timeout: 120_000 }, async () => {
    const { live, owner, tutor, otherTutor, disciplineId, levelId, mutate, get, studentDeclaration } = getFixture();
    const db = live.profile.operator;
    const fee = '180000';
    const title = 'Ôn đa thức và phương trình chuẩn bị vào lớp mới';
    const goal = 'Ôn lại từng bước biến đổi phương trình và cách tự kiểm tra đáp số.';
    const nextTitle = 'Giải phương trình bậc hai qua bài tập ứng dụng';
    const nextGoal = 'Giải ba dạng phương trình bậc hai và giải thích các bước rút gọn.';
    const input = {
      title, learningGoal: goal, disciplineId, educationLevelIds: [levelId], format: 'online',
      feePerSessionMinor: fee, sessionMinutes: 45,
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 4, startsAt: '17:00' }] },
      studentDeclaration: studentDeclaration(),
    };
    const original = await mutate(owner, classes, { ...input, operationId: randomUUID() });
    expect(original.status()).toBe(201);
    expect(await original.json()).toMatchObject({ moderation_status: 'approved' });
    const duplicate = await mutate(owner, classes, { ...input, operationId: randomUUID() });
    expect(duplicate.status()).toBe(201);
    const { id } = await duplicate.json();
    const resource = `${classes}/${id}`;
    const href = classDetail(id);

    const stored = async () => (await db.query(`SELECT p.status,p.moderation_status,p.title,p.learning_goal,p.session_minutes,
      pr.fee_per_session_minor::text AS fee,pr.currency,
      (SELECT jsonb_agg(jsonb_build_object(
        'id',s.id,'weekday',s.weekday,'startsAt',to_char(s.starts_local,'HH24:MI'),'timezone',s.timezone,
        'revision',s.revision,'retiredAt',s.retired_at
      ) ORDER BY s.weekday,s.starts_local,s.id)
      FROM tnm_private.class_post_schedule_proposals s WHERE s.class_post_id=p.id) AS proposals
      FROM public.class_posts p JOIN public.class_listing_prices pr ON pr.class_post_id=p.id WHERE p.id=$1`, [id])).rows[0];
    const before = await stored();
    expect(before).toEqual({
      title, learning_goal: goal, fee, currency: 'VND', moderation_status: 'pending', status: 'open', session_minutes: 45,
      proposals: [{ id: expect.any(String), weekday: 4, startsAt: '17:00', timezone: 'Asia/Ho_Chi_Minh', revision: 1, retiredAt: null }],
    });
    const publishedSchedule = {
      timezone: 'Asia/Ho_Chi_Minh', sessionsPerWeek: 1, totalLessons: 4,
      weeklySlots: [{ id: before.proposals[0].id, weekday: 4, startsAt: '17:00', sessionMinutes: 45 }],
    };
    const readPending = await get(owner, resource);
    expect(readPending.status()).toBe(200);
    expect(await readPending.json()).toMatchObject({
      status: 'open', moderation_status: 'pending', request_id: null,
      studentDeclaration: input.studentDeclaration, schedule: publishedSchedule,
    });
    expect((await get(tutor, resource)).status()).toBe(404);

    const page = owner.page;
    const stale = await page.context().newPage();
    const deferred = Promise.withResolvers();
    const staleTitle = 'Tiêu đề cũ gửi sau khi lớp đã ghép';
    try {
      await Promise.all([page.goto(href), stale.goto(href)]);
      await expect(saveClass(stale)).toBeEnabled();
      await stale.getByLabel('Tiêu đề lớp', { exact: true }).fill(staleTitle);
      await stale.route(url => url.origin === live.origin && url.pathname === resource, async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        await deferred.promise;
        await route.continue();
      });
      const requestStarted = stale.waitForRequest(request => request.method() === 'PATCH'
        && new URL(request.url()).pathname === resource, { timeout: 15_000 });
      const staleReply = stale.waitForResponse(response => response.request().method() === 'PATCH'
        && new URL(response.url()).pathname === resource, { timeout: 85_000 });
      void staleReply.catch(() => {});
      await saveClass(stale).click();
      const staleRequest = await requestStarted;
      expect(staleRequest.postDataJSON()).toEqual({ title: staleTitle, learningGoal: goal });
      expect(await stored()).toEqual(before);

      await page.getByLabel('Tiêu đề lớp', { exact: true }).fill(nextTitle);
      const goalInput = classEditForm(page).locator('textarea');
      await expect(goalInput).toHaveCount(1);
      await expect(goalInput).toHaveValue(goal);
      await goalInput.fill(nextGoal);
      await expect(goalInput).toHaveValue(nextGoal);
      const revision = page.waitForResponse(response => response.request().method() === 'PATCH'
        && new URL(response.url()).pathname === resource);
      await saveClass(page).click();
      const patched = await revision;
      expect(patched.status()).toBe(200);
      expect(patched.request().postDataJSON()).toEqual({ title: nextTitle, learningGoal: nextGoal });
      const revised = { ...before, title: nextTitle, learning_goal: nextGoal, moderation_status: 'approved' };
      expect(await stored()).toEqual(revised);
      await page.reload();
      await expect(page.getByRole('heading', { name: nextTitle, exact: true })).toBeVisible();

      const tutorPage = tutor.page;
      await tutorPage.goto('/tutor/find-students');
      const card = await findClassCard(tutorPage, nextTitle, id);
      await card.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
      const dialog = tutorPage.getByRole('dialog').filter({ hasText: 'Học phí cố định của lớp' });
      await expect(dialog).toContainText(/180[.,]000/);
      const listing = await get(tutor, resource);
      expect(listing.status()).toBe(200);
      const published = await listing.json();
      expect(published).toMatchObject({ status: 'open', moderation_status: 'approved', feePerSessionMinor: fee, schedule: publishedSchedule });
      const [{ starts_at: startsAt }] = published.class_post_schedule_slots;
      expect(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(startsAt))).toBe('17:00');
      const displayedSlot = await tutorPage.evaluate(start => new Date(start).toLocaleString('vi-VN'), startsAt);
      await expect(dialog).toContainText(displayedSlot);
      await expect(dialog).toContainText('4 buổi');
      const applying = tutorPage.waitForResponse(response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === classApplications(id));
      await dialog.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
      const response = await applying;
      expect(response.status()).toBe(201);
      const application = await response.json();
      expect(application).toMatchObject({ status: 'submitted', feePerSessionMinor: fee });
      const appliedCard = tutorPage.getByRole('article').filter({ hasText: application.id });
      await expect(appliedCard).toContainText('Đang chờ phụ huynh phản hồi');
      const replay = await mutate(tutor, classApplications(id), response.request().postDataJSON());
      expect(replay.status()).toBe(201);
      expect(await replay.json()).toEqual(application);
      const storedApplication = () => db.query('SELECT id, status FROM public.class_applications WHERE class_post_id=$1', [id]);
      expect((await storedApplication()).rows).toEqual([{ id: application.id, status: 'submitted' }]);

      await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
        VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [owner.id]);
      const deposit = randomUUID();
      await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
        (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
        (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
        720000,$3)`, [owner.id, deposit, 's2-legacy-class-' + deposit]);
      const decision = await mutate(owner, `${classApplications(id)}/${application.id}/accept`, { operationId: randomUUID(), paymentConsent: true });
      expect(decision.status()).toBe(200);
      await expect.poll(async () => (await stored()).status, { timeout: 25_000 }).toBe('matched');
      expect(await stored()).toEqual({ ...revised, status: 'matched' });
      deferred.resolve();
      const staleResponse = await staleReply;
      expect(staleResponse.status()).toBe(409);
      expect(await staleResponse.json()).toMatchObject({ statusCode: 409, message: 'Class post is no longer editable or a correction is required' });
      await expect(stale.getByRole('status').filter({ hasText: /không còn.*sửa|Class post is no longer editable/i })).toBeVisible();
      await stale.reload();
      await expect(saveClass(stale)).toHaveCount(0);
      await expect(cancelClass(stale)).toHaveCount(0);
      const csrf = await get(owner, '/api/auth/csrf/session');
      expect(csrf.status()).toBe(200);
      expect((await page.request.delete(resource, { headers: {
        ...owner.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken,
      } })).status()).toBe(409);
      expect(await stored()).toEqual({ ...revised, status: 'matched' });
      const matchedOwner = await get(owner, resource);
      expect(matchedOwner.status()).toBe(200);
      expect(await matchedOwner.json()).toMatchObject({
        status: 'matched', feePerSessionMinor: fee, request_id: expect.any(String), schedule: publishedSchedule,
      });
      expect((await get(tutor, resource)).status()).toBe(404);

      await tutorPage.reload();
      await expect(appliedCard).toContainText('Được chọn');
      await expect(appliedCard.getByRole('button', { name: 'Rút đơn ứng tuyển' })).toHaveCount(0);
      const selected = await get(tutor, '/api/tutors/me/applications?status=selected');
      expect(selected.status()).toBe(200);
      expect((await selected.json()).data).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: application.id, status: 'selected', class_post_id: id, classPost: expect.objectContaining({ status: 'matched' }) }),
      ]));
      expect((await mutate(tutor, `${classApplications(id)}/${application.id}/withdraw`, {})).status()).toBe(409);
      expect((await mutate(otherTutor, classApplications(id), { operationId: randomUUID(), offeringId: otherTutor.offeringId })).status()).toBe(409);
      expect((await storedApplication()).rows).toEqual([{ id: application.id, status: 'selected' }]);
    } finally {
      deferred.resolve();
      await stale.close();
    }
  });

  test('TUT-09 desktop withdrawal keeps the same application receipt in the list and class detail after F5', { timeout: 65_000 }, async () => {
    const { live, tutor, createClass, get } = getFixture();
    const title = 'Kiểm chứng rút đơn ứng tuyển lớp đại số';
    const classId = await createClass(title);
    const path = classApplications(classId);
    const { page } = tutor;
    await page.goto('/tutor/find-students');
    const card = await findClassCard(page, title, classId);
    await card.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
    const submitted = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path);
    const dialog = page.getByRole('dialog').filter({ hasText: 'Học phí cố định của lớp' });
    await dialog.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
    const created = await submitted;
    expect(created.status()).toBe(201);
    const application = await created.json();
    expect(application).toMatchObject({ id: expect.any(String), status: 'submitted', feePerSessionMinor: '180000' });
    await expect(page).toHaveURL(url => url.searchParams.get('tab') === 'applications');
    const applicationCard = page.getByRole('article').filter({ hasText: application.id });
    await expect(applicationCard).toContainText('Đang chờ phụ huynh phản hồi');

    const withdrawPath = `${path}/${application.id}/withdraw`;
    const withdrawn = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === withdrawPath);
    await applicationCard.getByRole('button', { name: 'Rút đơn ứng tuyển' }).click();
    const receipt = await withdrawn;
    expect(receipt.status()).toBe(200);
    expect(await receipt.json()).toMatchObject({ id: application.id, status: 'withdrawn' });
    await page.reload();
    await expect(applicationCard).toContainText('Đã rút đơn');
    await expect(applicationCard.getByRole('button', { name: 'Rút đơn ứng tuyển' })).toHaveCount(0);
    const list = await get(tutor, '/api/tutors/me/applications?status=withdrawn');
    expect(list.status()).toBe(200);
    expect((await list.json()).data).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: application.id, class_post_id: classId, status: 'withdrawn', classPost: expect.objectContaining({ status: 'open' }) }),
    ]));
    const detail = await get(tutor, `${classes}/${classId}`);
    expect(detail.status()).toBe(200);
    expect(await detail.json()).toMatchObject({ id: classId, status: 'open', request_id: null });
    const db = live.profile.operator;
    expect((await db.query('SELECT id,status FROM public.class_applications WHERE class_post_id=$1', [classId])).rows)
      .toEqual([{ id: application.id, status: 'withdrawn' }]);
  });

  test('LRN-18 a cancelled class moves out of recruitment and stays closed after reload', { timeout: 60_000 }, async () => {
    const { live, owner, tutor, createClass, get } = getFixture();
    const title = 'Ôn hàm số và đồ thị cần hủy tuyển';
    const id = await createClass(title);
    const href = classDetail(id);
    const resource = `${classes}/${id}`;
    const { page } = owner;
    await page.goto('/learner/my-classes');
    const card = page.getByRole('article').filter({ has: page.locator(`a[href="${href}"]`) });
    const searching = page.getByRole('textbox', { name: 'Tìm môn học, khối lớp hoặc gia sư' });
    const filterRecruiting = page.getByRole('button', { name: 'Đang tìm / Chờ phản hồi', exact: true });
    const filterClosed = page.getByRole('button', { name: 'Hoàn tất / Đã đóng', exact: true });
    await filterRecruiting.click();
    await searching.fill(title);
    await expect(card).toContainText(title);
    await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    const db = live.profile.operator;
    const before = await get(owner, resource);
    expect(await before.json()).toMatchObject({ status: 'open' });
    const responseLost = async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      expect(await committed.json()).toMatchObject({ id, status: 'cancelled' });
      await route.abort('timedout');
    };
    await page.route('**' + resource, responseLost);
    try {
      page.once('dialog', confirmation => confirmation.accept());
      await cancelClass(page).click();
      await expect(page.getByRole('status').filter({ hasText: 'Không kết nối được API' })).toBeVisible();
    } finally { await page.unroute('**' + resource, responseLost); }
    const cancelledAt = () => db.query("SELECT updated_at FROM public.class_posts WHERE id=$1 AND status='cancelled'", [id]);
    const cancelled = await cancelledAt();
    expect(cancelled.rows).toEqual([{ updated_at: expect.any(Date) }]);
    page.once('dialog', confirmation => confirmation.accept());
    const retry = page.waitForResponse(response => response.request().method() === 'DELETE'
      && new URL(response.url()).pathname === resource);
    await cancelClass(page).click();
    const replay = await retry;
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toEqual({ id, status: 'cancelled' });
    expect((await cancelledAt()).rows).toEqual(cancelled.rows);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tin đăng lớp đã hủy' })).toBeVisible();
    expect((await get(tutor, resource)).status()).toBe(404);
    await page.getByRole('main').getByRole('link', { name: 'Lớp học của tôi', exact: true }).click();
    await filterRecruiting.click();
    await searching.fill(title);
    await expect(card).toHaveCount(0);
    await filterClosed.click();
    await expect(card).toContainText(title);
    await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    await expect(page.getByRole('heading', { name: 'Tin đăng lớp đã hủy' })).toBeVisible();
  });
}
