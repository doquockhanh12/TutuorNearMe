import { expect, test } from '@playwright/test';
import { demoReferenceData } from '../../src/data/demoReferenceData.js';
import { logout, resetDemo } from './demoHelpers.js';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resetDemo(page);
});

test('E2E-AUTH-01: Login minhanh routes through shared role chooser showing Học viên + Tạo vai trò Gia sư', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('minhanh');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await expect(page.getByTestId('role-card-learner')).toBeVisible();
  await expect(page.getByTestId('role-card-create-tutor')).toBeVisible();

  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/search$/);
});

test('E2E-AUTH-02: Login giabao routes through shared role chooser showing Gia sư + Tạo vai trò Học viên', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('giabao');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await expect(page.getByTestId('role-card-tutor')).toBeVisible();
  await expect(page.getByTestId('role-card-create-learner')).toBeVisible();

  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/tutor\/dashboard$/);
});

test('E2E-AUTH-03: Create second role under same UID (minhanh -> Gia sư), then re-login shows both roles', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('minhanh');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await page.getByTestId('role-card-create-tutor').click();
  await page.getByTestId('role-select-submit').click();

  await expect(page).toHaveURL(/\/auth\/create-role\?target=tutor$/);
  await expect(page.getByTestId('create-role-step-0')).toBeVisible();
  await page.getByTestId('create-role-next-0').click();

  await expect(page.getByTestId('create-role-step-1')).toBeVisible();
  await page.getByText('Trường Đại học Khoa học Tự nhiên – ĐHQG TP.HCM').first().click();
  await page.getByLabel(/Chuyên ngành|Lĩnh vực/).fill('Toán ứng dụng');
  await page.getByTestId('create-role-next-1').click();

  await expect(page.getByTestId('create-role-step-2')).toBeVisible();
  await page.getByTestId('create-role-open-consent').click();
  const scroll = page.getByTestId('consent-scroll-container');
  for (const [checkbox, next] of [
    ['consent-terms-checkbox', 'consent-next-step-btn'],
    ['consent-commitment-checkbox', 'consent-final-confirm-btn'],
  ]) {
    await scroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });
    await page.getByTestId(checkbox).check();
    await page.getByTestId(next).click();
  }

  await page.getByTestId('create-role-submit').click();
  await expect(page).toHaveURL(/\/tutor\/dashboard$/);

  await logout(page);
  await expect(page).toHaveURL(/\/login/);

  await page.goto('/login');
  await page.getByLabel('Username / Email / Số điện thoại *').fill('minhanh');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  await expect(page).toHaveURL(/\/auth\/select-role$/);
  await expect(page.getByTestId('role-card-tutor')).toBeVisible();
  await expect(page.getByTestId('role-card-learner')).toBeVisible();

  await page.getByTestId('role-card-learner').click();
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/learner\/search$/);
});

test('E2E-AUTH-04: Register -> Đã có tài khoản converges to login and shared role chooser', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).first().click();
  await page.getByRole('link', { name: /Đăng ký Người học/i }).click();
  await expect(page).toHaveURL(/\/register\/start$/);

  await page.getByTestId('register-entry-existing').click();
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Username / Email / Số điện thoại *').fill('giabao');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('demo1234');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  await expect(page).toHaveURL(/\/auth\/select-role\?from=register$/);
  await page.getByTestId('role-select-submit').click();
  await expect(page).toHaveURL(/\/tutor\/dashboard$/);
});

test('E2E-AUTH-05: Register -> Chưa có tài khoản flags duplicate email & phone inline while keeping form values & rate limit', async ({ page }) => {
  await page.goto('/register/start');
  await page.getByTestId('register-entry-new').click();
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/register$/);

  const duplicateEmail = demoReferenceData.accounts[0].email;
  const duplicatePhone = demoReferenceData.accounts[0].phone;

  await page.locator('#auth-fullName').fill('Nguyễn Văn Thử Nghiệm');
  await page.locator('#auth-accountType').selectOption('learner');
  await page.locator('#auth-username').fill('newuser_test');
  await page.locator('#auth-address').fill('123 Lê Lợi, TP.HCM');
  await page.locator('#auth-password').fill('Secret1234!');
  await page.locator('#auth-confirmPassword').fill('Secret1234!');

  await page.locator('#auth-phone').fill(duplicatePhone);
  await page.locator('#auth-phone').blur();
  await expect(page.getByTestId('register-duplicate-phone')).toContainText('Định danh đã tồn tại.');

  await page.locator('#auth-email').fill(duplicateEmail);
  await page.locator('#auth-email').blur();
  const dupEmail = page.getByTestId('register-duplicate-email');
  await expect(dupEmail).toContainText('Định danh đã tồn tại.');
  await expect(dupEmail.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login');

  // Verify form fields stayed intact
  await expect(page.locator('#auth-fullName')).toHaveValue('Nguyễn Văn Thử Nghiệm');
  await expect(page.locator('#auth-email')).toHaveValue(duplicateEmail);
  await expect(page.locator('#auth-phone')).toHaveValue(duplicatePhone);

  // Trigger rate limit on 6th check within 60s (2 already done, do 4 more blur cycles)
  for (let i = 0; i < 4; i++) {
    await page.locator('#auth-email').fill(`probe${i}_${duplicateEmail}`);
    await page.locator('#auth-email').blur();
  }
  const rateLimitBanner = page.getByTestId('register-ratelimit-email');
  await expect(rateLimitBanner).toBeVisible();
  await expect(rateLimitBanner).toContainText(/\d+\s*giây/);
});

test('E2E-AUTH-06: Method-locked role displays guidance and stays locked while authorized role remains selectable', async ({ page }) => {
  await page.goto('/auth/select-role?scenario=method_locked');
  await page.getByTestId('role-card-tutor-locked').click();
  await expect(page.getByTestId('role-locked-guidance')).toBeVisible();
  await expect(page.getByTestId('role-select-submit')).toContainText('Xác thực bằng phương thức khác');

  await page.getByTestId('role-card-learner').click();
  await expect(page.getByTestId('role-select-submit')).toContainText('Mở hồ sơ Học viên');
});

test('E2E-AUTH-07: All 3 landings keep uniform Đăng nhập / Đăng ký header and lock registration roles to entry flow', async ({ page }) => {
  for (const landingUrl of ['/?skipIntro=1', '/learner?skipIntro=1', '/tutor?skipIntro=1']) {
    await page.goto(landingUrl);
    const header = page.locator('header.public-header');
    await expect(header.getByRole('link', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await expect(header.locator('.public-header__blue')).toHaveText('Đăng ký');
    await expect(header.getByRole('link', { name: 'Đăng ký làm Gia sư' })).toHaveCount(0);
  }

  await page.goto('/?skipIntro=1');
  await page.locator('header.public-header').getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await page.getByRole('link', { name: /Đăng ký Gia sư/i }).click();
  await expect(page).toHaveURL(/\/register\/start\?role=tutor$/);
  await expect(page.locator('header.public-header .public-brand small')).toHaveText('Nền tảng kết nối gia sư');

  await page.getByTestId('register-entry-new').click();
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/register\?role=tutor$/);
  await expect(page.locator('header.public-header .public-brand small')).toHaveText('Nền tảng kết nối gia sư');
  await expect(page.getByTestId('register-role-locked').locator('input')).toHaveValue('Gia sư');
  await expect(page.locator('#auth-accountType')).toHaveCount(0);

  await page.getByTestId('register-role-locked').getByRole('link', { name: 'Quay lại trang chủ' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('book-intro-overlay')).toHaveCount(0);

  await page.locator('header.public-header').getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await page.getByRole('link', { name: /Đăng ký Người học/i }).click();
  await expect(page).toHaveURL(/\/register\/start$/);
  await page.getByTestId('register-entry-continue').click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.locator('#auth-accountType option[value="tutor"]')).toHaveCount(0);
  await expect(page.locator('#auth-accountType option')).toContainText(['Người học', 'Phụ huynh']);
});

test('E2E-AUTH-08: Guardian registration collects learner details & school and populates Bản cam kết Step 2', async ({ page }) => {
  await page.goto('/register');
  await page.locator('#auth-fullName').fill('Đỗ Quốc Khánh');
  await page.locator('#auth-accountType').selectOption('parent');
  await page.locator('#auth-username').fill('dqkhanh_parent');
  await page.locator('#auth-phone').fill('0938111222');
  await page.locator('#auth-email').fill('dqkhanh.parent@example.test');
  await page.locator('#auth-address').fill('Quận 3, TP. Hồ Chí Minh');
  await page.locator('#auth-password').fill('parentDemo123');
  await page.locator('#auth-confirmPassword').fill('parentDemo123');

  const fieldset = page.getByTestId('learner-profile-fieldset');
  await expect(fieldset).toBeVisible();
  await fieldset.locator('#lgc-learner-relationship').selectOption('Mẹ');
  await fieldset.locator('#lgc-student-fullname').fill('Nguyễn Gia Hân');
  await fieldset.locator('#lgc-learner-grade').selectOption('Lớp 8');

  const firstSchoolBtn = fieldset.getByTestId('school-tree-select').locator('.lgc-tree__item-btn').first();
  const schoolName = (await firstSchoolBtn.locator('.lgc-tree__item-name').innerText()).trim();
  await firstSchoolBtn.click();

  await page.getByTestId('register-continue-consent-btn').click();
  const modal = page.getByTestId('sequential-consent-modal');
  await expect(modal).toBeVisible();

  const scroll = page.getByTestId('consent-scroll-container');
  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event('scroll'));
  });
  await page.getByTestId('consent-terms-checkbox').check();
  await page.getByTestId('consent-next-step-btn').click();

  await expect(modal).toContainText('Bản cam kết Chủ tài khoản Người học / Phụ huynh');
  await expect(modal).toContainText('Đỗ Quốc Khánh');
  await expect(modal).toContainText('Mẹ');
  await expect(modal).toContainText('Nguyễn Gia Hân');
  await expect(modal).toContainText('Lớp 8');
  await expect(modal).toContainText(schoolName);
  await expect(modal).not.toContainText('..........................');
});

test('E2E-AUTH-09: Newly registered Learner & Tutor start unverified for fullName and birthDate until eKYC', async ({ page }) => {
  await resetDemo(page);

  // 1. Register new Learner and verify /learner/profile + /learner/dashboard show Chưa xác minh
  await page.goto('/register');
  await page.locator('#auth-fullName').fill('Lê Hoàng Nam');
  await page.locator('#auth-accountType').selectOption('learner');
  await page.locator('#auth-username').fill('lhnam_unverified');
  await page.locator('#auth-phone').fill('0938222444');
  await page.locator('#auth-email').fill('lhnam.unverified@example.test');
  await page.locator('#auth-address').fill('Quận 5, TP. Hồ Chí Minh');
  await page.locator('#auth-password').fill('learnerDemo123');
  await page.locator('#auth-confirmPassword').fill('learnerDemo123');

  await page.getByTestId('register-continue-consent-btn').click();
  const modal = page.getByTestId('sequential-consent-modal');
  await expect(modal).toBeVisible();
  const scroll = page.getByTestId('consent-scroll-container');
  await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
  await page.getByTestId('consent-terms-checkbox').check();
  await page.getByTestId('consent-next-step-btn').click();
  await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
  await page.getByTestId('consent-commitment-checkbox').check();
  await page.getByTestId('consent-final-confirm-btn').click();

  await expect(page).toHaveURL(/\/learner\/search$/);

  await page.goto('/learner/profile');
  await expect(page.getByTestId('learner-name-verification-status')).toContainText('Chưa xác minh');
  await expect(page.getByTestId('learner-dob-verification-status')).toContainText('Chưa xác minh');

  await page.goto('/learner/dashboard');
  await expect(page.getByTestId('dashboard-kyc-verification-status')).toContainText('KYC chưa xác minh');

  // 2. Logout, register new Tutor, and verify /tutor/profile shows Chưa xác minh for fullName & birthDate
  await logout(page);
  await page.goto('/register?role=tutor');
  await page.locator('#auth-fullName').fill('Phạm Thảo Vy');
  await page.locator('#auth-username').fill('ptvy_unverified');
  await page.locator('#auth-phone').fill('0938333555');
  await page.locator('#auth-email').fill('ptvy.unverified@example.test');
  await page.locator('#auth-address').fill('Quận Bình Thạnh, TP. Hồ Chí Minh');
  await page.locator('#auth-password').fill('tutorDemo123');
  await page.locator('#auth-confirmPassword').fill('tutorDemo123');

  const occ = page.getByTestId('tutor-occupation-fieldset');
  await occ.locator('[data-occupation-branch="other"]').click();
  await occ.locator('#lgc-custom-occupation').fill('Gia sư Toán THPT');
  await occ.locator('#lgc-custom-workplace').fill('Dạy tự do tại TP.HCM');

  await page.getByTestId('register-continue-consent-btn').click();
  await expect(modal).toBeVisible();
  await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
  await page.getByTestId('consent-terms-checkbox').check();
  await page.getByTestId('consent-next-step-btn').click();
  await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')); });
  await page.getByTestId('consent-commitment-checkbox').check();
  await page.getByTestId('consent-final-confirm-btn').click();

  await expect(page).toHaveURL(/\/tutor\/dashboard$/);
  await page.goto('/tutor/profile');
  await expect(page.getByTestId('tutor-name-verification-status')).toContainText('Chưa xác minh');
  await expect(page.getByTestId('tutor-dob-verification-status')).toContainText('Chưa xác minh');
  await expect(page.locator('#tutor-dob-input')).toHaveValue('1998-05-15');
});
