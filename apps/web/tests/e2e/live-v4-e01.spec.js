import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const endpoint = '/api/auth/onboarding/activate';

async function verifySignup(page, role, phone, otp, password) {
  await page.goto(`/register/start?role=${role}`);
  await page.getByTestId('register-entry-new').click();
  await page.getByTestId('register-entry-continue').click();
  await page.getByLabel('Phương thức đăng ký').selectOption('phone_password');
  await page.getByLabel('Số điện thoại chính', { exact: true }).fill(phone);
  await page.getByLabel('Mật khẩu TutorNearMe', { exact: true }).fill(password);
  await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(password);
  const [signup] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/signup' && response.request().method() === 'POST'),
    page.getByRole('button', { name: 'Tiếp tục xác minh' }).click(),
  ]);
  expect(signup.status()).toBe(201);
  await page.waitForURL(url => url.pathname === '/auth/onboarding');
  const { flowId } = await signup.json();
  const csrf = await page.request.get('/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const pending = await page.request.post('/api/auth/signup/complete', {
    headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
    data: { flowId },
  });
  expect(pending.status()).toBe(401);
  expect((await pending.json()).code).toBe('AUTH_FLOW_INVALID');
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  await page.getByRole('textbox', { name: 'Mã xác minh số điện thoại' }).fill(otp);
  const [verified] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/signup/verify' && response.request().method() === 'POST'),
    page.getByRole('button', { name: 'Xác nhận và tiếp tục' }).click(),
  ]);
  expect(verified.status()).toBe(200);
  expect((await verified.json()).nextStep).toBe('ready_to_complete');
}

async function provision(page, role, origin) {
  await page.reload();
  const [response] = await Promise.all([
    page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/signup/complete' && reply.request().method() === 'POST'),
    page.getByRole('button', { name: 'Tiếp tục thiết lập hồ sơ' }).click(),
  ]);
  expect(response.status()).toBe(200);
  const provisioned = await response.json();
  expect(provisioned.accessScope).toBe('onboarding');
  expect(provisioned.user.role).toBe(role);
  await expect(page).toHaveURL(url => url.origin === origin && url.pathname === '/auth/onboarding');
  await expect(page.getByRole('heading', { name: /Hoàn tất hồ sơ/ })).toBeVisible();
  return provisioned.context;
}

async function qualifyForActivation(page, db, role, account, origin) {
  const accountHeaders = { 'X-Account-Id': account.accountId, 'X-Account-Context': account.context };
  const denied = await page.request.get('/api/auth/methods', { headers: accountHeaders });
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe('AUTH_ONBOARDING_SCOPE');

  const { rows: [birthdays] } = await db.query(`WITH date_here AS (
    SELECT (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS today)
    SELECT to_char(today - interval '18 years', 'YYYY-MM-DD') AS birthday,
      to_char(today - interval '18 years' + interval '1 day', 'YYYY-MM-DD') AS younger FROM date_here`);
  const csrf = await page.request.get('/api/auth/csrf/session', { headers: accountHeaders });
  expect(csrf.status()).toBe(200);
  const token = (await csrf.json()).csrfToken;
  const headers = { ...accountHeaders, Origin: origin, 'X-CSRF-Token': token };
  const ordered = role === 'learner' ? ['terms_and_policy', 'role_commitment'] : ['role_commitment', 'terms_and_policy'];
  const policies = [];
  const publish = async (kind, version) => {
    const content = `Synthetic S1 document ${kind} ${version}`;
    const contentHash = hash(content);
    await db.query(`INSERT INTO tnm_private.role_policy_documents
      (role,kind,version,effective_at,content,content_hash,official_source_refs)
      VALUES ($1,$2,$3,now(),$4,$5,ARRAY['test-fixture'])`, [role, kind, version, content, contentHash]);
    return { kind, version, contentHash, operationId: randomUUID(), accepted: true };
  };
  for (const kind of ordered) policies.push(await publish(kind, 's1-live-fixture'));
  const accept = async data => {
    const response = await page.request.post('/api/auth/role-policies/acceptances', { headers, data });
    expect(response.status()).toBe(200);
  };
  await accept(policies[0]);
  await setDeclaration(db, role, account.accountId, true);
  await accept(policies[1]);
  await assertIncompleteActivation(page, headers);
  await expect(seedVerifiedIdentity(db, account.accountId, null)).rejects.toThrow(/requires extracted_date_of_birth/);
  await page.reload();
  await assertIncompleteActivation(page, headers);
  await seedVerifiedIdentity(db, account.accountId, birthdays.younger);
  await assertIncompleteActivation(page, headers);
  await db.query("UPDATE public.user_identity_documents SET verification_status='superseded' WHERE user_id=$1 AND verification_status='verified'", [account.accountId]);
  await seedVerifiedIdentity(db, account.accountId, birthdays.birthday);
  await setDeclaration(db, role, account.accountId, false);
  await assertIncompleteActivation(page, headers);
  const wallet = await page.request.get('/api/wallet/me', { headers: accountHeaders });
  expect(wallet.status()).toBe(403);
  expect((await wallet.json()).code).toBe('AUTH_ONBOARDING_SCOPE');
  const originalOnboarding = page.url();
  await page.goto(`/${role}/wallet`);
  await expect(page).toHaveURL(url => url.pathname === '/auth/create-role' && url.searchParams.get('resume') === '1');
  await page.goto(originalOnboarding);
  await setDeclaration(db, role, account.accountId, true);
  const replacement = await publish(ordered[1], 's1-live-fixture-next');
  await assertIncompleteActivation(page, headers);
  await accept(replacement);
  const identity = await page.request.get('/api/identity/verification/status', { headers: accountHeaders });
  expect(identity.status()).toBe(200);
  expect((await identity.json()).status).toBe('verified');
}

async function seedVerifiedIdentity(db, accountId, dob) {
  await db.query(`INSERT INTO public.user_identity_documents
      (user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
       extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
    VALUES ($1,'identity_card',$2,$3,$4,1,'S1 Fixture Adult',$6,'image/png',1,$5,'verified','provider',now())`,
  [accountId, `synthetic/s1-live/${randomUUID()}`, Buffer.from('synthetic-fixture'), randomBytes(32), hash('s1-live'), dob]);
}

async function setDeclaration(db, role, accountId, present) {
  if (role === 'learner') {
    if (present) await db.query(`INSERT INTO tnm_private.learner_student_profiles
      (account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
      VALUES($1,'S1 Fixture Adult','adult','not_enrolled',true,true)`, [accountId]);
    else await db.query('DELETE FROM tnm_private.learner_student_profiles WHERE account_id=$1', [accountId]);
  } else if (present) {
    await db.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      SELECT id,'other','Synthetic occupation','Synthetic workplace' FROM public.tutor_profiles WHERE user_id=$1`, [accountId]);
  } else await db.query(`DELETE FROM tnm_private.tutor_occupations WHERE tutor_id IN
    (SELECT id FROM public.tutor_profiles WHERE user_id=$1)`, [accountId]);
}

async function verifyNoticePersistence(page, db, accountId, stream) {
  expect(stream.status()).toBe(200);
  const bell = page.getByRole('button', { name: 'Thông báo', exact: true }).filter({ visible: true });
  const badge = bell.locator('.u408-notif-badge');
  await expect(badge).toHaveCount(0);
  const id = randomUUID();
  const title = 'Lịch học kiểm thử đã cập nhật';
  await db.query(`INSERT INTO public.notifications (id, recipient_id, type, title, body)
    VALUES ($1, $2, 'lesson', $3, 'Thông báo tổng hợp từ bài kiểm desktop')`, [id, accountId, title]);
  await expect(badge).toHaveText('1', { timeout: 12_000 });
  await bell.click();
  const panel = page.getByRole('region', { name: 'Thông báo của bạn' }).filter({ visible: true });
  const [read] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname === `/api/notifications/${id}/read`),
    panel.getByRole('button', { name: new RegExp(title) }).click(),
  ]);
  expect(read.status()).toBe(200);
  expect((await db.query('SELECT read_at IS NOT NULL AS read FROM public.notifications WHERE id=$1', [id])).rows).toEqual([{ read: true }]);
  await page.reload();
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(panel.getByText(title, { exact: true })).toBeVisible();
  await expect(badge).toHaveCount(0);
}

async function verifyOnboardingDenials(page, account, origin) {
  await expect(page.getByText('Chưa hoàn tất xác minh danh tính.', { exact: true })).toBeVisible();
  const headers = { 'X-Account-Id': account.accountId, 'X-Account-Context': account.context, Origin: origin };
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  headers['X-CSRF-Token'] = (await csrf.json()).csrfToken;
  const invalid = await page.request.post(endpoint, { headers, data: { status: 'active' } });
  expect(invalid.status()).toBe(400);
  await assertIncompleteActivation(page, headers);
}

async function assertIncompleteActivation(page, headers) {
  const incomplete = await page.request.post(endpoint, { headers, data: {} });
  expect(incomplete.status()).toBe(409);
  expect((await incomplete.json()).code).toBe('AUTH_ONBOARDING_INCOMPLETE');
  const current = await page.request.get('/api/auth/me', { headers });
  expect((await current.json()).accessScope).toBe('onboarding');
}

async function verifyReadOnlyIdentity(context, page, role) {
  const secondTab = await context.newPage();
  try {
    const statusEndpoint = '/api/identity/verification/status';
    for (const [tab, destination] of [[page, 'profile'], [secondTab, 'profile'], [secondTab, 'wallet']]) {
      const path = `/${role}/${destination}`;
      // A late response from the previous document can arrive during navigation.
      // Follow the new document's own request and consume it before leaving the tab.
      const identity = tab.waitForEvent('framenavigated', frame =>
        frame === tab.mainFrame() && new URL(frame.url()).pathname === path
      ).then(() => tab.waitForRequest(request =>
        request.frame() === tab.mainFrame() && new URL(request.url()).pathname === statusEndpoint
      )).then(async request => {
        const response = await request.response();
        expect(response).not.toBeNull();
        return { reply: response, body: await response.json() };
      });
      const [{ reply, body }] = await Promise.all([identity, tab.goto(path)]);
      expect(reply.request().method()).toBe('GET');
      expect(reply.status()).toBe(200);
      expect(body.status).toBe('verified');
      if (destination === 'profile') await expect(tab.getByText(/đã xác minh(?: eKYC| danh tính)?/i).first()).toBeVisible();
    }
  } finally { await secondTab.close(); }
}

async function verifyTransportHeaders(page, origin) {
  const requestHeaders = { 'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'Content-Type,X-CSRF-Token,X-Account-Id,X-Account-Context' };
  const allowed = await page.request.fetch('/api/auth/onboarding/activate', { method: 'OPTIONS',
    headers: { ...requestHeaders, Origin: origin } });
  expect(allowed.status()).toBe(204);
  expect(allowed.headers()['access-control-allow-origin']).toBe(origin);
  expect(allowed.headers()['access-control-allow-credentials']).toBe('true');
  expect(allowed.headers()['access-control-allow-headers'].toLowerCase()).toContain('x-account-context');
  const denied = await page.request.fetch('/api/auth/onboarding/activate', { method: 'OPTIONS',
    headers: { ...requestHeaders, Origin: 'https://unrelated.example.test' } });
  expect(denied.headers()['access-control-allow-origin']).toBe(origin);
  const endpoint = await page.request.get('/api/auth/me');
  expect(endpoint.headers()['x-content-type-options']).toBe('nosniff');
}

for (const [role, home] of [['learner', '/learner/search'], ['tutor', '/tutor/dashboard']]) {
  test(`TE-E01-01 DV-01 DV-02 ${role} activates and enters business only with valid identity, profile and policies`, async ({ browser }, testInfo) => {
    const live = await startLiveBackend(startPortableAuthProfile);
    let context;
    const requests = [];
    try {
      const { origin, profile } = live;
      context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      page.on('response', response => {
        const path = new URL(response.url()).pathname;
        if (!path.startsWith('/api/')) return;
        requests.push({ path: path.replace(/\/flows\/[a-f0-9-]{36}$/i, '/flows/:id'), method: response.request().method(), status: response.status() });
      });
      const password = 'TnmV4-' + randomBytes(12).toString('hex');
      await test.step('CC-SEC-04 allows frontend CORS and applies Helmet on the isolated API', () => verifyTransportHeaders(page, origin));
      await verifySignup(page, role, profile.phone, profile.otp, password);
      const account = await provision(page, role, origin);
      await test.step('TE-E01-02 rejects invalid DTO and incomplete activation', () => verifyOnboardingDenials(page, account, origin));
      await qualifyForActivation(page, profile.operator, role, account, origin);

      const old = (await context.cookies()).find(cookie => cookie.name === 'tnm_access_dev');
      expect(Boolean(old), 'Provisioning establishes a browser session').toBe(true);
      await page.reload();
      const activate = page.getByRole('button', { name: 'Kích hoạt vai trò' });
      await expect(activate, 'Eligible onboarding session can activate from the Website').toBeEnabled({ timeout: 15_000 });
      const [activation] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === endpoint && response.request().method() === 'POST'),
        activate.click(),
      ]);
      expect(activation.request().postDataJSON()).toEqual({});
      expect(activation.status()).toBe(200);
      expect(await activation.json()).toEqual({ status: 'active', reloginRequired: true });
      await expect(page).toHaveURL(url => url.pathname === '/login');

      const expired = await page.request.get('/api/auth/me', { headers: { Cookie: `${old.name}=${old.value}` } });
      expect(expired.status()).toBe(401);
      await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill(profile.phone);
      await page.getByLabel('Mật khẩu *', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page).toHaveURL(url => url.pathname === '/auth/select-role');
      expect((await page.request.get('/api/auth/me')).status()).toBe(401);
      await page.getByTestId(`role-card-${role}`).click();
      const [stream] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/realtime'),
        page.getByTestId('role-select-submit').click(),
      ]);
      await expect(page).toHaveURL(url => url.pathname === home);
      const active = await page.request.get('/api/auth/me');
      expect(active.status()).toBe(200);
      expect(await active.json()).toMatchObject({ accessScope: 'business', user: { id: account.accountId, role } });
      expect((await profile.operator.query('SELECT method,enabled FROM tnm_private.account_login_grants WHERE account_id=$1',
        [account.accountId])).rows).toEqual([{ method: 'phone_password', enabled: true }]);
      await test.step('T-API-162-WEB-SYNC reads a database notification received over desktop SSE', () =>
        verifyNoticePersistence(page, profile.operator, account.accountId, stream));
      await test.step('TF-SIGNUP-04 reads the activated account in desktop security settings', async () => {
        const configured = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/auth/methods' && reply.ok());
        await page.goto('/account/security');
        await expect(page.getByRole('heading', { name: /Bảo mật/ }).last()).toBeVisible();
        await expect(page.getByTestId('account-identity-status')).toContainText('Đã xác minh danh tính');
        await expect(page.getByRole('alert')).toHaveCount(0);
        const saved = await configured;
        expect(saved.request().headers()['x-account-id']).toBe(account.accountId);
        expect((await saved.json()).methods.filter(row => row.enabled).map(row => row.method)).toEqual(['phone_password']);
      });
      await test.step('TE-E01-04 T-API-083-WEB-LIVE TF-IDENTITY-03 reads the same stored identity status in two tabs', () =>
        verifyReadOnlyIdentity(context, page, role));
      expect(requests.filter(({ path }) => path.startsWith('/api/identity/verification/')).every(({ path, method }) =>
        path === '/api/identity/verification/status' && method === 'GET')).toBe(true);
    } finally {
      try {
        await testInfo.attach('api-requests', { contentType: 'application/json', body: JSON.stringify(requests) });
        await context?.close();
      } finally { await live.stop(); }
    }
  });
}

for (const [method, role, legacy] of [['email_password', 'learner', 'AV-02'], ['google', 'tutor', 'AV-01']]) {
  test(`TE-E01-03 ${legacy} resumes ${method} signup and activates only its first grant`, async ({ browser }, testInfo) => {
    const uid = randomUUID();
    const providerId = randomUUID();
    const email = `${uid}@example.test`;
    const callbackProof = randomUUID();
    const session = { user: { id: uid, email, emailConfirmed: true }, accessToken: 'fixture-access', refreshToken: 'fixture-refresh' };
    let live, context, phoneTarget;
    let emailSent = false;
    let emailVerified = false;
    let googleVerified = false;
    const providers = {
      startGoogle: async flowId => ({
        authorizationUrl: `https://oauth-fixture.example.test/google?flow=${encodeURIComponent(flowId)}`,
        codeVerifier: 's1-provider-verifier',
      }),
      verifyGoogleCode: async (code, verifier) => {
        expect(method).toBe('google');
        expect(code === callbackProof && verifier === 's1-provider-verifier' && !googleVerified).toBe(true);
        googleVerified = true;
        return { authUserId: uid, providerIdentityId: providerId, method: 'google' };
      },
    };
    const identity = {
      signupEmail: async address => {
        expect(method === 'email_password' && address === email).toBe(true);
        emailSent = true;
      },
      verifyEmail: async ({ tokenHash, type }) => {
        expect(emailSent && !emailVerified && tokenHash === callbackProof && type === 'signup').toBe(true);
        emailVerified = true;
        await live.profile.operator.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [uid]);
        return session;
      },
      bridgeEmail: async (claimedUid, address) => {
        expect(googleVerified && claimedUid === uid && address === email).toBe(true);
        return session;
      },
      requestPrimaryChange: async (proof, kind, value) => {
        expect(proof.user.id === uid && kind === 'phone').toBe(true);
        phoneTarget = value;
      },
      verifyPhone: async ({ phone, otp, type }) => {
        expect(Boolean(phoneTarget && phoneTarget === phone && otp === live.profile.otp && type === 'phone_change')).toBe(true);
        await live.profile.operator.query('UPDATE auth.users SET phone=$2,phone_confirmed_at=now() WHERE id=$1', [uid, phone.replace(/^\+/, '')]);
        return { ...session, user: { ...session.user, phone, phoneConfirmed: true } };
      },
      cleanup: async () => {},
    };
    try {
      live = await startLiveBackend(startPortableAuthProfile, undefined, providers, identity);
      const { origin, profile } = live;
      const db = profile.operator;
      await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at)
        VALUES($1,'authenticated','authenticated',$2,CASE WHEN $3 THEN now() END,now(),now())`, [uid, email, method === 'google']);
      if (method === 'google') await db.query(`INSERT INTO auth.identities(id,user_id,provider_id,provider,identity_data)
        VALUES($1,$2,$3,'google',jsonb_build_object('sub',$3::text,'email',$4::text))`, [providerId, uid, `fixture-${uid}`, email]);
      context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await context.route('https://oauth-fixture.example.test/google?**', route => {
        const flow = new URL(route.request().url()).searchParams.get('flow');
        const parameters = new URLSearchParams({ flow, code: callbackProof });
        return route.fulfill({ status: 302, headers: { Location: `${origin}/auth/callback?${parameters}` } });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      await page.goto(`/register/start?role=${role}`);
      await page.getByTestId('register-entry-new').click();
      await page.getByTestId('register-entry-continue').click();
      await expect(page.getByRole('button', { name: /Facebook/i })).toHaveCount(0);
      if (method === 'email_password') {
        await page.getByLabel('Phương thức đăng ký').selectOption('email_password');
        await page.getByLabel('Email chính', { exact: true }).fill(email);
        const password = `TnmV4-${randomBytes(12).toString('hex')}`;
        await page.getByLabel('Mật khẩu TutorNearMe', { exact: true }).fill(password);
        await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Tiếp tục xác minh' }).click();
        await expect(page.getByText(/Mở liên kết trong email/)).toBeVisible();
        const flow = new URL(page.url()).searchParams.get('flow');
        expect((await page.request.get('/api/auth/me')).status()).toBe(401);
        const verifyPath = '/api/auth/email/verify';
        const proof = { flowId: flow, tokenHash: callbackProof };
        const send = (data, headers = { Origin: origin }) => page.request.post(verifyPath, { data, headers });
        expect((await send(proof)).status()).toBe(403);
        const csrf = await page.request.get('/api/auth/csrf');
        expect(csrf.status()).toBe(200);
        const headers = { Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
        const guest = await browser.newContext({ baseURL: origin });
        try {
          const guestCsrf = await guest.request.get('/api/auth/csrf');
          expect(guestCsrf.status()).toBe(200);
          const wrongBrowser = await guest.request.post(verifyPath, {
            headers: { Origin: origin, 'X-CSRF-Token': (await guestCsrf.json()).csrfToken }, data: proof,
          });
          expect(wrongBrowser.status()).toBe(401);
        } finally { await guest.close(); }
        expect(emailVerified).toBe(false);
        const callbackResponse = page.waitForResponse(reply => {
          return ['/api/auth/email/verify', '/api/auth/signup/verify'].includes(new URL(reply.url()).pathname)
            && reply.request().method() === 'POST';
        });
        await page.goto(`/auth/callback?${new URLSearchParams({ flow, token_hash: callbackProof, type: 'signup' })}`);
        const response = await callbackResponse;
        const trace = { path: new URL(response.url()).pathname, status: response.status(), nextStep: (await response.json()).nextStep };
        await testInfo.attach('email-verification-route', { contentType: 'application/json', body: JSON.stringify(trace) });
        expect(trace).toEqual({ path: verifyPath, status: 200, nextStep: 'phone_required' });
        expect(emailVerified).toBe(true);
        const { rows: [verified] } = await db.query('SELECT email_confirmed_at IS NOT NULL AS confirmed FROM auth.users WHERE id=$1', [uid]);
        expect(verified.confirmed).toBe(true);
        const retries = await Promise.all([send(proof, headers), send(proof, headers)]);
        expect(retries.every(reply => [401, 409].includes(reply.status()))).toBe(true);
        expect((await (await page.request.get('/api/auth/flows/' + flow)).json()).nextStep).toBe('phone_required');
      } else await page.getByRole('button', { name: 'Tiếp tục với Google' }).click();

      await expect(page.getByRole('button', { name: 'Gửi mã xác minh' })).toBeVisible();
      const flow = new URL(page.url()).searchParams.get('flow');
      const flowPath = '/api/auth/flows/' + flow;
      const [restored] = await Promise.all([
        page.waitForResponse(reply => new URL(reply.url()).pathname === flowPath && reply.request().method() === 'GET'),
        page.reload(),
      ]);
      expect(restored.status(), 'Browser restores the flow after reloading').toBe(200);
      expect((await restored.json()).nextStep).toBe('phone_required');
      expect((await page.request.get('/api/auth/me')).status()).toBe(401);
      await page.getByLabel('Số điện thoại chính', { exact: true }).fill(profile.phone);
      await page.getByRole('button', { name: 'Gửi mã xác minh' }).click();
      await page.getByRole('textbox', { name: 'Mã xác minh số điện thoại' }).fill(profile.otp);
      await page.getByRole('button', { name: 'Xác nhận và tiếp tục' }).click();
      if (method === 'google') await page.getByLabel('Vai trò tài khoản').selectOption(role);
      await page.getByRole('button', { name: 'Tiếp tục thiết lập hồ sơ' }).click();
      await expect(page.getByRole('heading', { name: /Hoàn tất hồ sơ/ })).toBeVisible();
      const me = await (await page.request.get('/api/auth/me')).json();
      expect(me).toMatchObject({ accessScope: 'onboarding', user: { role } });
      const grants = () => db.query(`SELECT g.method,g.enabled,g.provider_identity_id FROM tnm_private.account_login_grants g
        JOIN public.users u ON u.id=g.account_id WHERE u.auth_user_id=$1`, [uid]).then(result => result.rows);
      const expectedGrant = { method, enabled: false, provider_identity_id: method === 'google' ? providerId : null };
      expect(await grants()).toEqual([expectedGrant]);
      await qualifyForActivation(page, db, role, me.context, origin);
      await page.reload();
      await page.getByRole('button', { name: 'Kích hoạt vai trò' }).click();
      await expect(page).toHaveURL(url => url.pathname === '/login');
      expect(await grants()).toEqual([{ ...expectedGrant, enabled: true }]);
      if (method === 'google') {
        const { rows: [identity] } = await db.query(`SELECT a.phone_confirmed_at IS NOT NULL AS confirmed,
          EXISTS(SELECT 1 FROM tnm_private.auth_uid_passwords p WHERE p.auth_user_id=a.id) AS has_password
          FROM auth.users a WHERE a.id=$1`, [uid]);
        expect(identity).toEqual({ confirmed: true, has_password: false });
        const csrf = await page.request.get('/api/auth/csrf');
        expect(csrf.status()).toBe(200);
        const attempt = await page.request.post('/api/auth/login', {
          headers: { Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
          data: { phone: profile.phone, password: 'No password exists for this synthetic UID' },
        });
        expect(attempt.status()).toBe(401);
        expect((await page.request.get('/api/auth/me')).status()).toBe(401);
        expect(await grants()).toEqual([{ ...expectedGrant, enabled: true }]);
        await testInfo.attach('AV-24', { contentType: 'application/json',
          body: JSON.stringify({ primaryPhoneConfirmed: true, loginStatus: attempt.status(), method: 'google' }) });
      }
    } finally {
      try { await context?.close(); }
      finally { await live?.stop(); }
    }
  });
}
