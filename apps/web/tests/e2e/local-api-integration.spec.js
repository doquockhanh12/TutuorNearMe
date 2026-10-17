import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { account, api, auditRoutes, browserLogin, browserMutation, fixtures, realLogin, saveEvidence } from './local-api-helpers.js';

test.afterAll(saveEvidence);

test('real browser Learner login, posted-only wallet and reload persistence', async ({ page }) => {
  test.setTimeout(180_000);
  const { accounts, runtime } = await fixtures();
  const user = account(accounts, 'learner01@example.test');
  await page.addInitScript(userId => localStorage.setItem('tnm.demo.domain.v1', JSON.stringify({
    wallets: { [userId]: { availableBalance: 999999999, escrowBalance: 123456 } }, profiles: [{ id: 'poison', name: 'POISON DEMO TUTOR' }],
    requests: [], lessons: [], classPosts: [],
  })), user.userId);
  await browserLogin(page, user, '/learner/wallet');
  await expect(page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
  await expect(page.locator('main')).toContainText('30.000.000');
  await expect(page.locator('main')).not.toContainText('999.999.999');
  const wallet = await api(page.request, null, 'GET', 'wallet/me');
  const database = (await runtime.query(`SELECT financial_account_id,balance_minor::text AS balance_minor
    FROM public.financial_account_balances WHERE owner_user_id=$1 AND account_type='user_available'`, [user.userId])).rows;
  expect(wallet.body.data[0].financial_account_id).toBe(database[0].financial_account_id);
  expect(wallet.body.data[0].balance_minor).toBe('30000000');
  await page.reload();
  await expect(page.locator('main')).toContainText('30.000.000');
  expect((await api(page.request, null, 'GET', 'users/me/profile')).response.status()).toBe(200);
  const cookies = await page.context().cookies();
  expect(cookies.some(row => row.httpOnly)).toBe(true);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain('access_token');
  expect(stored).not.toContain(user.password);
  await page.goto('/learner/post-class');
  await page.waitForLoadState('networkidle');
  const subject = (await runtime.query('SELECT name FROM public.disciplines WHERE is_active=true ORDER BY sort_order,name LIMIT 1')).rows[0].name;
  const goal = `LOCAL UI POST CLASS ${randomUUID()}`;
  await page.locator('#class-subject').fill(subject);
  await page.locator('#class-grade').selectOption({ index: 0 });
  await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  const future = (await runtime.query("SELECT to_char(now()+interval '400 days','YYYY-MM-DD') AS day")).rows[0].day;
  await page.locator('#post-session-date').fill(future);
  await page.locator('#post-session-time').fill('18:30');
  await page.locator('#post-session-duration').selectOption('45');
  await page.getByRole('button', { name: 'Thêm buổi học', exact: true }).click();
  await page.locator('#class-budget').fill('175000');
  await page.locator('#class-goal').fill(goal);
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  await confirmation.getByRole('checkbox').check();
  const createdResponse = page.waitForResponse(response => response.url().endsWith('/api/classes') && response.request().method() === 'POST');
  await confirmation.getByRole('button', { name: 'Xác nhận & Đăng tin ngay', exact: true }).click();
  const receipt = await createdResponse;
  const created = await browserMutation(receipt, user, 201), submitted = receipt.request().postDataJSON();
  const savedClass = (await runtime.query(`SELECT c.learner_id,c.learning_goal,p.fee_per_session_minor::text AS fee,s.starts_at,s.ends_at
    FROM public.class_posts c JOIN public.class_listing_prices p ON p.class_post_id=c.id
    JOIN public.class_post_schedule_slots s ON s.class_post_id=c.id WHERE c.id=$1`, [created.id])).rows;
  expect(savedClass).toHaveLength(1);
  expect(savedClass[0].learner_id).toBe(user.userId);
  expect(savedClass[0].learning_goal).toBe(goal);
  expect(savedClass[0].fee).toBe('175000');
  expect(savedClass[0].starts_at.toISOString()).toBe(submitted.slots[0].startsAt);
  expect(savedClass[0].ends_at.toISOString()).toBe(submitted.slots[0].endsAt);
  await expect(page).toHaveURL(new RegExp(`/learner/classes/${created.id}$`));
  await page.reload();
  await expect(page.locator('main')).toContainText(goal);
  const thread = (await runtime.query('SELECT conversation_id FROM public.conversation_participants WHERE user_id=$1 ORDER BY conversation_id LIMIT 1', [user.userId])).rows[0];
  expect(thread).toBeTruthy();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/messages?thread=${thread.conversation_id}`);
  const message = `LOCAL UI MESSAGE ${randomUUID()}`;
  await page.getByLabel('Nội dung tin nhắn', { exact: true }).fill(message);
  const messageResponse = page.waitForResponse(response => response.url().endsWith(`/api/conversations/${thread.conversation_id}/messages`) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  await browserMutation(await messageResponse, user, 201);
  expect((await runtime.query('SELECT id FROM public.messages WHERE conversation_id=$1 AND sender_id=$2 AND body=$3', [thread.conversation_id, user.userId, message])).rowCount).toBe(1);
  await page.reload();
  await expect(page.getByText(message, { exact: true }).last()).toBeVisible();
  const ownClass = (await runtime.query(`SELECT c.id,d.name AS subject,string_agg(e.name,', ' ORDER BY e.name) AS grade
    FROM public.class_posts c JOIN public.disciplines d ON d.id=c.discipline_id
    JOIN public.class_post_education_levels m ON m.class_post_id=c.id JOIN public.education_levels e ON e.id=m.education_level_id
    WHERE c.learner_id=$1 GROUP BY c.id,d.name ORDER BY c.id LIMIT 1`, [user.userId])).rows[0];
  const ownRequest = (await runtime.query('SELECT id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id LIMIT 1', [user.userId])).rows[0];
  const tutor = account(accounts, 'tutor01@example.test');
  const tutorName = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [tutor.userId])).rows[0].display_name;
  await auditRoutes(page, 'learner', ['/learner/dashboard', '/learner/search', '/learner/map', { path: `/tutors/${tutor.tutorId}`, heading: tutorName },
    '/learner/post-class', '/learner/my-classes', { path: `/learner/classes/${ownClass.id}`, heading: `${ownClass.subject} – ${ownClass.grade}` }, '/requests',
    { path: `/requests/${ownRequest.id}`, heading: 'Chi tiết yêu cầu học' },
    { path: `/requests/new?tutor=${tutor.tutorId}`, heading: tutorName, expectedPath: `/tutors/${tutor.tutorId}` }, '/learner/schedule', '/learner/wallet', '/messages']);
});

test('real browser Tutor profile edit reaches PostgreSQL and survives reload', async ({ page }) => {
  test.setTimeout(180_000);
  const { accounts, runtime } = await fixtures();
  const user = account(accounts, 'tutor01@example.test');
  const original = (await runtime.query('SELECT bio FROM public.tutor_profiles WHERE id=$1', [user.tutorId])).rows[0].bio;
  const updated = `LOCAL E2E synthetic profile ${randomUUID()}`;
  await browserLogin(page, user, '/tutor/profile');
  const editTab = page.getByRole('button', { name: /Chỉnh sửa hồ sơ/i });
  if (await editTab.isVisible()) await editTab.click();
  await page.locator('#tutor-bio-textarea').fill(updated);
  try {
    const mutation = page.waitForResponse(response => response.url().endsWith('/api/tutors/me/profile') && response.request().method() === 'PATCH');
    await page.getByRole('button', { name: /Lưu hồ sơ/ }).click();
    const response = await mutation;
    await browserMutation(response, user, 200);
    expect(response.request().postDataJSON().bio).toBe(updated);
    expect((await runtime.query('SELECT bio FROM public.tutor_profiles WHERE id=$1', [user.tutorId])).rows[0].bio).toBe(updated);
    await page.reload();
    if (await editTab.isVisible()) await editTab.click();
    await expect(page.locator('#tutor-bio-textarea')).toHaveValue(updated);
  } finally {
    const csrf = await api(page.request, null, 'GET', 'auth/csrf/session');
    await api(page.request, null, 'PATCH', 'tutors/me/profile', { bio: original ?? '' }, 200,
      { Origin: new URL(page.url()).origin, 'X-CSRF-Token': csrf.body.csrfToken });
  }
  const candidate = (await runtime.query(`WITH candidates AS (
    SELECT generate_series((date_trunc('week',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '13 days 6 hours 5 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh',
      (date_trunc('week',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '13 days 21 hours 40 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh',interval '23 minutes') AS starts_at)
    SELECT c.starts_at,c.starts_at+interval '17 minutes' AS ends_at FROM candidates c WHERE
      NOT EXISTS (SELECT 1 FROM public.tutor_availability_slots s WHERE s.tutor_id=$1 AND s.status='available' AND s.starts_at<c.starts_at+interval '17 minutes' AND s.ends_at>c.starts_at)
      AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.tutor_id=$1 AND l.status<>'cancelled' AND l.starts_at<c.starts_at+interval '17 minutes' AND l.ends_at>c.starts_at)
    ORDER BY c.starts_at LIMIT 1`, [user.tutorId])).rows[0];
  expect(candidate).toBeTruthy();
  const clock = value => value.toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  await page.goto('/tutor/timetable');
  await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Thêm lịch rảnh CN', exact: true }).click();
  const availabilityDialog = page.getByRole('dialog', { name: 'Thêm lịch rảnh' });
  await availabilityDialog.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill(clock(candidate.starts_at));
  await availabilityDialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill(clock(candidate.ends_at));
  await availabilityDialog.getByRole('button', { name: 'Thêm vào lịch nháp', exact: true }).click();
  const availabilityResponse = page.waitForResponse(response => response.url().endsWith('/api/tutors/me/availability') && response.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Lưu lịch', exact: true }).click();
  await browserMutation(await availabilityResponse, user, 200);
  expect((await runtime.query("SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 AND status='available' AND starts_at=$2 AND ends_at=$3", [user.tutorId, candidate.starts_at, candidate.ends_at])).rowCount).toBe(1);
  await page.reload();
  await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await page.waitForLoadState('networkidle');
  const day = candidate.starts_at.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  await expect(page.getByRole('button', { name: new RegExp(`Lịch rảnh ${day} ${clock(candidate.starts_at)}–${clock(candidate.ends_at)}`) }).first()).toBeVisible();
  const ownRequest = (await runtime.query('SELECT id FROM public.tutoring_requests WHERE tutor_id=$1 ORDER BY id LIMIT 1', [user.tutorId])).rows[0];
  const ownLesson = (await runtime.query(`SELECT l.id,coalesce(s.name,d.name,l.learning_title_snapshot) AS subject
    FROM public.lessons l LEFT JOIN public.subjects s ON s.id=l.subject_id LEFT JOIN public.disciplines d ON d.id=l.discipline_id
    WHERE l.tutor_id=$1 ORDER BY l.id LIMIT 1`, [user.tutorId])).rows[0];
  await auditRoutes(page, 'tutor', ['/tutor/dashboard', '/tutor/find-students', '/tutor/classes', { path: `/tutor/classes/${ownLesson.id}`, heading: ownLesson.subject },
    '/tutor/profile', '/tutor/profile?view=preview', '/tutor/requests', { path: `/tutor/requests/${ownRequest.id}`, heading: 'Chi tiết yêu cầu' }, '/tutor/timetable',
    '/tutor/wallet', '/tutor/income', '/messages']);
});

test('all 40 real Auth identities: 34 own wallets and six restricted accounts', async ({ request }) => {
  const { ctx, accounts, runtime } = await fixtures();
  const seen = new Set();
  for (const user of accounts) {
    const actor = await realLogin(ctx, user);
    const result = await api(request, actor, 'GET', 'wallet/me', undefined, user.status === 'active' ? 200 : 403);
    if (user.status === 'active') {
      expect(result.body.data).toHaveLength(1);
      expect(result.body.data[0].balance_minor).toBe('30000000');
      expect(seen.has(result.body.data[0].financial_account_id)).toBe(false);
      seen.add(result.body.data[0].financial_account_id);
      const own = (await runtime.query('SELECT owner_user_id FROM public.financial_accounts WHERE id=$1', [result.body.data[0].financial_account_id])).rows[0];
      expect(own.owner_user_id).toBe(user.userId);
    }
  }
  expect(seen.size).toBe(34);
});

test('unverified discovery, publish/apply guards and forged identities preserve DB state', async ({ request }) => {
  const { ctx, accounts, runtime } = await fixtures();
  const unverified = await realLogin(ctx, account(accounts, 'learner08@example.test'));
  const tutor = account(accounts, 'tutor01@example.test');
  await api(request, unverified, 'GET', 'tutors');
  await api(request, unverified, 'GET', `tutors/${tutor.tutorId}`, undefined, 403);
  const from = new Date().toISOString(), to = new Date(Date.now() + 86400000).toISOString();
  await api(request, unverified, 'GET', `tutors/${tutor.tutorId}/availability?from=${from}&to=${to}`, undefined, 403);
  const snapshot = (await runtime.query('SELECT role,status,identity_verification_status FROM public.users WHERE id=$1', [unverified.userId])).rows;
  await api(request, unverified, 'PATCH', 'learners/me/profile', { role: 'admin', identity_verification_status: 'verified' }, 400);
  await api(request, unverified, 'POST', 'identity/verification/start', { operationId: randomUUID(), nfc: true, liveness: true, cccd: 'SYNTHETIC-NOT-A-DOCUMENT' }, 400);
  expect((await runtime.query('SELECT role,status,identity_verification_status FROM public.users WHERE id=$1', [unverified.userId])).rows).toEqual(snapshot);
  const post = (await runtime.query("SELECT id FROM public.class_posts WHERE status='open' AND moderation_status='approved' ORDER BY id LIMIT 1")).rows[0];
  expect(post).toBeTruthy();
  for (const email of ['tutor08@example.test', 'tutor13@example.test']) {
    const actor = await realLogin(ctx, account(accounts, email));
    const draft = (await runtime.query("SELECT id,status FROM public.tutor_offerings WHERE tutor_id=$1 AND status='draft' ORDER BY id LIMIT 1", [actor.tutorId])).rows[0];
    expect(draft).toBeTruthy();
    const applications = (await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows;
    const expected = actor.kyc === 'verified' ? 409 : 403;
    await api(request, actor, 'POST', `tutors/me/offerings/${draft.id}/publish`, {}, expected);
    await api(request, actor, 'POST', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: draft.id }, expected);
    expect((await runtime.query('SELECT status FROM public.tutor_offerings WHERE id=$1', [draft.id])).rows[0].status).toBe('draft');
    expect((await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows).toEqual(applications);
  }
});

test('wallet/request/lesson IDOR and financial mutation routes are denied', async ({ request }) => {
  const { ctx, accounts, runtime } = await fixtures();
  const learner = await realLogin(ctx, account(accounts, 'learner02@example.test'));
  const tutor = await realLogin(ctx, account(accounts, 'tutor02@example.test'));
  const owner = account(accounts, 'learner01@example.test');
  const before = (await runtime.query('SELECT id,status,tutor_id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [owner.userId])).rows;
  const privateRequest = before.find(row => row.tutor_id !== tutor.tutorId);
  expect(privateRequest).toBeTruthy();
  await api(request, learner, 'GET', `requests/${privateRequest.id}`, undefined, 404);
  await api(request, tutor, 'POST', `requests/${privateRequest.id}/accept`, {}, 404);
  await api(request, learner, 'GET', `wallet/me?userId=${owner.userId}`, undefined, 400);
  await api(request, learner, 'POST', 'wallet/deposit', { amount: '30000000' }, 404);
  await api(request, learner, 'POST', 'payments/webhook', { status: 'paid' }, 404);
  await api(request, tutor, 'POST', 'wallet/payout', { amount: '1' }, 404);
  const lesson = (await runtime.query(`SELECT l.id FROM public.lessons l WHERE l.learner_id=$1 AND l.tutor_id<>$2 ORDER BY l.id LIMIT 1`, [owner.userId, tutor.tutorId])).rows[0];
  expect(lesson).toBeTruthy();
  await api(request, tutor, 'GET', `lessons/${lesson.id}/notes`, undefined, 404);
  expect((await runtime.query('SELECT id,status,tutor_id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [owner.userId])).rows).toEqual(before);
});

test('runtime restricted role and ledger preserve synthetic 1.2 billion total', async () => {
  const { accounts, runtime } = await fixtures();
  const role = (await runtime.query('SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
  expect(role).toEqual({ current_user: 'tnm_backend', rolsuper: false, rolbypassrls: false });
  const balances = (await runtime.query(`SELECT balance_minor::text AS amount FROM public.financial_account_balances
    WHERE owner_user_id=ANY($1::uuid[]) AND account_type='user_available'`, [accounts.map(row => row.userId)])).rows;
  expect(balances).toHaveLength(40);
  expect(balances.every(row => row.amount === '30000000')).toBe(true);
  expect(balances.reduce((sum, row) => sum + BigInt(row.amount), 0n)).toBe(1200000000n);
  const unbalanced = await runtime.query(`SELECT e.transaction_id FROM public.ledger_entries e
    JOIN public.ledger_transactions t ON t.id=e.transaction_id WHERE t.status='posted'
    GROUP BY e.transaction_id HAVING sum(e.amount_minor)<>0`);
  expect(unbalanced.rowCount).toBe(0);
  for (const sql of ['SELECT * FROM auth.users LIMIT 1', 'SELECT document_number_ciphertext FROM public.user_identity_documents LIMIT 1']) {
    await expect(runtime.query(sql)).rejects.toMatchObject({ code: '42501' });
  }
});

test('D-07 browser warning, real HTTP race, rollback and explicit manual leftover', async ({ page, request }) => {
  const { ctx, accounts, runtime } = await fixtures();
  const learner = await realLogin(ctx, account(accounts, 'learner01@example.test'));
  const other = await realLogin(ctx, account(accounts, 'learner02@example.test'));
  const tutor = await realLogin(ctx, account(accounts, 'tutor01@example.test'));
  const offerings = (await runtime.query(`SELECT o.id,o.session_minutes,p.fee_per_session_minor::text AS fee
    FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE o.tutor_id=$1 AND o.status='active' ORDER BY o.id`, [tutor.tutorId])).rows;
  const math = offerings.find(row => row.session_minutes === 60), english = offerings.find(row => row.session_minutes === 120);
  expect(math && english).toBeTruthy();
  let nextTime = new Date((await runtime.query(`SELECT greatest(now()+interval '250 days',
    coalesce((SELECT max(ends_at)+interval '2 days' FROM public.tutor_availability_slots),now()),
    coalesce((SELECT max(ends_at)+interval '2 days' FROM public.lessons),now())) AS starts_at`)).rows[0].starts_at);
  const shift = (value, minutes) => new Date(new Date(value).getTime() + minutes * 60_000).toISOString();
  const next = () => { nextTime = new Date(nextTime.getTime() + 86400000); return { startsAt: nextTime.toISOString(), endsAt: shift(nextTime, 120) }; };
  const publish = async intervals => {
    const from = intervals[0].startsAt, to = shift(intervals.at(-1).endsAt, 1);
    const current = (await api(request, tutor, 'GET', `tutors/me/availability?from=${from}&to=${to}`)).body;
    const saved = (await api(request, tutor, 'PUT', 'tutors/me/availability', {
      from, to, expectedRevision: current.availability_revision, slots: intervals,
    })).body;
    return intervals.map(interval => {
      const row = saved.slots.find(slot => slot.status === 'available' && slot.starts_at === interval.startsAt && slot.ends_at === interval.endsAt);
      expect(row).toBeTruthy(); return { ...interval, id: row.id };
    });
  };
  const propose = async (offering, slots, actor = learner) => {
    const input = { operationId: randomUUID(), offeringId: offering.id, availabilitySlotIds: slots.map(row => row.id), format: 'online' };
    return { input, body: (await api(request, actor, 'POST', 'requests', input, 201)).body };
  };
  const booked = async id => (await runtime.query(`SELECT id,starts_at,ends_at,fee_per_session_minor::text AS fee
    FROM public.lessons WHERE request_id=$1 ORDER BY starts_at`, [id])).rows;
  const state = async id => (await runtime.query('SELECT status FROM public.tutor_availability_slots WHERE id=$1', [id])).rows[0].status;
  const [first] = await publish([next()]);
  const initial = await propose(math, [first]);
  await browserLogin(page, tutor, `/tutor/requests/${initial.body.id}`);
  const acceptanceCalls = [];
  page.on('request', outgoing => {
    if (outgoing.method() === 'POST' && outgoing.url().endsWith(`/requests/${initial.body.id}/accept`)) acceptanceCalls.push(outgoing.url());
  });
  const warning = new Promise(resolve => page.once('dialog', async dialog => {
    const message = dialog.message();
    await dialog.dismiss();
    resolve(message);
  }));
  await page.getByRole('button', { name: 'Nhận yêu cầu', exact: true }).click();
  expect(await warning).toMatch(/lịch rảnh|slot|khung/i);
  expect(acceptanceCalls).toEqual([]);
  expect((await runtime.query('SELECT status FROM public.tutoring_requests WHERE id=$1', [initial.body.id])).rows[0].status).toBe('pending');
  await api(request, tutor, 'POST', `requests/${initial.body.id}/accept`, {});
  const snapshot = await booked(initial.body.id);
  expect(snapshot).toHaveLength(1);
  expect(snapshot[0].starts_at.toISOString()).toBe(first.startsAt);
  expect(snapshot[0].ends_at.toISOString()).toBe(shift(first.startsAt, 60));
  expect(snapshot[0].fee).toBe(math.fee);
  expect(await state(first.id)).toBe('invalidated');
  expect((await runtime.query("SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 AND status='available' AND starts_at=$2", [tutor.tutorId, shift(first.startsAt, 60)])).rowCount).toBe(0);
  expect((await api(request, learner, 'POST', 'requests', initial.input, 201)).body).toEqual(initial.body);
  await publish([{ startsAt: shift(first.startsAt, 60), endsAt: first.endsAt }]);
  expect(await booked(initial.body.id)).toEqual(snapshot);
  const [raceSlot] = await publish([next()]);
  const a = await propose(math, [raceSlot]), b = await propose(english, [raceSlot], other);
  const race = await Promise.all([a, b].map(proposal => api(request, tutor, 'POST', `requests/${proposal.body.id}/accept`, {}, [200, 409])));
  expect(race.map(result => result.response.status()).sort()).toEqual([200, 409]);
  expect((await booked(a.body.id)).length + (await booked(b.body.id)).length).toBe(1);
  const one = next(), two = { startsAt: shift(one.startsAt, 180), endsAt: shift(one.startsAt, 300) };
  const slots = await publish([one, two]);
  const multi = await propose(math, slots), competing = await propose(english, [slots[1]]);
  await api(request, tutor, 'POST', `requests/${competing.body.id}/accept`, {});
  const confirmed = await booked(competing.body.id);
  await api(request, tutor, 'POST', `requests/${multi.body.id}/accept`, {}, 409);
  expect(await booked(multi.body.id)).toEqual([]);
  expect(await state(slots[0].id)).toBe('available');
  expect(await booked(competing.body.id)).toEqual(confirmed);
});

test('wrong passwords, expired and revoked real sessions reject access', async ({ request }) => {
  const { ctx, accounts, admin } = await fixtures();
  const user = account(accounts, 'learner03@example.test');
  const wrong = await fetch(`${ctx.authUrl}/token?grant_type=password`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'Intentionally-Wrong-Synthetic-Password!42' }) });
  expect(wrong.status).toBe(400);
  const expired = await realLogin(ctx, user);
  const claims = JSON.parse(Buffer.from(expired.token.split('.')[1], 'base64url').toString());
  expect(claims.sub).toBe(user.authUserId);
  const expiry = await admin.query("UPDATE auth.sessions SET not_after=now()-interval '1 minute' WHERE id=$1 AND user_id=$2 RETURNING not_after", [claims.session_id, claims.sub]);
  expect(expiry.rowCount).toBe(1);
  expect(expiry.rows[0].not_after.getTime()).toBeLessThan(Date.now());
  await api(request, expired, 'GET', 'users/me/profile', undefined, 401);
  const revoked = await realLogin(ctx, account(accounts, 'learner04@example.test'));
  await api(request, revoked, 'POST', 'auth/logout', undefined, 204);
  await api(request, revoked, 'GET', 'users/me/profile', undefined, 401);
});

test('browser cookies require CSRF; refresh preserves real session; cross-site is denied', async ({ page }) => {
  const { accounts, runtime } = await fixtures();
  const user = account(accounts, 'learner01@example.test');
  await browserLogin(page, user, '/learner/wallet');
  const before = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [user.userId])).rows;
  const origin = new URL(page.url()).origin;
  await api(page.request, null, 'PATCH', 'learners/me/profile', { displayName: 'FORBIDDEN SYNTHETIC CHANGE' }, 403, { Origin: origin });
  const csrf = await api(page.request, null, 'GET', 'auth/csrf/session');
  await api(page.request, null, 'PATCH', 'learners/me/profile', { displayName: 'FORBIDDEN SYNTHETIC CHANGE' }, 403,
    { Origin: 'https://attacker.example.test', 'X-CSRF-Token': csrf.body.csrfToken, 'Sec-Fetch-Site': 'cross-site' });
  expect((await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [user.userId])).rows).toEqual(before);
  await api(page.request, null, 'POST', 'auth/refresh', undefined, 403, { Origin: origin, 'X-CSRF-Token': csrf.body.csrfToken });
  const anonymous = await api(page.request, null, 'GET', 'auth/csrf');
  await api(page.request, null, 'POST', 'auth/refresh', undefined, 200, { Origin: origin, 'X-CSRF-Token': anonymous.body.csrfToken });
  await api(page.request, null, 'GET', 'wallet/me');
  await page.reload();
  await expect(page.locator('main')).toContainText('30.000.000');
});

test('Tutor detail hydration from Learner map has no runtime exception', async ({ page }) => {
  const { accounts } = await fixtures();
  const user = account(accounts, 'learner01@example.test');
  const tutor = account(accounts, 'tutor01@example.test');
  await browserLogin(page, user, '/learner/map');
  const { runtime } = await fixtures();
  const tutorName = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [tutor.userId])).rows[0].display_name;
  await auditRoutes(page, 'learner', [{ path: `/tutors/${tutor.tutorId}`, heading: tutorName }]);
});
