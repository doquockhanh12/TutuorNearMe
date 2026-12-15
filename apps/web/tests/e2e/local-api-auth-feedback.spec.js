import { expect, test } from '@playwright/test';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function openGuest(page, path) {
  const refresh = page.waitForResponse(reply => reply.request().method() === 'POST' &&
    new URL(reply.url()).pathname === '/api/auth/refresh');
  await page.goto(path);
  const response = await refresh;
  expect(response.status()).toBe(401);
  expect(await response.finished()).toBeNull();
}

for (const failure of ['503', 'network', 'expired']) {
  test(`consumed role selection recovers a ${failure} profile failure without replaying selection`, async ({ page }) => {
    const flowId = '10000000-0000-4000-8000-000000000081';
    const id = '10000000-0000-4000-8000-000000000082';
    const context = { accountId: id, context: '10000000-0000-4000-8000-000000000083' };
    const selection = { state: 'account_selection_required', flowId,
      accounts: [{ id, role: 'learner', scope: 'business', selectable: true }], missingRole: null };
    let selected = false, profileFails = true, expired = false, selections = 0, consumedFlowReads = 0;
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
      if (endpoint === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'fixture' } });
      if (endpoint === '/api/auth/login') return route.fulfill({ json: selection });
      if (endpoint === `/api/auth/flows/${flowId}`) {
        if (selected) { consumedFlowReads++; return route.fulfill({ status: 404, json: { code: 'AUTH_FLOW_INVALID' } }); }
        return route.fulfill({ json: selection });
      }
      if (endpoint === '/api/auth/account/select') {
        selections++; selected = true;
        return route.fulfill({ json: { state: 'authenticated', user: { id, role: 'learner' }, context, csrfToken: 'fixture' } });
      }
      if (endpoint === '/api/auth/me' && selected && !expired) return route.fulfill({ json: { user: { id, role: 'learner' }, context } });
      if (endpoint === '/api/users/me/profile' && selected) {
        if (profileFails) return failure === 'network' ? route.abort('failed') : route.fulfill({ status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } });
        return route.fulfill({ json: { id, role: 'learner', status: 'active', display_name: 'Fixture' } });
      }
      if (endpoint === '/api/identity/verification/status' && selected) return route.fulfill({ json: { status: 'unverified' } });
      return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    });
    await openGuest(page, '/login');
    await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true }).fill('fixture@example.test');
    await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByTestId('role-select-submit')).toBeVisible();
    await page.getByTestId('role-select-submit').click();
    await expect(page.getByRole('alert')).toContainText('Đã xác thực nhưng chưa thể tải hồ sơ tài khoản');
    await expect(page.getByTestId('role-select-submit')).toHaveCount(0);
    expect(consumedFlowReads).toBe(0);
    expect(selections).toBe(1);
    profileFails = false;
    expired = failure === 'expired';
    await page.getByRole('button', { name: 'Thử tải lại hồ sơ', exact: true }).click();
    if (expired) {
      await expect(page.getByRole('alert')).toContainText('Phiên đăng nhập đã hết hạn hoặc bị thu hồi');
      await expect(page.getByRole('link', { name: 'Quay lại đăng nhập' })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${flowId}$`));
      expect(consumedFlowReads).toBe(0);
      expect(selections).toBe(1);
      return;
    }
    await expect(page).toHaveURL(/\/learner\/search$/);
    expect(consumedFlowReads).toBe(0);
    expect(selections).toBe(1);
  });
}

for (const target of [
  { role: 'tutor', scope: 'business', path: /\/tutor\/dashboard$/ },
  { role: 'learner', scope: 'limited', path: /\/appeals$/ },
  { role: 'tutor', scope: 'onboarding', path: /\/auth\/create-role\?target=tutor&resume=1$/ },
]) {
  test(`profile recovery honors server ${target.role} ${target.scope} scope`, async ({ page }) => {
    const flowId = '10000000-0000-4000-8000-000000000091';
    const id = '10000000-0000-4000-8000-000000000092';
    const context = { accountId: id, context: '10000000-0000-4000-8000-000000000093' };
    const user = { id, role: target.role };
    const selection = { state: 'account_selection_required', flowId,
      accounts: [{ ...user, scope: target.scope, selectable: true }], missingRole: null };
    let selected = false, failMe = true, selections = 0, flowReads = 0;
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
      if (endpoint === '/api/auth/login') return route.fulfill({ json: selection });
      if (endpoint === `/api/auth/flows/${flowId}`) {
        if (selected) { flowReads++; return route.fulfill({ status: 404, json: { code: 'AUTH_FLOW_INVALID' } }); }
        return route.fulfill({ json: selection });
      }
      if (endpoint === '/api/auth/account/select') {
        selected = true; selections++;
        return route.fulfill({ json: { state: 'authenticated', user, context, csrfToken: 'fixture' } });
      }
      if (endpoint === '/api/auth/me' && selected) {
        if (failMe) return route.fulfill({ status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } });
        return route.fulfill({ json: { user, context, accessScope: target.scope } });
      }
      if (endpoint === '/api/users/me/profile' && selected) return route.fulfill({ json: { ...user, status: 'active', display_name: 'Fixture' } });
      if (endpoint === '/api/identity/verification/status' && selected) return route.fulfill({ json: { status: 'unverified' } });
      if (endpoint === '/api/tutors/me/profile' && selected) return route.fulfill({ json: { occupation: null } });
      return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    });
    await openGuest(page, '/login');
    await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true }).fill('fixture@example.test');
    await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByTestId('role-select-submit').click();
    await expect(page.getByRole('alert')).toContainText('Đã xác thực nhưng chưa thể tải hồ sơ tài khoản');
    failMe = false;
    await page.getByRole('button', { name: 'Thử tải lại hồ sơ', exact: true }).click();
    await expect(page).toHaveURL(target.path);
    expect(selections).toBe(1);
    expect(flowReads).toBe(0);
  });
}

// Browser contract fixtures only. No real credentials, account, API or email delivery.
test('API login separates outages from invalid credentials, handles password retry, and opens role selection and creation', async ({ page }) => {
  const identity = 'motion@example.test';
  const password = 'fixture-password';
  const flowId = '10000000-0000-4000-8000-000000000011';
  const learnerId = '10000000-0000-4000-8000-000000000001';
  const tutorId = '10000000-0000-4000-8000-000000000003';
  const tutorContext = { accountId: tutorId, context: '10000000-0000-4000-8000-000000000004' };
  const selection = {
    state: 'account_selection_required',
    flowId,
    accounts: [{ id: learnerId, role: 'learner', scope: 'business', selectable: true }],
    missingRole: 'tutor',
    creatableRole: 'tutor',
    availableMethods: ['email_password', 'phone_password'],
    requiresPassword: true,
    reauthenticated: false,
  };
  let loginOutcome = 'unavailable';
  let createOutcome = 'reauth_failed';
  let onboardingAuthenticated = false;
  let sentLogin;
  const createPayloads = [];
  let profileCalls = 0;

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/login') {
      sentLogin = route.request().postDataJSON();
      if (loginOutcome === 'unavailable') return route.fulfill({ status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } });
      if (loginOutcome === 'rejected') return route.fulfill({ status: 401, json: { code: 'AUTH_INVALID_CREDENTIALS' } });
      return route.fulfill({ json: selection });
    }
    if (path === `/api/auth/flows/${flowId}`) return route.fulfill({ json: selection });
    if (path === '/api/auth/account/select/create-role') {
      createPayloads.push(route.request().postDataJSON());
      if (createOutcome === 'reauth_failed') return route.fulfill({ status: 401, json: { code: 'AUTH_REAUTHENTICATION_REQUIRED' } });
      onboardingAuthenticated = true;
      return route.fulfill({ json: { state: 'authenticated', user: { id: tutorId, role: 'tutor' }, context: tutorContext,
        accessScope: 'onboarding', csrfToken: 'fixture-onboarding' } });
    }
    if (path === '/api/auth/me' && onboardingAuthenticated) {
      return route.fulfill({ json: { user: { id: tutorId, role: 'tutor' }, context: tutorContext, accessScope: 'onboarding' } });
    }
    if (path === '/api/tutors/me/profile' && onboardingAuthenticated) {
      return route.fulfill({ json: { occupation: null } });
    }
    if (path === '/api/catalog/schools' && onboardingAuthenticated) {
      return route.fulfill({ json: { data: [], meta: { hasMore: false } } });
    }
    if (path === '/api/users/me/profile') {
      profileCalls += 1;
      return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    }
    if (onboardingAuthenticated) return route.fulfill({ status: 403, json: { code: 'AUTH_ONBOARDING_SCOPE' } });
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });

  await openGuest(page, '/login');
  const account = page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true });
  const secret = page.getByLabel('Mật khẩu *', { exact: true });
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });

  await account.fill(identity);
  await secret.fill(password);
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('tạm thời gián đoạn');
  await expect(secret).toHaveValue(password);
  await expect(secret).not.toHaveAttribute('aria-invalid');
  await expect(page.locator('.login-field-tick')).toHaveCount(0);
  await expect(page).toHaveURL(/\/login$/);

  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
  await expect(secret).toHaveAttribute('type', 'text');
  loginOutcome = 'rejected';
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Tài khoản hoặc mật khẩu đã sai.');
  await expect(account).toHaveValue(identity);
  await expect(secret).toHaveValue('');
  await expect(secret).toHaveAttribute('type', 'password');
  await expect(secret).toHaveAttribute('aria-invalid', 'true');
  expect(sentLogin).toEqual({ email: identity, password });
  await expect(page.locator('.login-field-tick')).toHaveCount(0);

  loginOutcome = 'choose';
  await secret.fill(password);
  await expect(secret).not.toHaveAttribute('aria-invalid');
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${flowId}$`));
  await expect(page.getByRole('group', { name: 'Chọn tài khoản đã xác thực' })).toHaveCount(0);
  await expect(page.locator('.login-field-tick')).toHaveCount(0);
  expect(profileCalls).toBe(0);

  const roleGroup = page.getByRole('radiogroup', { name: 'Danh sách vai trò khả dụng' });
  await expect(roleGroup).toBeVisible();
  const radios = roleGroup.getByRole('radio');
  await expect(radios).toHaveCount(2);
  await expect(radios.nth(0)).toContainText('Học viên');
  await expect(radios.nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(radios.nth(1)).toContainText('Tạo vai trò Gia sư');
  await expect(page.getByTestId('role-select-submit')).toContainText('Mở hồ sơ Học viên');

  await page.getByTestId('role-card-create-tutor').click();
  await expect(page.getByTestId('role-card-create-tutor')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('role-select-submit')).toContainText('Tiếp tục: Tạo vai trò Gia sư');
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(new RegExp(`/auth/create-role\\?target=tutor&flow=${flowId}$`));
  await expect(page.getByRole('heading', { name: 'Tạo hồ sơ Gia sư', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('Phương thức mở hồ sơ Gia sư')).toHaveValue('email_password');

  const confirmPassword = page.getByLabel('Nhập lại mật khẩu TutorNearMe');
  const confirmSubmit = page.getByRole('button', { name: 'Xác nhận và tiếp tục', exact: true });
  await confirmPassword.fill('wrong-password');
  await confirmSubmit.click();
  await expect(page.getByRole('alert')).toHaveText('Hãy xác nhận mật khẩu của tài khoản đang mở trước khi tiếp tục.');
  await expect(confirmPassword).toHaveValue('');
  await expect(page).toHaveURL(new RegExp(`/auth/create-role\\?target=tutor&flow=${flowId}$`));

  createOutcome = 'created';
  await confirmPassword.fill(password);
  await confirmSubmit.click();
  await expect(page).toHaveURL(/\/auth\/create-role\?target=tutor&resume=1$/);
  await expect(page.getByRole('heading', { name: 'Hoàn tất hồ sơ Gia sư' })).toBeVisible();
  const occupation = page.getByRole('combobox', { name: /^Nghề nghiệp/u });
  await expect(occupation).toBeVisible();
  await expect(occupation).toHaveValue('student');
  await expect(page.getByRole('button', { name: 'Lưu hồ sơ và tiếp tục' })).toBeVisible();
  expect(profileCalls).toBe(0);
  expect(createPayloads).toEqual([
    { flowId, role: 'tutor', initialLoginMethod: 'email_password', currentPassword: 'wrong-password' },
    { flowId, role: 'tutor', initialLoginMethod: 'email_password', currentPassword: password },
  ]);
});

test('API registration gate routes existing accounts to role selection and validates new signups through verification, not success', async ({ page }) => {
  const existingFlowId = '10000000-0000-4000-8000-000000000021';
  const signupFlowId = '10000000-0000-4000-8000-000000000022';
  const tutorId = '10000000-0000-4000-8000-000000000005';
  const existingSelection = {
    state: 'account_selection_required',
    flowId: existingFlowId,
    accounts: [{ id: tutorId, role: 'tutor', scope: 'business', selectable: true }],
    missingRole: 'learner',
    creatableRole: 'learner',
    availableMethods: ['email_password'],
    requiresPassword: true,
    reauthenticated: false,
  };
  const verificationFlow = {
    state: 'verification_required',
    flowId: signupFlowId,
    kind: 'signup',
    purpose: 'signup',
    nextStep: 'email_verification',
    role: 'learner',
  };
  let signupOutcome = 'duplicate';
  let existingLoginPayload;
  const signupRequests = [];
  let profileCalls = 0;

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/login') {
      existingLoginPayload = route.request().postDataJSON();
      return route.fulfill({ json: existingSelection });
    }
    if (path === `/api/auth/flows/${existingFlowId}`) return route.fulfill({ json: existingSelection });
    if (path === '/api/auth/signup') {
      signupRequests.push(route.request().postDataJSON());
      if (signupOutcome === 'duplicate') return route.fulfill({ status: 409, json: { code: 'AUTH_PRIMARY_EMAIL_EXISTS' } });
      return route.fulfill({ status: 201, json: verificationFlow });
    }
    if (path === `/api/auth/flows/${signupFlowId}`) return route.fulfill({ json: verificationFlow });
    if (path === '/api/users/me/profile') {
      profileCalls += 1;
      return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    }
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });

  await openGuest(page, '/register');
  await expect(page).toHaveURL(/\/register\/start$/);
  await expect(page.getByRole('heading', { name: 'Bạn đã từng đăng ký tài khoản với TutorNearMe chưa?' })).toBeVisible();
  await expect(page.getByTestId('register-entry-new')).toContainText('Chưa có tài khoản');
  await expect(page.getByTestId('register-entry-existing')).toContainText('Đã có tài khoản');

  await page.getByTestId('register-entry-existing').click();
  await expect(page.getByTestId('register-entry-existing')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true }).fill('tutor@example.test');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${existingFlowId}&from=register$`));
  expect(existingLoginPayload).toEqual({ email: 'tutor@example.test', password: 'fixture-password' });

  const existingRadios = page.getByRole('radiogroup', { name: 'Danh sách vai trò khả dụng' }).getByRole('radio');
  await expect(existingRadios).toHaveCount(2);
  await expect(existingRadios.nth(0)).toContainText('Gia sư');
  await expect(existingRadios.nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(existingRadios.nth(1)).toContainText('Tạo vai trò Học viên');
  expect(profileCalls).toBe(0);

  await openGuest(page, '/register');
  await expect(page).toHaveURL(/\/register\/start$/);
  await expect(page.getByTestId('register-entry-new')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/register$/);

  const submit = page.getByRole('button', { name: 'Tiếp tục xác minh' });
  const summary = page.locator('.register244-summary');
  const email = page.getByLabel('Email chính', { exact: true });
  const password = page.getByLabel('Mật khẩu TutorNearMe', { exact: true });
  const confirmation = page.getByLabel('Xác nhận mật khẩu', { exact: true });

  await submit.click();
  await expect(summary.getByRole('status')).toHaveText('!3 mục cần kiểm tra');
  await expect(email).toBeFocused();
  expect(signupRequests).toHaveLength(0);

  await email.fill('malformed@');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill('motion@example.test');
  await password.fill('short');
  await confirmation.fill('something-else');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
  await submit.click();
  expect(signupRequests).toHaveLength(0);

  await password.fill('fixture-password');
  await confirmation.fill('fixture-password');
  await expect(summary).toHaveAttribute('data-open', 'false');

  await submit.click();
  await expect(page.getByTestId('api-register-duplicate-identity')).toHaveText('Email này đã tồn tại. Vui lòng chọn email khác.');
  await expect(page).toHaveURL(/\/register$/);

  signupOutcome = 'ok';
  await email.fill('new-learner@example.test');
  await expect(page.getByTestId('api-register-duplicate-identity')).toHaveCount(0);
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/auth/onboarding\\?flow=${signupFlowId}$`));
  await expect(page.getByRole('heading', { name: 'Xác minh tài khoản' })).toBeVisible();
  await expect(page.getByText('Mở liên kết trong email để xác minh địa chỉ chính.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kiểm tra lại trạng thái xác minh' })).toBeVisible();
  expect(profileCalls).toBe(0);
  expect(signupRequests).toEqual([
    { role: 'learner', method: 'email_password', email: 'motion@example.test', password: 'fixture-password', operationId: expect.stringMatching(UUID) },
    { role: 'learner', method: 'email_password', email: 'new-learner@example.test', password: 'fixture-password', operationId: expect.stringMatching(UUID) },
  ]);
});

test('API role selection enforces L05 ordering, locked-method guidance, and real profile gating before signed-in success', async ({ page }) => {
  const dualFlowId = '10000000-0000-4000-8000-000000000033';
  const learnerContext = { accountId: '10000000-0000-4000-8000-000000000001', context: '10000000-0000-4000-8000-000000000002' };
  const learnerUser = { id: learnerContext.accountId, role: 'learner' };
  const tutorId = '10000000-0000-4000-8000-000000000003';
  const adminContext = { accountId: '10000000-0000-4000-8000-000000000008', context: '10000000-0000-4000-8000-000000000009' };
  const adminUser = { id: adminContext.accountId, role: 'admin' };
  const dualSelection = {
    state: 'account_selection_required',
    flowId: dualFlowId,
    // Deliberately list learner before tutor to verify UI enforces L05 order: Gia sư then Học viên.
    accounts: [
      { id: learnerContext.accountId, role: 'learner', scope: 'business', selectable: true },
      { id: tutorId, role: 'tutor', scope: 'business', selectable: false },
    ],
    missingRole: null,
    creatableRole: null,
    availableMethods: [],
    requiresPassword: false,
    reauthenticated: false,
  };

  let stage = 'customer';
  let selectOutcome = 'unavailable';
  let adminProfileOutcome = 'unavailable';
  let authenticated = false;
  let learnerProfileResponded = false;
  let adminProfileResponded = false;
  const selectPayloads = [];
  let signalLearnerProfileRequested;
  let releaseLearnerProfile;
  const learnerProfileRequested = new Promise(resolve => { signalLearnerProfileRequested = resolve; });
  const learnerProfileGate = new Promise(resolve => { releaseLearnerProfile = resolve; });
  let signalAdminProfileRequested;
  let releaseAdminProfile;
  const adminProfileRequested = new Promise(resolve => { signalAdminProfileRequested = resolve; });
  const adminProfileGate = new Promise(resolve => { releaseAdminProfile = resolve; });

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/login') {
      if (stage === 'customer') return route.fulfill({ json: dualSelection });
      authenticated = true;
      return route.fulfill({ json: { state: 'authenticated', user: adminUser, context: adminContext, csrfToken: 'fixture-admin' } });
    }
    if (path === `/api/auth/flows/${dualFlowId}`) {
      if (authenticated && stage === 'customer') {
        return route.fulfill({ json: { state: 'authenticated', user: learnerUser, context: learnerContext } });
      }
      return route.fulfill({ json: dualSelection });
    }
    if (path === '/api/auth/account/select') {
      selectPayloads.push(route.request().postDataJSON());
      if (selectOutcome === 'unavailable') return route.fulfill({ status: 503, json: { code: 'AUTH_FLOW_UNAVAILABLE' } });
      authenticated = true;
      return route.fulfill({ json: { state: 'authenticated', user: learnerUser, context: learnerContext, csrfToken: 'fixture-learner' } });
    }
    if (path === '/api/auth/me' && authenticated) {
      return route.fulfill({
        json: stage === 'customer'
          ? { user: learnerUser, context: learnerContext }
          : { user: adminUser, context: adminContext },
      });
    }
    if (path === '/api/users/me/profile' && authenticated) {
      if (stage === 'customer') {
        signalLearnerProfileRequested();
        await learnerProfileGate;
        learnerProfileResponded = true;
        return route.fulfill({ json: { ...learnerUser, display_name: 'Fixture', status: 'active' } });
      }
      if (adminProfileOutcome === 'unavailable') {
        return route.fulfill({ status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } });
      }
      signalAdminProfileRequested();
      await adminProfileGate;
      adminProfileResponded = true;
      return route.fulfill({ json: { ...adminUser, display_name: 'Admin Fixture', status: 'active' } });
    }
    if (path === '/api/identity/verification/status' && authenticated) {
      return route.fulfill({ json: { status: 'unverified' } });
    }
    if (path === '/api/notifications' && authenticated) {
      return route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } } });
    }
    if (path === '/api/auth/realtime' && authenticated) {
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });

  await openGuest(page, '/login?redirect=%2Fhelp');
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true }).fill('motion@example.test');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${dualFlowId}&redirect=%2Fhelp$`));
  await expect(page.locator('.login-field-tick')).toHaveCount(0);

  const radios = page.getByRole('radiogroup', { name: 'Danh sách vai trò khả dụng' }).getByRole('radio');
  await expect(radios).toHaveCount(2);
  await expect(radios.nth(0)).toHaveAttribute('data-testid', 'role-card-tutor-locked');
  await expect(radios.nth(0)).toContainText('Gia sư');
  await expect(radios.nth(0)).toContainText('Cần phương thức khác');
  await expect(radios.nth(1)).toHaveAttribute('data-testid', 'role-card-learner');
  await expect(radios.nth(1)).toContainText('Học viên');

  await expect(page.getByTestId('role-locked-guidance')).toContainText('Quay lại đăng nhập bằng phương thức đã được cấp cho hồ sơ này.');
  await expect(page.getByTestId('role-select-submit')).toContainText('Xác thực bằng phương thức khác');
  expect(selectPayloads).toHaveLength(0);

  await page.getByTestId('role-card-learner').click();
  await expect(page.getByTestId('role-locked-guidance')).toHaveCount(0);
  await expect(page.getByTestId('role-select-submit')).toContainText('Mở hồ sơ Học viên');

  await page.getByTestId('role-select-submit').click();
  await expect(page.getByRole('alert')).toContainText('Chưa thể hoàn tất xác minh lúc này.');
  await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${dualFlowId}&redirect=%2Fhelp$`));
  expect(learnerProfileResponded).toBe(false);

  selectOutcome = 'authenticated';
  await page.getByTestId('role-select-submit').click();
  await learnerProfileRequested;
  expect(learnerProfileResponded).toBe(false);
  await expect(page).toHaveURL(new RegExp(`/auth/select-role\\?flow=${dualFlowId}&redirect=%2Fhelp$`));

  releaseLearnerProfile();
  await expect(page).toHaveURL(/\/help$/);
  expect(learnerProfileResponded).toBe(true);
  expect(selectPayloads).toEqual([
    { flowId: dualFlowId, accountId: learnerContext.accountId, operationId: expect.stringMatching(UUID) },
    { flowId: dualFlowId, accountId: learnerContext.accountId, operationId: expect.stringMatching(UUID) },
  ]);

  // Direct staff login keeps green ticks gated until /api/users/me/profile succeeds.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  stage = 'admin';
  authenticated = false;
  await openGuest(page, '/login?redirect=%2Fhelp');
  await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *', { exact: true }).fill('admin@example.test');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
  await page.getByLabel('Vai trò (bắt buộc khi khôi phục)').selectOption('admin');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Đã xác thực nhưng chưa thể tải hồ sơ tài khoản');
  await expect(page.locator('.login-field-tick')).toHaveCount(0);
  await expect(page).toHaveURL(/\/login\?redirect=%2Fhelp$/);
  expect(adminProfileResponded).toBe(false);

  adminProfileOutcome = 'ok';
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await adminProfileRequested;
  await expect(page.locator('.login-field-tick')).toHaveCount(0);
  expect(adminProfileResponded).toBe(false);

  releaseAdminProfile();
  await expect(page.locator('.login-field-tick')).toHaveCount(2);
  expect(adminProfileResponded).toBe(true);
  await expect(page).toHaveURL(/\/help$/);
});
