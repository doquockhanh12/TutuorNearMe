import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeOtpDigits } from '../src/components/otpInputUtils.js';
import { evaluatePasswordStrength } from '../src/components/passwordStrengthUtils.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(here, '../src');

test('OTP-026: sanitizeOtpDigits strips non-digits and clamps to 6 characters', () => {
  assert.equal(sanitizeOtpDigits('48-29 15'), '482915');
  assert.equal(sanitizeOtpDigits('ab-12345699'), '123456');
  assert.equal(sanitizeOtpDigits('123456789'), '123456');
  assert.equal(sanitizeOtpDigits('abc12d3'), '123');
  assert.equal(sanitizeOtpDigits(''), '');
  assert.equal(sanitizeOtpDigits(null), '');
});

test('PWD-036: evaluatePasswordStrength scores rules for 8-char and 12-char minimums', () => {
  const empty = evaluatePasswordStrength('', 8);
  assert.equal(empty.level, 0);
  assert.equal(empty.label, 'Nhập mật khẩu');
  assert.equal(empty.rules.every((r) => !r.ok), true);

  const weak = evaluatePasswordStrength('abc', 8);
  assert.equal(weak.level, 1);
  assert.equal(weak.label, 'Yếu');

  const fair = evaluatePasswordStrength('abc12345', 8);
  assert.equal(fair.level, 2);
  assert.equal(fair.label, 'Trung bình');
  assert.equal(fair.rules.find((r) => r.key === 'len').ok, true);
  assert.equal(fair.rules.find((r) => r.key === 'num').ok, true);

  const good = evaluatePasswordStrength('Abc12345', 8);
  assert.equal(good.level, 3);
  assert.equal(good.label, 'Khá');

  const strong = evaluatePasswordStrength('Abc12345!', 8);
  assert.equal(strong.level, 4);
  assert.equal(strong.label, 'Mạnh');
  assert.equal(strong.rules.every((r) => r.ok), true);

  const apiShort = evaluatePasswordStrength('Abc12345!', 12);
  assert.equal(apiShort.rules.find((r) => r.key === 'len').ok, false);
  assert.equal(apiShort.level, 3);

  const apiStrong = evaluatePasswordStrength('Abcdefgh123!', 12);
  assert.equal(apiStrong.rules.find((r) => r.key === 'len').ok, true);
  assert.equal(apiStrong.level, 4);
});

test('AUTH-UX-HYGIENE: #026 and #036 keep MIT license headers, dark-mode, reduced-motion, and scoped CSS', () => {
  const files = [
    { path: 'components/OtpCodeInput.jsx', license: '#026' },
    { path: 'components/OtpCodeInput.css', license: '#026', css: true, cls: '.u026' },
    { path: 'components/PasswordStrengthInput.jsx', license: '#036' },
    { path: 'components/PasswordStrengthInput.css', license: '#036', css: true, cls: '.u036' },
  ];

  for (const item of files) {
    const content = fs.readFileSync(path.join(webSrc, item.path), 'utf8');
    const firstLine = content.split(/\r?\n/)[0];
    assert.match(firstLine, new RegExp(`Lucian UX/UI Prompt ${item.license}.*MIT License`), `${item.path} must retain single-line license comment`);
    if (item.css) {
      assert.match(content, /:root\[data-theme="dark"\]/, `${item.path} must include explicit dark theme tokens`);
      assert.match(content, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, `${item.path} must support prefers-reduced-motion`);
      assert.doesNotMatch(content, /^\s*:root\s*\{/m, `${item.path} must keep tokens scoped inside ${item.cls}`);
    }
  }

  for (const globalCss of ['styles/tokens.css', 'styles/dark-mode.css', 'features/auth/auth.css']) {
    const css = fs.readFileSync(path.join(webSrc, globalCss), 'utf8');
    assert.doesNotMatch(css, /\.u026|\.u036/, `${globalCss} should not be polluted with .u026/.u036 rules`);
  }
});

test('AUTH-UNIFIED-COVERAGE: all OTP, registration, forgot/reset, and password-change screens reuse #026, #036, and PasswordEyeToggle', () => {
  const otpScreens = [
    'features/auth/PhoneAuthModal.jsx',
    'features/learner/LearnerAccountPanel.jsx',
    'features/learner/LearnerProfilePage.jsx',
    'features/auth/OnboardingPage.jsx',
    'features/auth/AccountSecurityPage.jsx',
    'features/auth/ResetPasswordPage.jsx',
  ];
  for (const rel of otpScreens) {
    const src = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    assert.match(src, /OtpCodeInput/, `${rel} must reuse OtpCodeInput (#026)`);
  }

  const strengthScreens = [
    'features/auth/RegistrationPage.jsx',
    'features/auth/ApiRegistrationPage.jsx',
    'features/auth/ResetPasswordPage.jsx',
    'features/auth/AccountSecurityPage.jsx',
    'features/super-admin/SuperAdminDashboard.jsx',
  ];
  for (const rel of strengthScreens) {
    const src = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    assert.match(src, /PasswordStrengthInput/, `${rel} must reuse PasswordStrengthInput (#036)`);
  }

  const eyeScreens = [
    'features/auth/LoginPage.jsx',
    'features/auth/RegistrationPage.jsx',
    'features/auth/ApiRegistrationPage.jsx',
    'features/auth/ResetPasswordPage.jsx',
    'features/auth/AccountSecurityPage.jsx',
    'features/super-admin/SuperAdminDashboard.jsx',
    'features/appeals/UserAppealsPage.jsx',
  ];
  for (const rel of eyeScreens) {
    const src = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    assert.match(src, /PasswordEyeToggle/, `${rel} must reuse shared PasswordEyeToggle (#036)`);
    assert.doesNotMatch(src, /<EyeOff\b/, `${rel} should not use static Lucide EyeOff on password inputs`);
  }

  const loginSrc = fs.readFileSync(path.join(webSrc, 'features/auth/LoginPage.jsx'), 'utf8');
  assert.doesNotMatch(loginSrc, /Đặt lại mật khẩu chưa có trong prototype/, 'LoginPage should route forgot password to unified ResetPasswordPage');
});
