import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { hashAccountPassword } from '../../../api/dist/auth/account-password.js';
import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';

let live;
let seedNumber = 0;
const password = `TnmV4-${randomBytes(12).toString('hex')}`;

async function seedRoles(db) {
  const uid = randomUUID();
  const email = `${uid}@example.test`;
  const phone = `12025550${200 + seedNumber++}`;
  await db.query(`INSERT INTO auth.users (id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES ($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, phone]);
  await db.query('INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES ($1,$2)',
    [uid, await hashAccountPassword(password)]);
  const accounts = {};
  for (const role of ['learner', 'tutor']) {
    const accountId = randomUUID();
    accounts[role] = accountId;
    const username = `s1_${accountId.replaceAll('-', '').slice(0, 20)}`;
    accounts.username ??= username;
    await db.query(`INSERT INTO public.users (id,auth_user_id,role,username,full_name,display_name)
      VALUES ($1,$2,$3,$4,$5,$5)`, [accountId, uid, role, username, `S1 ${role} fixture`]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id) VALUES ($1)', [accountId]);
    const primaryFingerprint = createHash('sha256').update(email).digest('hex');
    await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint)
      VALUES ($1,'email_password',$2)`, [accountId, primaryFingerprint]);
  }
  await db.query('INSERT INTO public.learner_profiles(user_id) VALUES ($1)', [accounts.learner]);
  await db.query('INSERT INTO public.tutor_profiles(user_id) VALUES ($1)', [accounts.tutor]);
  return accounts;
}

async function signIn(page, username, role, secret = password) {
  page.setDefaultTimeout(12_000);
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(username);
  await page.getByLabel('Mật khẩu *', { exact: true }).fill(secret);
  const login = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/login');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const response = await login;
  const proof = await response.json();
  expect({ status: response.status(), result: proof.state ?? proof.code }).toEqual({ status: 200, result: 'account_selection_required' });
  expect(proof.accounts.map(({ role, selectable }) => ({ role, selectable }))).toContainEqual({ role, selectable: true });
  await page.getByTestId(`role-card-${role}`).click();
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(url => url.pathname === (role === 'learner' ? '/learner/search' : '/tutor/dashboard'));
  return whoAmI(page);
}

async function whoAmI(page) {
  const result = await page.request.get('/api/auth/me');
  expect(result.status()).toBe(200);
  return result.json();
}

function pinned(context) {
  return { 'X-Account-Id': context.accountId, 'X-Account-Context': context.context };
}

async function post(page, url, data, context) {
  const headers = { ...pinned(context), Origin: live.origin };
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  return page.request.post(url, { headers: { ...headers, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data });
}

async function desktop(browser, contexts) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 } });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  return context;
}

async function seedVerifiedRole(db, accountId, fingerprint) {
  await db.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,
    document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,
    sha256,verification_status,verification_method,verified_at)
    VALUES($1,'identity_card',$2,$3,$4,1,'S1 Fixture Adult','1990-05-20','image/png',1,$5,'verified','provider',now())`,
  [accountId, `synthetic/s1-live/${randomUUID()}`, Buffer.from('synthetic-fixture'), fingerprint,
    createHash('sha256').update(fingerprint).digest('hex')]);
}

async function seedEligibleRoles(db, accountPairs) {
  await db.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
    SELECT role,kind,'s1-role-resources',now(),'S1 role fixture',encode(sha256(convert_to('S1 role fixture','UTF8')),'hex'),ARRAY['s1-test-fixture']
    FROM unnest(ARRAY['learner','tutor']) role CROSS JOIN unnest(ARRAY['terms_and_policy','role_commitment']) kind`);
  for (const roles of accountPairs) {
    const fingerprint = randomBytes(32);
    for (const role of ['learner', 'tutor']) {
      await seedVerifiedRole(db, roles[role], fingerprint);
      await db.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
        session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
        SELECT u.id,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),g.method,g.id,s.credential_revision,g.revision,gen_random_uuid()
        FROM public.users u JOIN tnm_private.role_policy_documents d ON d.role=u.role AND d.version='s1-role-resources'
        JOIN tnm_private.account_login_grants g ON g.account_id=u.id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
        WHERE u.id=$1`, [roles[role]]);
    }
    await db.query(`INSERT INTO tnm_private.learner_student_profiles
      (account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
      VALUES($1,'S1 Fixture Adult','adult','not_enrolled',true,true)`, [roles.learner]);
    await db.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      SELECT id,'other','Synthetic occupation','Synthetic workplace' FROM public.tutor_profiles WHERE user_id=$1`, [roles.tutor]);
  }
}

async function seedRoleResources(db, accounts, peer) {
  await seedEligibleRoles(db, [accounts, peer]);
  const discId = randomUUID();
  await db.query(`INSERT INTO public.disciplines(id,name,slug,level_scheme) VALUES ($1,'S1 Fixture Subject',$2,'none')`,
    [discId, `s1-${discId}`]);
  const fixtures = {};
  for (const [role, learner, tutor] of [['learner', accounts.learner, peer.tutor], ['tutor', peer.learner, accounts.tutor]]) {
    const walletId = randomUUID();
    const requestId = randomUUID();
    const offeringId = randomUUID();
    const { rows: [tutorProfile] } = await db.query('SELECT id FROM public.tutor_profiles WHERE user_id=$1', [tutor]);
    await db.query(`INSERT INTO public.financial_accounts(id,owner_user_id,account_type,currency) VALUES($1,$2,'user_available','VND')`,
      [walletId, accounts[role]]);
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes)
      VALUES ($1,$2,$3,'S1 Fixture Offering',45)`, [offeringId, tutorProfile.id, discId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,230000)', [offeringId]);
    await db.query(`INSERT INTO public.tutoring_requests(id,learner_id,tutor_id,source_type,goal,fee_per_session_minor,discipline_id,offering_id)
      VALUES($1,$2,$3,'direct',$4,230000,$5,$6)`, [requestId, learner, tutorProfile.id, `S1 ${role} fixture`, discId, offeringId]);
    fixtures[role] = { walletId, requestId };
  }
  return fixtures;
}

async function verifyRoleResources(page, context, resources) {
  const headers = pinned(context);
  const wallet = await page.request.get('/api/wallet/me', { headers });
  const requests = await page.request.get('/api/requests', { headers });
  expect(wallet.status()).toBe(200);
  expect(requests.status()).toBe(200);
  expect((await wallet.json()).data.map(item => item.financial_account_id)).toEqual([resources.walletId]);
  expect((await requests.json()).data.map(item => item.id)).toEqual([resources.requestId]);
}

test.beforeAll(async () => { live = await startLiveBackend(startPortableAuthProfile); });
test.afterAll(async () => { await live?.stop(); });

async function freshLoginWindow() {
  const previous = live;
  live = undefined;
  await previous.stop();
  live = await startLiveBackend(startPortableAuthProfile);
}

test('TE-E02-01 pins two tabs to the selected role and rejects writes from the previous context', async ({ browser }) => {
  const contexts = [];
  try {
    const db = live.profile.operator;
    const accounts = await seedRoles(db);
    const resources = await seedRoleResources(db, accounts, await seedRoles(db));
    const context = await desktop(browser, contexts);
    const primary = await context.newPage();
    const learner = await signIn(primary, accounts.username, 'learner');
    expect(learner.user.id).toBe(accounts.learner);
    await verifyRoleResources(primary, learner.context, resources.learner);
    const staleTab = await context.newPage();
    await staleTab.addInitScript(() => window.addEventListener('tnm:context-stale', () => sessionStorage.setItem('s1-test-stale', 'true')));
    const learnerWallet = staleTab.waitForResponse(reply => new URL(reply.url()).pathname === '/api/wallet/me');
    await staleTab.goto('/learner/wallet');
    expect((await learnerWallet).request().headers()).toMatchObject({ 'x-account-id': accounts.learner });
    const learnerNotice = randomUUID();
    await db.query(`INSERT INTO public.notifications(id,recipient_id,type,title,body)
      VALUES ($1,$2,'lesson','Synthetic learner notification','S1')`, [learnerNotice, accounts.learner]);
    const oldCsrf = await staleTab.request.get('/api/auth/csrf/session', { headers: pinned(learner.context) });
    const oldToken = (await oldCsrf.json()).csrfToken;

    await primary.goto('/account/security');
    await primary.getByLabel('Tài khoản có grant tương ứng').selectOption({ label: 'Gia sư' });
    await primary.getByLabel('Mật khẩu TutorNearMe (nếu đăng nhập bằng mật khẩu)').fill(password);
    const switched = primary.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/account/switch');
    await primary.getByRole('button', { name: 'Xác thực và chuyển' }).click();
    expect((await switched).status()).toBe(200);
    const tutor = await whoAmI(primary);
    expect(tutor.user.id).toBe(accounts.tutor);
    expect(tutor.context.context).not.toBe(learner.context.context);
    await expect.poll(() => staleTab.evaluate(() => sessionStorage.getItem('s1-test-stale'))).toBe('true');

    const denied = await staleTab.request.patch(`/api/notifications/${learnerNotice}/read`, { data: {},
      headers: { ...pinned(learner.context), Origin: live.origin, 'X-CSRF-Token': oldToken } });
    expect(denied.status()).toBe(409);
    expect((await denied.json()).code).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');
    expect((await db.query('SELECT read_at FROM public.notifications WHERE id=$1', [learnerNotice])).rows).toEqual([{ read_at: null }]);
    await verifyRoleResources(primary, tutor.context, resources.tutor);
  } finally { for (const context of contexts) await context.close(); }
});

test('TE-E02-02 replays five expired reads after one real refresh and rejects missing CSRF', async ({ browser }) => {
  const contexts = [];
  try {
    const accounts = await seedRoles(live.profile.operator);
    const context = await desktop(browser, contexts);
    const page = await context.newPage();
    const learner = await signIn(page, accounts.username, 'learner');
    const denied = await page.request.post('/api/auth/refresh', {
      headers: { ...pinned(learner.context), Origin: live.origin }, data: { operationId: randomUUID() },
    });
    expect(denied.status()).toBe(403);
    const modules = new Map(await Promise.all(['client.js', 'session-context.js', 'mode.js'].map(async name =>
      [name, await readFile(new URL(`../../src/api/${name}`, import.meta.url), 'utf8')])));
    await context.route('**/__s1_session__/*', route => {
      const module = modules.get(new URL(route.request().url()).pathname.split('/').at(-1));
      return route.fulfill(module ? { contentType: 'text/javascript', body: module } : { contentType: 'text/html', body: '<title>S1 session test</title>' });
    });
    await page.goto('/__s1_session__/index.html');
    await context.clearCookies({ name: 'tnm_access_dev' });
    const expired = Promise.withResolvers();
    const reads = [];
    const refresh = [];
    await page.route('**/api/auth/restrictions', async route => {
      const response = await route.fetch();
      reads.push(response.status());
      if (reads.length === 5) expired.resolve();
      await expired.promise;
      await route.fulfill({ response });
    });
    page.on('response', reply => {
      if (new URL(reply.url()).pathname === '/api/auth/refresh') refresh.push(reply.status());
    });
    const results = await page.evaluate(async accountContext => {
      const { adoptAccountContext, apiClient } = await import('/__s1_session__/client.js');
      adoptAccountContext(accountContext);
      return Promise.all(Array.from({ length: 5 }, () => apiClient('/api/auth/restrictions')));
    }, learner.context);
    expect(reads).toEqual([...Array(5).fill(401), ...Array(5).fill(200)]);
    expect(refresh).toEqual([200]);
    expect(results.every(result => result.ok)).toBe(true);
    expect((await whoAmI(page)).context).toEqual(learner.context);
  } finally { for (const context of contexts) await context.close(); }
});

test('TE-E02-03 reconnects SSE after offline delivery and keeps a single unread entry', async ({ browser }, testInfo) => {
  await freshLoginWindow();
  const contexts = [];
  const trace = [];
  try {
    const db = live.profile.operator;
    const accounts = await seedRoles(db);
    const reporters = [await seedRoles(db), await seedRoles(db)];
    await seedEligibleRoles(db, [accounts, ...reporters]);
    const subject = randomUUID();
    const postId = randomUUID();
    await db.query(`INSERT INTO public.disciplines(id,name,slug,level_scheme) VALUES($1,'Môn học tổng hợp',$2,'none')`, [subject, `s1-${subject}`]);
    await db.query(`INSERT INTO public.class_posts(id,learner_id,discipline_id,title,format,learning_goal,budget_mode,
      budget_min_minor,budget_max_minor,session_minutes,moderation_status,expires_at)
      VALUES($1,$2,$3,'Tin lớp tổng hợp','online','Mục tiêu kiểm thử','fixed',230000,230000,45,'approved',now()+interval '40 hours')`,
    [postId, accounts.learner, subject]);
    const reportPath = `/api/classes/${postId}/reports`;
    const report = async (actor, expected) => {
      const reporter = await (await desktop(browser, contexts)).newPage();
      const principal = await signIn(reporter, actor.username, 'tutor');
      expect(principal.accessScope).toBe('business');
      const response = await post(reporter, reportPath, { expectedRevision: '1', operationId: randomUUID() }, principal.context);
      const result = await response.json();
      const diagnostic = { path: '/api/classes/:id/reports', role: 'tutor', status: response.status(), state: result.state };
      if (!response.ok()) {
        const { rows: [state] } = await db.query(`SELECT u.status='active' AS active,
          u.identity_verification_status='verified' AS verified,
          tnm_private.auth_v5_session_access_scope(c.session_id)='business' AS business
          FROM public.users u
          LEFT JOIN tnm_private.account_session_contexts c ON c.account_id=u.id AND c.context_id=$2::uuid
          WHERE u.id=$1::uuid`, [principal.user.id, principal.context.context]);
        Object.assign(diagnostic, { code: result.code, account: state, csrfRejected: result.message === 'Invalid CSRF token' });
      }
      trace.push(diagnostic);
      expect(response.status(), `Tutor report produces ${expected} (${JSON.stringify(diagnostic)})`).toBe(200);
      expect(result.state).toBe(expected);
    };
    await report(reporters[0], 'queued');
    const context = await desktop(browser, contexts);
    const page = await context.newPage();
    await page.addInitScript(() => {
      for (const event of ['offline', 'online']) {
        window.addEventListener(event, () => sessionStorage.setItem('s1-network-state', event));
      }
    });
    page.on('response', reply => {
      const path = new URL(reply.url()).pathname;
      if (['/api/auth/realtime', '/api/notifications'].includes(path)) trace.push({ path, status: reply.status() });
    });
    page.on('requestfailed', request => {
      const path = new URL(request.url()).pathname;
      if (['/api/auth/realtime', '/api/notifications'].includes(path)) trace.push({ path, status: request.failure()?.errorText });
    });
    const stream = reply => new URL(reply.url()).pathname === '/api/auth/realtime' && reply.status() === 200;
    const connected = page.waitForResponse(stream);
    const initialList = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/notifications' && reply.status() === 200);
    await signIn(page, accounts.username, 'learner');
    await connected;
    expect((await (await initialList).json()).data).toEqual([]);
    const bell = page.getByRole('button', { name: 'Thông báo', exact: true }).filter({ visible: true });
    await expect(bell).toBeVisible();
    const badge = bell.locator('.u408-notif-badge');
    await expect(badge).toHaveCount(0);
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('s1-network-state'))).toBe('offline');
    await report(reporters[1], 'hidden');
    const { rows: [notice] } = await db.query(`SELECT id,title FROM public.notifications
      WHERE recipient_id=$1 AND type='class_post_report_review'`, [accounts.learner]);
    expect(notice?.title).toBe('Bài đăng tạm ẩn để rà soát');
    await db.query(`INSERT INTO public.notifications(id,recipient_id,type,title,body)
      VALUES ($1,$2,'lesson','Thông báo riêng của gia sư','S1')`, [randomUUID(), accounts.tutor]);
    await expect(badge).toHaveCount(0);
    const reconnected = page.waitForResponse(stream, { timeout: 20_000 });
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('s1-network-state'))).toBe('online');
    await reconnected;
    await expect(badge).toHaveText('1', { timeout: 12_000 });
    await bell.click();
    const panel = page.getByRole('region', { name: 'Thông báo của bạn' }).filter({ visible: true });
    const entry = panel.getByRole('button', { name: new RegExp(notice.title) });
    await expect(entry).toHaveCount(1);
    await expect(panel.getByText('Thông báo riêng của gia sư')).toHaveCount(0);
    await entry.click();
    await expect(badge).toHaveCount(0);
    await expect.poll(async () => (await db.query('SELECT read_at IS NOT NULL AS read FROM public.notifications WHERE id=$1', [notice.id])).rows).toEqual([{ read: true }]);
  } finally {
    await testInfo.attach('notification-transport', { contentType: 'application/json', body: JSON.stringify(trace) });
    for (const context of contexts) await context.close();
  }
});

test('T-API-100-WEB-LIVE and T-API-151-WEB-LIVE deliver an Admin notification stored in PostgreSQL', async ({ browser }) => {
  const contexts = [];
  try {
    const db = live.profile.operator;
    const uid = randomUUID();
    const id = randomUUID();
    const email = `${uid}@example.test`;
    const phone = `12025550${200 + seedNumber++}`;
    const fingerprint = createHash('sha256').update(email).digest('hex');
    await db.query(`INSERT INTO auth.users (id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
      VALUES ($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, phone]);
    await db.query(`INSERT INTO public.users (id,auth_user_id,role,full_name,display_name)
      VALUES ($1,$2,'admin','S1 Admin fixture','S1 Admin fixture')`, [id, uid]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES ($1,$2)', [id, await hashAccountPassword(password)]);
    await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES ($1,'email_password',$2)`, [id, fingerprint]);
    const context = await desktop(browser, contexts);
    const page = await context.newPage();
    await page.goto('/login');
    await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(email);
    await page.getByLabel('Vai trò (bắt buộc khi khôi phục)').selectOption('admin');
    await page.getByLabel('Mật khẩu *', { exact: true }).fill(password);
    const stream = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/realtime' && reply.status() === 200);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === '/admin/dashboard');
    expect((await stream).request().headers()['x-account-id']).toBe(id);
    const me = await whoAmI(page);
    expect(me.user).toEqual({ id, role: 'admin' });
    const bell = page.getByRole('button', { name: 'Thông báo', exact: true }).filter({ visible: true });
    const badge = bell.locator('.u408-notif-badge');
    await expect(badge).toHaveCount(0);
    const title = 'Thông báo kiểm thử dành cho quản trị';
    await db.query(`INSERT INTO public.notifications(id,recipient_id,type,title,body)
      VALUES ($1,$2,'lesson',$3,'S1')`, [randomUUID(), id, title]);
    await expect(badge).toHaveText('1', { timeout: 12_000 });
    await bell.click();
    const panel = page.getByRole('region', { name: 'Thông báo của bạn' }).filter({ visible: true });
    await expect(panel.getByText(title, { exact: true })).toBeVisible();
  } finally { for (const context of contexts) await context.close(); }
});

test('TE-E02-04 revokes UID sessions after password change and keeps logout-all scoped to the role', async ({ browser }) => {
  // This case legitimately logs in five times. Give it a fresh limiter window on its own loopback app.
  await freshLoginWindow();
  const contexts = [];
  try {
    const accounts = await seedRoles(live.profile.operator);
    const learnerTab = await (await desktop(browser, contexts)).newPage();
    const learnerPeer = await (await desktop(browser, contexts)).newPage();
    const tutorTab = await (await desktop(browser, contexts)).newPage();
    const learner = await signIn(learnerTab, accounts.username, 'learner');
    await signIn(tutorTab, accounts.username, 'tutor');
    const replacement = `TnmV4-${randomBytes(12).toString('hex')}`;
    const changed = await post(learnerTab, '/api/auth/password/change', { currentPassword: password,
      newPassword: replacement, operationId: randomUUID() }, learner.context);
    expect(changed.status()).toBe(204);
    expect((await learnerTab.request.get('/api/auth/me')).status()).toBe(401);
    expect((await tutorTab.request.get('/api/auth/me')).status()).toBe(401);

    const fresh = await signIn(learnerTab, accounts.username, 'learner', replacement);
    await signIn(learnerPeer, accounts.username, 'learner', replacement);
    await signIn(tutorTab, accounts.username, 'tutor', replacement);
    const revoked = await post(learnerTab, '/api/auth/logout-all', { operationId: randomUUID() }, fresh.context);
    expect(revoked.status()).toBe(200);
    expect((await learnerTab.request.get('/api/auth/me')).status()).toBe(401);
    expect((await learnerPeer.request.get('/api/auth/me')).status()).toBe(401);
    expect((await whoAmI(tutorTab)).user.id).toBe(accounts.tutor);
    const chatCalls = [];
    tutorTab.on('request', request => {
      if (/^\/api\/.*(?:conversations|chat)/i.test(new URL(request.url()).pathname)) chatCalls.push(request.method());
    });
    await tutorTab.goto('/messages?thread=synthetic');
    await expect(tutorTab).toHaveURL(url => url.pathname === '/tutor/dashboard');
    expect(chatCalls).toEqual([]);
  } finally { for (const context of contexts) await context.close(); }
});

test('AUTH-05 AV-15 AV-51 AV-53 AV-56 limits Tutor without removing support, then requires fresh sign-in after lifting', async ({ browser }, testInfo) => {
  await freshLoginWindow();
  const contexts = [];
  try {
    const db = live.profile.operator;
    const owner = await seedRoles(db);
    const resource = await seedRoleResources(db, owner, await seedRoles(db));
    const learnerTab = await (await desktop(browser, contexts)).newPage();
    const tutorTab = await (await desktop(browser, contexts)).newPage();
    const learner = await signIn(learnerTab, owner.username, 'learner');
    const former = await signIn(tutorTab, owner.username, 'tutor');
    const accepting = randomUUID(), posting = randomUUID();
    await db.query(`INSERT INTO public.account_restrictions(id,user_id,restriction_type,reason,starts_at,ends_at)
      VALUES ($1,$2,'cannot_accept_classes','Kỷ luật từ fixture S1',now()-interval '1 hour',now()+interval '1 hour'),
        ($3,$2,'cannot_post_classes','Kỷ luật từ fixture S1',now()-interval '1 hour',now()+interval '1 hour')`,
    [accepting, owner.tutor, posting]);
    await db.query(`INSERT INTO tnm_private.class_termination_discipline_refs(
      account_id,account_role,anchor_request_id,window_opened_at,window_ends_at,request_ids,accepting_id,posting_id)
      VALUES($1,'tutor',$2,now()-interval '1 hour',now()+interval '1 hour',ARRAY[$2::uuid],$3,$4)`,
    [owner.tutor, resource.tutor.requestId, accepting, posting]);
    expect((await tutorTab.request.get('/api/auth/me', { headers: pinned(former.context) })).status()).toBe(401);
    expect((await whoAmI(learnerTab)).context).toEqual(learner.context);
    await verifyRoleResources(learnerTab, learner.context, resource.learner);

    const limited = await (await desktop(browser, contexts)).newPage();
    await limited.goto('/login');
    await limited.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(owner.username);
    await limited.getByLabel('Mật khẩu *', { exact: true }).fill(password);
    await limited.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await limited.getByTestId('role-card-tutor').click();
    const [selected] = await Promise.all([
      limited.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/account/select'),
      limited.getByTestId('role-select-submit').click(),
    ]);
    expect(selected.status()).toBe(200);
    expect(await selected.json()).toMatchObject({ accessScope: 'limited', user: { id: owner.tutor } });
    const scope = await whoAmI(limited);
    expect(scope).toMatchObject({ accessScope: 'limited', user: { id: owner.tutor } });
    const read = async path => limited.request.get(path, { headers: pinned(scope.context) });
    const restrictions = await read('/api/auth/restrictions');
    expect(restrictions.status()).toBe(200);
    const history = await restrictions.json();
    expect(history.restrictions.map(row => row.id)).toEqual(expect.arrayContaining([accepting, posting]));
    expect((await read('/api/wallet/me')).status()).toBe(200);
    for (const path of ['/api/auth/realtime', '/api/notifications', '/api/tutors/me/profile', '/api/requests',
      '/api/tutors/me/documents', `/api/tutors/me/documents/${randomUUID()}/access`]) {
      const denied = await read(path);
      expect(denied.status()).toBe(403);
      expect((await denied.json()).code).toBe('AUTH_LIMITED_SCOPE');
    }
    const switchAttempt = await post(limited, '/api/auth/account/switch',
      { accountId: owner.learner, operationId: randomUUID(), password }, scope.context);
    expect(switchAttempt.status()).toBe(403);
    const refreshProof = await limited.request.get('/api/auth/csrf');
    expect(refreshProof.status()).toBe(200);
    const refresh = await limited.request.post('/api/auth/refresh', {
      headers: { ...pinned(scope.context), Origin: live.origin, 'X-CSRF-Token': (await refreshProof.json()).csrfToken },
      data: { operationId: randomUUID() },
    });
    expect(refresh.status()).toBe(200);
    expect(await whoAmI(limited)).toMatchObject({ accessScope: 'limited', user: { id: owner.tutor }, context: scope.context });
    for (const path of ['/api/appeals/issues', '/api/post-settlement-support']) {
      expect((await read(path)).status()).toBe(200);
    }
    const version = `s1-limited-${randomUUID()}`;
    const content = 'Điều khoản tổng hợp V2 cho phiên giới hạn';
    await db.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
      VALUES('tutor','terms_and_policy',$1,clock_timestamp(),$2,$3,ARRAY['s1_test_fixture'])`,
    [version, content, createHash('sha256').update(content).digest('hex')]);
    expect(await whoAmI(limited)).toMatchObject({ accessScope: 'limited' });
    expect((await read('/api/appeals/issues')).status()).toBe(200);
    expect((await read('/api/post-settlement-support')).status()).toBe(200);
    expect((await read('/api/tutors/me/profile')).status()).toBe(403);
    await db.query('UPDATE public.account_restrictions SET lifted_at=clock_timestamp() WHERE id=ANY($1::uuid[])', [[accepting, posting]]);
    expect((await read('/api/auth/me')).status()).toBe(401);
    expect((await tutorTab.request.get('/api/auth/me', { headers: pinned(former.context) })).status()).toBe(401);
    const recoveredTab = await (await desktop(browser, contexts)).newPage();
    const recovered = await signIn(recoveredTab, owner.username, 'tutor');
    expect(recovered.accessScope).toBe('business');
    expect(recovered.context.context).not.toBe(scope.context.context);
    await verifyRoleResources(learnerTab, learner.context, resource.learner);
    await verifyRoleResources(recoveredTab, recovered.context, resource.tutor);
    await testInfo.attach('discipline-scope', { contentType: 'application/json', body: JSON.stringify({
      formerSession: 401, limited: scope.accessScope, disabledRealtime: 403, learner: learner.accessScope, recovered: recovered.accessScope,
    }) });
  } finally { for (const context of contexts) await context.close(); }
});
