# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: local-api-integration.spec.js >> real browser Tutor profile edit reaches PostgreSQL and survives reload
- Location: tests\e2e\local-api-integration.spec.js:90:1

# Error details

```
Error: expect(locator).toHaveValue(expected) failed

Locator: locator('#tutor-bio-textarea')
Expected: "LOCAL E2E synthetic profile ad5e5e77-e6c6-4048-ac4a-ccc08e015b9c"
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toHaveValue" locator('#tutor-bio-textarea') with timeout 5000ms
  - waiting for locator('#tutor-bio-textarea')

```

```yaml
- status: Đang tải dữ liệu API…
```

# Test source

```ts
  9   |   const { accounts, runtime } = await fixtures();
  10  |   const user = account(accounts, 'learner01@example.test');
  11  |   await page.addInitScript(userId => localStorage.setItem('tnm.demo.domain.v1', JSON.stringify({
  12  |     wallets: { [userId]: { availableBalance: 999999999, escrowBalance: 123456 } }, profiles: [{ id: 'poison', name: 'POISON DEMO TUTOR' }],
  13  |     requests: [], lessons: [], classPosts: [],
  14  |   })), user.userId);
  15  |   await browserLogin(page, user, '/learner/wallet');
  16  |   await expect(page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
  17  |   await expect(page.locator('main')).toContainText('30.000.000');
  18  |   await expect(page.locator('main')).not.toContainText('999.999.999');
  19  |   const wallet = await api(page.request, null, 'GET', 'wallet/me');
  20  |   const database = (await runtime.query(`SELECT financial_account_id,balance_minor::text AS balance_minor
  21  |     FROM public.financial_account_balances WHERE owner_user_id=$1 AND account_type='user_available'`, [user.userId])).rows;
  22  |   expect(wallet.body.data[0].financial_account_id).toBe(database[0].financial_account_id);
  23  |   expect(wallet.body.data[0].balance_minor).toBe('30000000');
  24  |   await page.reload();
  25  |   await expect(page.locator('main')).toContainText('30.000.000');
  26  |   expect((await api(page.request, null, 'GET', 'users/me/profile')).response.status()).toBe(200);
  27  |   const cookies = await page.context().cookies();
  28  |   expect(cookies.some(row => row.httpOnly)).toBe(true);
  29  |   const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  30  |   expect(stored).not.toContain('access_token');
  31  |   expect(stored).not.toContain(user.password);
  32  |   await page.goto('/learner/post-class');
  33  |   await page.waitForLoadState('networkidle');
  34  |   const subject = (await runtime.query('SELECT name FROM public.disciplines WHERE is_active=true ORDER BY sort_order,name LIMIT 1')).rows[0].name;
  35  |   const goal = `LOCAL UI POST CLASS ${randomUUID()}`;
  36  |   await page.locator('#class-subject').fill(subject);
  37  |   await page.locator('#class-grade').selectOption({ index: 0 });
  38  |   await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  39  |   const future = (await runtime.query("SELECT to_char(now()+interval '400 days','YYYY-MM-DD') AS day")).rows[0].day;
  40  |   await page.locator('#post-session-date').fill(future);
  41  |   await page.locator('#post-session-time').fill('18:30');
  42  |   await page.locator('#post-session-duration').selectOption('45');
  43  |   await page.getByRole('button', { name: 'Thêm buổi học', exact: true }).click();
  44  |   await page.locator('#class-budget').fill('175000');
  45  |   await page.locator('#class-goal').fill(goal);
  46  |   await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  47  |   const confirmation = page.getByRole('dialog', { name: 'Kiểm tra thông tin trước khi đăng tin' });
  48  |   await confirmation.getByRole('checkbox').check();
  49  |   const createdResponse = page.waitForResponse(response => response.url().endsWith('/api/classes') && response.request().method() === 'POST');
  50  |   await confirmation.getByRole('button', { name: 'Xác nhận & Đăng tin ngay', exact: true }).click();
  51  |   const receipt = await createdResponse;
  52  |   const created = await browserMutation(receipt, user, 201), submitted = receipt.request().postDataJSON();
  53  |   const savedClass = (await runtime.query(`SELECT c.learner_id,c.learning_goal,p.fee_per_session_minor::text AS fee,s.starts_at,s.ends_at
  54  |     FROM public.class_posts c JOIN public.class_listing_prices p ON p.class_post_id=c.id
  55  |     JOIN public.class_post_schedule_slots s ON s.class_post_id=c.id WHERE c.id=$1`, [created.id])).rows;
  56  |   expect(savedClass).toHaveLength(1);
  57  |   expect(savedClass[0].learner_id).toBe(user.userId);
  58  |   expect(savedClass[0].learning_goal).toBe(goal);
  59  |   expect(savedClass[0].fee).toBe('175000');
  60  |   expect(savedClass[0].starts_at.toISOString()).toBe(submitted.slots[0].startsAt);
  61  |   expect(savedClass[0].ends_at.toISOString()).toBe(submitted.slots[0].endsAt);
  62  |   await expect(page).toHaveURL(new RegExp(`/learner/classes/${created.id}$`));
  63  |   await page.reload();
  64  |   await expect(page.locator('main')).toContainText(goal);
  65  |   const thread = (await runtime.query('SELECT conversation_id FROM public.conversation_participants WHERE user_id=$1 ORDER BY conversation_id LIMIT 1', [user.userId])).rows[0];
  66  |   expect(thread).toBeTruthy();
  67  |   await page.setViewportSize({ width: 1440, height: 900 });
  68  |   await page.goto(`/messages?thread=${thread.conversation_id}`);
  69  |   const message = `LOCAL UI MESSAGE ${randomUUID()}`;
  70  |   await page.getByLabel('Nội dung tin nhắn', { exact: true }).fill(message);
  71  |   const messageResponse = page.waitForResponse(response => response.url().endsWith(`/api/conversations/${thread.conversation_id}/messages`) && response.request().method() === 'POST');
  72  |   await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  73  |   await browserMutation(await messageResponse, user, 201);
  74  |   expect((await runtime.query('SELECT id FROM public.messages WHERE conversation_id=$1 AND sender_id=$2 AND body=$3', [thread.conversation_id, user.userId, message])).rowCount).toBe(1);
  75  |   await page.reload();
  76  |   await expect(page.getByText(message, { exact: true }).last()).toBeVisible();
  77  |   const ownClass = (await runtime.query(`SELECT c.id,d.name AS subject,string_agg(e.name,', ' ORDER BY e.name) AS grade
  78  |     FROM public.class_posts c JOIN public.disciplines d ON d.id=c.discipline_id
  79  |     JOIN public.class_post_education_levels m ON m.class_post_id=c.id JOIN public.education_levels e ON e.id=m.education_level_id
  80  |     WHERE c.learner_id=$1 GROUP BY c.id,d.name ORDER BY c.id LIMIT 1`, [user.userId])).rows[0];
  81  |   const ownRequest = (await runtime.query('SELECT id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id LIMIT 1', [user.userId])).rows[0];
  82  |   const tutor = account(accounts, 'tutor01@example.test');
  83  |   const tutorName = (await runtime.query('SELECT display_name FROM public.users WHERE id=$1', [tutor.userId])).rows[0].display_name;
  84  |   await auditRoutes(page, 'learner', ['/learner/dashboard', '/learner/search', '/learner/map', { path: `/tutors/${tutor.tutorId}`, heading: tutorName },
  85  |     '/learner/post-class', '/learner/my-classes', { path: `/learner/classes/${ownClass.id}`, heading: `${ownClass.subject} – ${ownClass.grade}` }, '/requests',
  86  |     { path: `/requests/${ownRequest.id}`, heading: 'Chi tiết yêu cầu học' },
  87  |     { path: `/requests/new?tutor=${tutor.tutorId}`, heading: tutorName, expectedPath: `/tutors/${tutor.tutorId}` }, '/learner/schedule', '/learner/wallet', '/messages']);
  88  | });
  89  | 
  90  | test('real browser Tutor profile edit reaches PostgreSQL and survives reload', async ({ page }) => {
  91  |   test.setTimeout(180_000);
  92  |   const { accounts, runtime } = await fixtures();
  93  |   const user = account(accounts, 'tutor01@example.test');
  94  |   const original = (await runtime.query('SELECT bio FROM public.tutor_profiles WHERE id=$1', [user.tutorId])).rows[0].bio;
  95  |   const updated = `LOCAL E2E synthetic profile ${randomUUID()}`;
  96  |   await browserLogin(page, user, '/tutor/profile');
  97  |   const editTab = page.getByRole('button', { name: /Chỉnh sửa hồ sơ/i });
  98  |   if (await editTab.isVisible()) await editTab.click();
  99  |   await page.locator('#tutor-bio-textarea').fill(updated);
  100 |   try {
  101 |     const mutation = page.waitForResponse(response => response.url().endsWith('/api/tutors/me/profile') && response.request().method() === 'PATCH');
  102 |     await page.getByRole('button', { name: /Lưu hồ sơ/ }).click();
  103 |     const response = await mutation;
  104 |     await browserMutation(response, user, 200);
  105 |     expect(response.request().postDataJSON().bio).toBe(updated);
  106 |     expect((await runtime.query('SELECT bio FROM public.tutor_profiles WHERE id=$1', [user.tutorId])).rows[0].bio).toBe(updated);
  107 |     await page.reload();
  108 |     if (await editTab.isVisible()) await editTab.click();
> 109 |     await expect(page.locator('#tutor-bio-textarea')).toHaveValue(updated);
      |                                                       ^ Error: expect(locator).toHaveValue(expected) failed
  110 |   } finally {
  111 |     const csrf = await api(page.request, null, 'GET', 'auth/csrf/session');
  112 |     await api(page.request, null, 'PATCH', 'tutors/me/profile', { bio: original ?? '' }, 200,
  113 |       { Origin: new URL(page.url()).origin, 'X-CSRF-Token': csrf.body.csrfToken });
  114 |   }
  115 |   const candidate = (await runtime.query(`WITH candidates AS (
  116 |     SELECT generate_series((date_trunc('week',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '13 days 6 hours 5 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh',
  117 |       (date_trunc('week',now() AT TIME ZONE 'Asia/Ho_Chi_Minh')+interval '13 days 21 hours 40 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh',interval '23 minutes') AS starts_at)
  118 |     SELECT c.starts_at,c.starts_at+interval '17 minutes' AS ends_at FROM candidates c WHERE
  119 |       NOT EXISTS (SELECT 1 FROM public.tutor_availability_slots s WHERE s.tutor_id=$1 AND s.status='available' AND s.starts_at<c.starts_at+interval '17 minutes' AND s.ends_at>c.starts_at)
  120 |       AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.tutor_id=$1 AND l.status<>'cancelled' AND l.starts_at<c.starts_at+interval '17 minutes' AND l.ends_at>c.starts_at)
  121 |     ORDER BY c.starts_at LIMIT 1`, [user.tutorId])).rows[0];
  122 |   expect(candidate).toBeTruthy();
  123 |   const clock = value => value.toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  124 |   await page.goto('/tutor/timetable');
  125 |   await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  126 |   await page.waitForLoadState('networkidle');
  127 |   await page.getByRole('button', { name: 'Thêm lịch rảnh CN', exact: true }).click();
  128 |   const availabilityDialog = page.getByRole('dialog', { name: 'Thêm lịch rảnh' });
  129 |   await availabilityDialog.getByLabel('Giờ bắt đầu theo định dạng 24 giờ').fill(clock(candidate.starts_at));
  130 |   await availabilityDialog.getByLabel('Giờ kết thúc theo định dạng 24 giờ').fill(clock(candidate.ends_at));
  131 |   await availabilityDialog.getByRole('button', { name: 'Thêm vào lịch nháp', exact: true }).click();
  132 |   const availabilityResponse = page.waitForResponse(response => response.url().endsWith('/api/tutors/me/availability') && response.request().method() === 'PUT');
  133 |   await page.getByRole('button', { name: 'Lưu lịch', exact: true }).click();
  134 |   await browserMutation(await availabilityResponse, user, 200);
  135 |   expect((await runtime.query("SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 AND status='available' AND starts_at=$2 AND ends_at=$3", [user.tutorId, candidate.starts_at, candidate.ends_at])).rowCount).toBe(1);
  136 |   await page.reload();
  137 |   await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  138 |   await page.waitForLoadState('networkidle');
  139 |   const day = candidate.starts_at.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  140 |   await expect(page.getByRole('button', { name: new RegExp(`Lịch rảnh ${day} ${clock(candidate.starts_at)}–${clock(candidate.ends_at)}`) }).first()).toBeVisible();
  141 |   const ownRequest = (await runtime.query('SELECT id FROM public.tutoring_requests WHERE tutor_id=$1 ORDER BY id LIMIT 1', [user.tutorId])).rows[0];
  142 |   const ownLesson = (await runtime.query(`SELECT l.id,coalesce(s.name,d.name,l.learning_title_snapshot) AS subject
  143 |     FROM public.lessons l LEFT JOIN public.subjects s ON s.id=l.subject_id LEFT JOIN public.disciplines d ON d.id=l.discipline_id
  144 |     WHERE l.tutor_id=$1 ORDER BY l.id LIMIT 1`, [user.tutorId])).rows[0];
  145 |   await auditRoutes(page, 'tutor', ['/tutor/dashboard', '/tutor/find-students', '/tutor/classes', { path: `/tutor/classes/${ownLesson.id}`, heading: ownLesson.subject },
  146 |     '/tutor/profile', '/tutor/profile?view=preview', '/tutor/requests', { path: `/tutor/requests/${ownRequest.id}`, heading: 'Chi tiết yêu cầu' }, '/tutor/timetable',
  147 |     '/tutor/wallet', '/tutor/income', '/messages']);
  148 | });
  149 | 
  150 | test('all 40 real Auth identities: 34 own wallets and six restricted accounts', async ({ request }) => {
  151 |   const { ctx, accounts, runtime } = await fixtures();
  152 |   const seen = new Set();
  153 |   for (const user of accounts) {
  154 |     const actor = await realLogin(ctx, user);
  155 |     const result = await api(request, actor, 'GET', 'wallet/me', undefined, user.status === 'active' ? 200 : 403);
  156 |     if (user.status === 'active') {
  157 |       expect(result.body.data).toHaveLength(1);
  158 |       expect(result.body.data[0].balance_minor).toBe('30000000');
  159 |       expect(seen.has(result.body.data[0].financial_account_id)).toBe(false);
  160 |       seen.add(result.body.data[0].financial_account_id);
  161 |       const own = (await runtime.query('SELECT owner_user_id FROM public.financial_accounts WHERE id=$1', [result.body.data[0].financial_account_id])).rows[0];
  162 |       expect(own.owner_user_id).toBe(user.userId);
  163 |     }
  164 |   }
  165 |   expect(seen.size).toBe(34);
  166 | });
  167 | 
  168 | test('unverified discovery, publish/apply guards and forged identities preserve DB state', async ({ request }) => {
  169 |   const { ctx, accounts, runtime } = await fixtures();
  170 |   const unverified = await realLogin(ctx, account(accounts, 'learner08@example.test'));
  171 |   const tutor = account(accounts, 'tutor01@example.test');
  172 |   await api(request, unverified, 'GET', 'tutors');
  173 |   await api(request, unverified, 'GET', `tutors/${tutor.tutorId}`, undefined, 403);
  174 |   const from = new Date().toISOString(), to = new Date(Date.now() + 86400000).toISOString();
  175 |   await api(request, unverified, 'GET', `tutors/${tutor.tutorId}/availability?from=${from}&to=${to}`, undefined, 403);
  176 |   const snapshot = (await runtime.query('SELECT role,status,identity_verification_status FROM public.users WHERE id=$1', [unverified.userId])).rows;
  177 |   await api(request, unverified, 'PATCH', 'learners/me/profile', { role: 'admin', identity_verification_status: 'verified' }, 400);
  178 |   await api(request, unverified, 'POST', 'identity/verification/start', { operationId: randomUUID(), nfc: true, liveness: true, cccd: 'SYNTHETIC-NOT-A-DOCUMENT' }, 400);
  179 |   expect((await runtime.query('SELECT role,status,identity_verification_status FROM public.users WHERE id=$1', [unverified.userId])).rows).toEqual(snapshot);
  180 |   const post = (await runtime.query("SELECT id FROM public.class_posts WHERE status='open' AND moderation_status='approved' ORDER BY id LIMIT 1")).rows[0];
  181 |   expect(post).toBeTruthy();
  182 |   for (const email of ['tutor08@example.test', 'tutor13@example.test']) {
  183 |     const actor = await realLogin(ctx, account(accounts, email));
  184 |     const draft = (await runtime.query("SELECT id,status FROM public.tutor_offerings WHERE tutor_id=$1 AND status='draft' ORDER BY id LIMIT 1", [actor.tutorId])).rows[0];
  185 |     expect(draft).toBeTruthy();
  186 |     const applications = (await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows;
  187 |     const expected = actor.kyc === 'verified' ? 409 : 403;
  188 |     await api(request, actor, 'POST', `tutors/me/offerings/${draft.id}/publish`, {}, expected);
  189 |     await api(request, actor, 'POST', `classes/${post.id}/applications`, { operationId: randomUUID(), offeringId: draft.id }, expected);
  190 |     expect((await runtime.query('SELECT status FROM public.tutor_offerings WHERE id=$1', [draft.id])).rows[0].status).toBe('draft');
  191 |     expect((await runtime.query('SELECT id,status FROM public.class_applications WHERE tutor_id=$1 ORDER BY id', [actor.tutorId])).rows).toEqual(applications);
  192 |   }
  193 | });
  194 | 
  195 | test('wallet/request/lesson IDOR and financial mutation routes are denied', async ({ request }) => {
  196 |   const { ctx, accounts, runtime } = await fixtures();
  197 |   const learner = await realLogin(ctx, account(accounts, 'learner02@example.test'));
  198 |   const tutor = await realLogin(ctx, account(accounts, 'tutor02@example.test'));
  199 |   const owner = account(accounts, 'learner01@example.test');
  200 |   const before = (await runtime.query('SELECT id,status,tutor_id FROM public.tutoring_requests WHERE learner_id=$1 ORDER BY id', [owner.userId])).rows;
  201 |   const privateRequest = before.find(row => row.tutor_id !== tutor.tutorId);
  202 |   expect(privateRequest).toBeTruthy();
  203 |   await api(request, learner, 'GET', `requests/${privateRequest.id}`, undefined, 404);
  204 |   await api(request, tutor, 'POST', `requests/${privateRequest.id}/accept`, {}, 404);
  205 |   await api(request, learner, 'GET', `wallet/me?userId=${owner.userId}`, undefined, 400);
  206 |   await api(request, learner, 'POST', 'wallet/deposit', { amount: '30000000' }, 404);
  207 |   await api(request, learner, 'POST', 'payments/webhook', { status: 'paid' }, 404);
  208 |   await api(request, tutor, 'POST', 'wallet/payout', { amount: '1' }, 404);
  209 |   const lesson = (await runtime.query(`SELECT l.id FROM public.lessons l WHERE l.learner_id=$1 AND l.tutor_id<>$2 ORDER BY l.id LIMIT 1`, [owner.userId, tutor.tutorId])).rows[0];
```