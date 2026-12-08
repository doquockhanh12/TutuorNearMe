import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { hashAccountPassword } from '../../../../api/dist/auth/account-password.js';
import { startLiveBackend } from './harness.mjs';
import { startPortableAuthProfile } from './gotrue-profile.mjs';

const password = 'Synthetic-Role-Password-123';
const email = 'web-uid-auth@example.test';
const username = 'web_uid_tutor';
const digest = text => createHash('sha256').update(text).digest('hex');

async function seedTutor(db, phone) {
  const uid = randomUUID();
  const tutor = randomUUID();
  await db.query(`INSERT INTO auth.users (id,aud,role,email,phone,email_confirmed_at,phone_confirmed_at,created_at,updated_at)
    VALUES ($1,'authenticated','authenticated',$2,$3,now(),now(),now(),now())`, [uid, email, phone.replace(/^\+/, '')]);
  await db.query(`INSERT INTO public.users (id,auth_user_id,role,username,full_name,display_name)
    VALUES ($1,$2,'tutor',$3,'Fixture Tutor','Fixture Tutor')`, [tutor, uid, username]);
  await db.query(`INSERT INTO public.tutor_profiles(user_id) VALUES($1)`, [tutor]);
  await db.query(`INSERT INTO tnm_private.account_auth_state(account_id) VALUES ($1)`, [tutor]);
  await db.query(`INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES ($1,$2)`, [uid, await hashAccountPassword(password)]);
  await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES ($1,'email_password')`, [tutor]);
  await db.query(`INSERT INTO public.user_identity_documents
      (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
       extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
    VALUES ($1,'identity_card','synthetic/auth-web-uid',$2,$3,1,'Fixture Tutor','1990-01-01','image/png',1,$4,'verified','provider',now())`,
  [tutor, Buffer.from('synthetic-document'), randomBytes(32), digest('auth-web-uid')]);
  for (const role of ['learner', 'tutor']) {
    for (const kind of ['terms_and_policy', 'role_commitment']) {
      const document = `Synthetic ${role} policy document ${kind}`;
      await db.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
        VALUES($1,$2,'auth-web-uid-test',now(),$3,$4,ARRAY['test-fixture'])`, [role, kind, document, digest(document)]);
    }
  }
  await db.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
    session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
    SELECT u.id,u.auth_user_id,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),g.method,g.id,s.credential_revision,g.revision,gen_random_uuid()
    FROM public.users u JOIN tnm_private.role_policy_documents d ON d.role=u.role AND d.version='auth-web-uid-test'
    JOIN tnm_private.account_login_grants g ON g.account_id=u.id
    JOIN tnm_private.account_auth_state s ON s.account_id=u.id
    WHERE u.id=$1`, [tutor]);
  return { uid, tutor };
}

async function loginThroughWeb(page, identity, currentPassword = password) {
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(identity);
  await page.getByLabel('Mật khẩu *', { exact: true }).fill(currentPassword);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/auth/select-role');
}

async function post(page, path, data, context) {
  const headers = { Origin: new URL(page.url()).origin };
  if (context) Object.assign(headers, { 'X-Account-Id': context.accountId, 'X-Account-Context': context.context });
  const csrf = await page.request.get(context ? '/api/auth/csrf/session' : '/api/auth/csrf', { headers });
  expect(csrf.status()).toBe(200);
  headers['X-CSRF-Token'] = (await csrf.json()).csrfToken;
  return page.request.post(path, { headers, data });
}

test('Web verifies one UID, requires a role choice and activates a second role with the same password', async ({ browser }, testInfo) => {
  const providerProofs = new Map();
  const startProvider = async () => ({ authorizationUrl: 'https://provider-fixture.example.test/authorize', codeVerifier: 'fixture-verifier' });
  const verifyProvider = async code => {
    const proof = providerProofs.get(code);
    if (!proof) throw new Error('Unexpected synthetic provider proof');
    providerProofs.delete(code);
    return proof;
  };
  const live = await startLiveBackend(startPortableAuthProfile, undefined, {
    startGoogle: startProvider, startFacebook: startProvider, verifyGoogleCode: verifyProvider, verifyFacebookCode: verifyProvider,
  });
  const contexts = [];
  const responses = [];
  try {
    const { origin, profile } = live;
    const { uid, tutor } = await seedTutor(profile.operator, profile.phone);
    const walletId = randomUUID();
    await profile.operator.query(`INSERT INTO public.financial_accounts(id,owner_user_id,account_type,currency)
      VALUES($1,$2,'user_available','VND')`, [walletId, tutor]);
    const historyTitle = 'Thông báo tổng hợp thuộc vai trò Gia sư nguồn';
    await profile.operator.query(`INSERT INTO public.notifications(recipient_id,type,title,body)
      VALUES($1,'lesson',$2,'Dữ liệu tổng hợp')`, [tutor, historyTitle]);
    const newPage = async () => {
      const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 860 } });
      contexts.push(context);
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      return context.newPage();
    };
    const page = await newPage();
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/api/')) responses.push({ path: path.replace(/\/flows\/[a-f0-9-]{36}$/i, '/flows/:id'), method: response.request().method(), status: response.status() });
    });
    await page.goto('/login');
    await page.getByRole('link', { name: 'Đăng ký người học' }).click();
    await expect(page.getByText('Bạn đã từng đăng ký tài khoản với TutorNearMe chưa?', { exact: true })).toBeVisible();
    await page.getByTestId('register-entry-existing').click();
    await page.getByTestId('register-entry-continue').click();
    await loginThroughWeb(page, username);
    expect(new URL(page.url()).searchParams.get('from')).toBe('register');
    const flowId = new URL(page.url()).searchParams.get('flow');
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
    expect((await page.request.get('/api/tutors/me/profile')).status()).toBe(401);
    expect((await page.context().cookies()).filter(cookie => /tnm_(access|refresh)/.test(cookie.name))).toHaveLength(0);
    await page.reload();
    await expect(page.getByTestId('role-card-tutor')).toBeVisible();
    await expect(page.getByTestId('role-card-create-learner')).toBeVisible();

    const separatePage = await newPage();
    await separatePage.goto('/login');
    expect((await post(separatePage, '/api/auth/account/select', { flowId, accountId: tutor, operationId: randomUUID() })).status()).toBe(401);
    for (const [kind, value, code] of [['email', email, 'AUTH_PRIMARY_EMAIL_EXISTS'], ['phone', profile.phone, 'AUTH_PRIMARY_PHONE_EXISTS']]) {
      const duplicate = await post(separatePage, '/api/auth/signup', { [kind]: value, method: `${kind}_password`, password, role: 'learner', operationId: randomUUID() });
      expect(duplicate.status()).toBe(409);
      const response = await duplicate.json();
      expect(response.code).toBe(code);
      expect(response.accounts).toBeUndefined();
    }

    for (const provider of ['google', 'facebook']) {
      const subject = `fixture-${provider}`;
      const identityId = randomUUID();
      await profile.operator.query(`INSERT INTO auth.identities(id,user_id,provider_id,provider,identity_data)
        VALUES($1,$2,$3::text,$4,jsonb_build_object('sub',$3::text,'email',$5::text))`, [identityId, uid, subject, provider, email]);
      await profile.operator.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id)
        VALUES($1,$2,$3)`, [tutor, provider, identityId]);
      const code = `synthetic-${provider}-login`;
      providerProofs.set(code, { authUserId: uid, providerIdentityId: identityId, providerSubject: subject, method: provider });
      const started = await post(separatePage, `/api/auth/providers/${provider}/start`, { intent: 'login', operationId: randomUUID() });
      expect(started.status()).toBe(200);
      const providerFlow = (await started.json()).flowId;
      await separatePage.goto(`/auth/callback?flow=${providerFlow}&code=${code}`);
      await expect(separatePage).toHaveURL(url => url.pathname === '/auth/select-role');
      await expect(separatePage.getByTestId('role-card-tutor')).toBeVisible();
      expect((await separatePage.request.get('/api/auth/me')).status()).toBe(401);
    }

    await page.getByTestId('role-card-create-learner').click();
    await page.getByTestId('role-select-submit').click();
    await page.getByLabel('Phương thức mở hồ sơ Học viên').selectOption('phone_password');
    await page.getByLabel('Nhập lại mật khẩu TutorNearMe').fill('incorrect');
    await page.getByRole('button', { name: 'Xác nhận và tiếp tục' }).click();
    await expect(page.getByRole('alert')).toContainText('mật khẩu');
    await page.getByLabel('Nhập lại mật khẩu TutorNearMe').fill(password);
    await page.getByRole('button', { name: 'Xác nhận và tiếp tục' }).click();
    await expect(page.getByRole('heading', { name: 'Hoàn tất hồ sơ Học viên' })).toBeVisible();
    const pending = await (await page.request.get('/api/auth/me')).json();
    expect(pending.accessScope).toBe('onboarding');
    const { rows: [newRole] } = await profile.operator.query(`SELECT u.id, u.username, g.enabled, g.method
      FROM public.users u JOIN tnm_private.account_login_grants g ON g.account_id=u.id
      WHERE u.auth_user_id=$1 AND u.role='learner'`, [uid]);
    expect(newRole).toMatchObject({ id: pending.user.id, method: 'phone_password', enabled: false });
    const resources = await profile.operator.query(`SELECT
      EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=$1 AND owner_user_id=$2) AS tutor_wallet_preserved,
      (SELECT count(*)::int FROM public.financial_accounts WHERE owner_user_id=$3) AS learner_wallets,
      (SELECT count(*)::int FROM public.notifications WHERE recipient_id=$2 AND title=$4) AS tutor_history,
      (SELECT count(*)::int FROM public.notifications WHERE recipient_id=$3 AND title=$4) AS copied_history`,
    [walletId, tutor, newRole.id, historyTitle]);
    expect(resources.rows).toEqual([{ tutor_wallet_preserved: true, learner_wallets: 0, tutor_history: 1, copied_history: 0 }]);
    const receiptRoles = async () => (await profile.operator.query(`SELECT role, count(*)::int AS count
      FROM tnm_private.role_policy_acceptances WHERE auth_user_id=$1 GROUP BY role ORDER BY role`, [uid])).rows;
    expect(await receiptRoles()).toEqual([{ role: 'tutor', count: 2 }]);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hoàn tất hồ sơ Học viên' })).toBeVisible();
    expect((await (await page.request.get('/api/auth/me')).json()).accessScope).toBe('onboarding');
    expect(await receiptRoles()).toEqual([{ role: 'tutor', count: 2 }]);
    await page.getByLabel('Họ và tên người học').fill('Fixture Tutor');
    await page.getByLabel('Tôi có quyền đăng ký cho người học này.').check();
    await page.getByLabel('Người học tự nguyện tham gia.').check();
    await page.getByRole('button', { name: 'Lưu hồ sơ và tiếp tục' }).click();
    await page.getByRole('button', { name: 'Đọc và chấp thuận văn bản' }).click();
    const policy = page.getByRole('dialog');
    for (const action of ['Tiếp tục', 'Lưu chấp thuận']) {
      const scroll = policy.getByTestId('consent-scroll-container');
      await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await policy.getByRole('checkbox', { name: /đã đọc và chấp thuận/ }).check();
      await policy.getByRole('button', { name: action, exact: true }).click();
    }
    await page.getByRole('button', { name: 'Kích hoạt vai trò' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/login');
    const { rows: [proof] } = await profile.operator.query(`SELECT
      (SELECT count(*)::int FROM tnm_private.auth_v5_reused_identity WHERE account_id=$1 AND invalidated_at IS NULL) AS reused,
      (SELECT count(*)::int FROM tnm_private.role_policy_acceptances WHERE account_id=$1) AS receipts,
      (SELECT count(*)::int FROM tnm_private.auth_uid_passwords WHERE auth_user_id=$2) AS passwords,
      (SELECT count(s.password_record)::int FROM tnm_private.account_auth_state s
        JOIN public.users u ON u.id=s.account_id WHERE u.auth_user_id=$2) AS role_passwords`, [newRole.id, uid]);
    expect(proof).toEqual({ reused: 1, receipts: 2, passwords: 1, role_passwords: 0 });
    expect(await receiptRoles()).toEqual([{ role: 'learner', count: 2 }, { role: 'tutor', count: 2 }]);

    await loginThroughWeb(page, email);
    await expect(page.getByTestId('role-card-tutor')).toBeVisible();
    await expect(page.getByTestId('role-card-learner-locked')).toBeVisible();
    await expect(page.getByTestId('role-card-create-learner')).toHaveCount(0);
    const emailFlow = new URL(page.url()).searchParams.get('flow');
    const wrongGrant = await post(page, '/api/auth/account/select', { flowId: emailFlow, accountId: newRole.id, operationId: randomUUID() });
    expect(wrongGrant.status()).toBe(401);
    await page.goto('/login');
    await loginThroughWeb(page, profile.phone);
    await expect(page.getByTestId('role-card-tutor-locked')).toBeVisible();
    await expect(page.getByTestId('role-card-learner')).toBeVisible();
    await page.goto('/login');
    await loginThroughWeb(page, newRole.username);
    await expect(page.getByTestId('role-card-tutor')).toBeVisible();
    await expect(page.getByTestId('role-card-learner')).toBeVisible();
    await page.getByTestId('role-card-tutor').click();
    await page.getByTestId('role-select-submit').click();
    await expect(page).toHaveURL(url => url.pathname === '/tutor/dashboard');
    const me = await (await page.request.get('/api/auth/me')).json();
    expect(me.user).toEqual({ id: tutor, role: 'tutor' });
    expect(me.accessScope).toBe('business');
    const { rows: [loginGrant] } = await profile.operator.query(`SELECT g.method
      FROM tnm_private.account_session_contexts c JOIN tnm_private.account_login_grants g ON g.id=c.grant_id
      WHERE c.context_id=$1`, [me.context.context]);
    expect(loginGrant.method).toBe('email_password');

    const newPassword = 'Synthetic-Rotated-Password-456';
    await page.goto('/account/security');
    await expect(page.getByRole('alert')).toHaveCount(0);
    const currentPassword = page.getByLabel('Mật khẩu hiện tại để xác nhận thao tác');
    await currentPassword.fill('incorrect synthetic password');
    await page.getByLabel('Mật khẩu mới khi liên kết email/SĐT cho tài khoản chưa có mật khẩu').fill(newPassword);
    await page.getByLabel('Xác nhận mật khẩu mới').fill(newPassword);
    const change = page.getByRole('button', { name: 'Đổi mật khẩu', exact: true });
    const passwordReply = reply => new URL(reply.url()).pathname === '/api/auth/password/change' && reply.request().method() === 'POST';
    const [rejected] = await Promise.all([page.waitForResponse(passwordReply), change.click()]);
    expect(rejected.status()).toBe(401);
    expect((await rejected.json()).code).toBe('AUTH_INVALID_CREDENTIALS');
    await expect(page.getByRole('alert')).toContainText(/mật khẩu/i);
    expect((await (await page.request.get('/api/auth/me')).json()).user).toEqual(me.user);
    await currentPassword.fill(password);
    const [changed] = await Promise.all([
      page.waitForResponse(passwordReply), change.click(),
    ]);
    expect(changed.status(), changed.status() === 204 ? undefined : (await changed.json()).code).toBe(204);
    const { rows: [rotated] } = await profile.operator.query(`SELECT count(s.password_record)::int AS role_passwords,
      count(*) FILTER (WHERE s.credential_revision>1)::int AS revised
      FROM tnm_private.account_auth_state s JOIN public.users u ON u.id=s.account_id WHERE u.auth_user_id=$1`, [uid]);
    expect(rotated).toEqual({ role_passwords: 0, revised: 2 });
    await expect(page).toHaveURL(url => url.pathname === '/login');
    await loginThroughWeb(page, profile.phone, newPassword);
    await expect(page.getByTestId('role-card-learner')).toBeVisible();
    await expect(page.getByTestId('role-card-tutor-locked')).toBeVisible();
    expect(responses.some(({ path }) => path === '/api/identity/verification/start')).toBe(false);
    expect(responses.some(({ path, method }) => path === '/api/auth/accounts' && method === 'POST')).toBe(false);
    expect(responses.some(({ path, method, status }) => path === '/api/auth/account/select/create-role' && method === 'POST' && status === 200)).toBe(true);

    const oauthUid = randomUUID();
    const oauthTutor = randomUUID();
    const oauthIdentity = randomUUID();
    await profile.operator.query(`INSERT INTO auth.users (id,aud,role,email,phone,email_confirmed_at,phone_confirmed_at,created_at,updated_at)
      VALUES($1,'authenticated','authenticated','oauth-only@example.test','12025550183',now(),now(),now(),now())`, [oauthUid]);
    await profile.operator.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
      VALUES($1,$2,'tutor','oauth_only_tutor','OAuth Fixture','OAuth Fixture')`, [oauthTutor, oauthUid]);
    await profile.operator.query(`INSERT INTO public.tutor_profiles(user_id) VALUES($1)`, [oauthTutor]);
    await profile.operator.query(`INSERT INTO tnm_private.account_auth_state(account_id) VALUES($1)`, [oauthTutor]);
    await profile.operator.query(`INSERT INTO auth.identities(id,user_id,provider_id,provider,identity_data)
      VALUES($1,$2,'fixture-facebook-only','facebook','{"sub":"fixture-facebook-only"}')`, [oauthIdentity, oauthUid]);
    await profile.operator.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id)
      VALUES($1,'facebook',$2)`, [oauthTutor, oauthIdentity]);
    const oauthPage = await newPage();
    await oauthPage.goto('/login');
    const oauthProof = { authUserId: oauthUid, providerIdentityId: oauthIdentity, providerSubject: 'fixture-facebook-only', method: 'facebook' };
    const startOauth = async (intent, parentFlow) => {
      const started = await post(oauthPage, '/api/auth/providers/facebook/start', {
        intent, operationId: randomUUID(), ...(parentFlow ? { flowId: parentFlow } : {}),
      });
      expect(started.status()).toBe(200);
      const { flowId } = await started.json();
      const code = `synthetic-facebook-${intent}`;
      providerProofs.set(code, oauthProof);
      const callback = await post(oauthPage, '/api/auth/providers/callback', { flowId, code });
      expect(callback.status()).toBe(200);
      return callback.json();
    };
    const firstOauth = await startOauth('login');
    const roleInput = { role: 'learner', initialLoginMethod: 'facebook' };
    const beforeReauth = await post(oauthPage, '/api/auth/account/select/create-role', { ...roleInput, flowId: firstOauth.flowId });
    expect(beforeReauth.status()).toBe(401);
    const reauth = await startOauth('role_reauth', firstOauth.flowId);
    expect(reauth).toMatchObject({ reauthenticated: true, requiresPassword: false });
    expect((await oauthPage.request.get('/api/auth/me')).status()).toBe(401);
    const provisioned = await post(oauthPage, '/api/auth/account/select/create-role', { ...roleInput, flowId: reauth.flowId });
    expect(provisioned.status()).toBe(200);
    expect(await provisioned.json()).toMatchObject({ accessScope: 'onboarding', user: { role: 'learner' } });
  } finally {
    await testInfo.attach('api-statuses', { contentType: 'application/json', body: JSON.stringify(responses) });
    await Promise.all(contexts.map(context => context.close()));
    await live.stop();
  }
});
