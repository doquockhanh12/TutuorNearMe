import { test, expect } from '@playwright/test';
import { createDemoState, holdEscrowDeposit, confirmSessionCompletion, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { resetDemo, login, fixedTime } from './demoHelpers.js';
import { saveLearningRecord } from '../../src/features/domain/learning.js';

const seed = () => createDemoState(fixedTime);
const withdrawal = page => page.getByRole('button', { name: 'Rút về ngân hàng', exact: true });

test('UI-COMP-T01 Tutor Wallet resolves the canonical account balance', async ({ page }) => {
  const state = seed();
  await resetDemo(page, { state });
  await login(page, 'giabao', '/tutor/wallet');
  await expect(page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(`${state.wallets['demo-tutor'].availableBalance.toLocaleString('vi-VN')} đ`, { timeout: 20000 });
  await expect(withdrawal(page)).toBeEnabled();
});

// Controlled compatibility state isolates modal behavior from T01. Both stable
// identity keys reference existing approved wallet data; the fixture is untouched.
async function openPayout(page) {
  const state = seed();
  state.wallets['quoc-bao'] = structuredClone(state.wallets['demo-tutor']);
  await resetDemo(page, { state });
  await login(page, 'giabao', '/tutor/wallet');
  await expect(withdrawal(page)).toBeVisible({ timeout: 20000 });
  await withdrawal(page).click();
  const dialog = page.getByRole('dialog', { name: 'Rút tiền khỏi ví DEMO' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('UI-COMP-T02 payout dialog receives keyboard focus', async ({ page }) => {
  const dialog = await openPayout(page);
  expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
});

test('UI-COMP-T02 Escape closes payout dialog and returns focus', async ({ page }) => {
  const dialog = await openPayout(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(withdrawal(page)).toBeFocused();
});

test('UI-COMP-T03 payout bank account input has an associated visible label', async ({ page }) => {
  const dialog = await openPayout(page);
  await expect(dialog.getByRole('textbox', { name: 'Số tài khoản ngân hàng *:' })).toBeVisible();
});

test('UI-COMP-T04 accidental click does not activate the three-second SOS action', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/classes/seed-0');
  const count = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).safetyLogs.length, DOMAIN_STORAGE_KEY);
  const before = await count();
  await page.getByRole('button', { name: 'SOS KHẨN CẤP', exact: true }).click();
  expect(await count()).toBe(before);
});

test('UI-COMP-T05 SOS explicitly discloses local simulation instead of claiming real SMS or GPS delivery', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'giabao', '/tutor/classes/seed-0');
  const count = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).safetyLogs.length, DOMAIN_STORAGE_KEY);
  const before = await count();
  const trigger = page.getByRole('button', { name: 'SOS KHẨN CẤP', exact: true });
  await trigger.hover(); await page.mouse.down();
  await page.clock.runFor(3100); await page.mouse.up();
  await expect(page.getByRole('status').filter({hasText:'Không có SMS hoặc vị trí được gửi đi.'})).toBeVisible();
  expect(await count()).toBe(before + 1);
});

test('UI-COMP-T06 another Tutor cannot see canonical Tutor private applications', async ({ page }) => {
  const state = seed();
  const user = state.users.find(u => u.role === 'tutor' && u.id !== 'demo-tutor');
  expect(user).toBeTruthy();
  await resetDemo(page, { state, user });
  await page.goto('/tutor/find-students');
  await page.getByRole('tab', { name: /Đơn ứng tuyển của tôi/ }).click();
  await expect(page.locator('.my-proposal-card')).toHaveCount(state.proposals.filter(p => p.tutorId === user.id).length);
});

test('UI-COMP-T07 another Tutor cannot read canonical Tutor private notifications', async ({ page }) => {
  const state = seed();
  const user = state.users.find(u => u.role === 'tutor' && u.id !== 'demo-tutor');
  expect(user).toBeTruthy();
  await resetDemo(page, { state, user });
  await page.goto('/tutor/dashboard');
  await page.getByRole('button', { name: 'Thông báo', exact: true }).click();
  for (const notification of state.notifications.filter(n => n.recipientId === 'demo-tutor')) {
    await expect(page.getByText(notification.message, { exact: true })).toHaveCount(0);
  }
});

test('UI-COMP-T08 completing a funded Lesson disburses its linked escrow exactly once', async ({ page }) => {
  // Four actual weekly lessons, held funds and on-time material are created by
  // the same Demo actions used by the UI. The test clock does not touch real data.
  const RealDate = Date;
  let clock = RealDate.parse('2026-10-01T00:00:00+07:00');
  let state; let escrowId; let learner; let tutor;
  const dates = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'];
  const ids = dates.map((_, index) => 't08-lesson-' + (index + 1));
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  };
  try {
    state = createDemoState(new Date());
    learner = state.users.find(item => item.id === 'demo-learner');
    tutor = state.users.find(item => item.id === 'demo-tutor');
    const profile = state.profiles.find(item => item.accountId === tutor.id);
    const lessons = dates.map((date, index) => ({ id: ids[index], date, start: 1080, end: 1140,
      courseId: 't08-course', classPostId: 't08-post', learnerId: learner.id, tutorId: profile.id,
      learner: learner.fullName, subject: 'Toán T08', sessionFee: 55000, sessionIndex: index + 1,
      totalSessions: 4, status: 'confirmed', materials: [] }));
    state = { ...state, lessons: [...state.lessons, ...lessons],
      fourWeekCourses: [...state.fourWeekCourses, { id: 't08-course', totalSessions: 4 }],
      wallets: { ...state.wallets, [learner.id]: { ...state.wallets[learner.id], availableBalance: 1000000 } } };
    const funded = holdEscrowDeposit(state, { learnerId: learner.id, tutorId: tutor.id, lessonIds: ids,
      classPostId: 't08-post', amount: 220000, sessionCount: 4, feePerSession: 55000 });
    expect(funded.error).toBeFalsy();
    state = funded.state;
    escrowId = funded.escrowId;
    for (let i = 0; i < ids.length; i += 1) {
      clock = RealDate.parse(dates[i] + 'T17:00:00+07:00');
      const saved = saveLearningRecord(state, tutor, ids[i], { materials: [{ name: 'lesson.txt',
        type: 'text/plain', dataUrl: 'data:text/plain;base64,SG9tZXdvcmsgYW5kIGxlc3NvbiBtYXRlcmlhbA==', kind: 'main' }] });
      expect(saved.ok).toBe(true);
      state = saved.state;
      if (i < ids.length - 1) {
        clock = RealDate.parse(dates[i] + 'T19:01:00+07:00');
        const result = confirmSessionCompletion(state, learner, ids[i], {}, new Date());
        expect(result.ok).toBe(true);
        state = result.state;
      }
    }
  } finally { globalThis.Date = RealDate; }
  const tutorBalance = state.wallets[tutor.id].availableBalance;
  const escrowBalance = state.wallets[learner.id].escrowBalance;
  await resetDemo(page, { state, referenceTime: new Date('2026-10-26T19:01:00+07:00') });
  await login(page, 'giabao', '/tutor/timetable');
  await page.getByRole('button', { name: /Toán T08.*Buổi 4\/4/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
  await dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' }).click();
  await expect(dialog).toContainText(/ghi nhận xác nhận/i);
  let after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  expect(after.escrowTransactions.find(e => e.id === escrowId).status).toBe('held');
  expect(after.wallets[tutor.id].availableBalance).toBe(tutorBalance);
  expect(after.wallets[learner.id].escrowBalance).toBe(escrowBalance);
  const confirmed = confirmSessionCompletion(after, learner, ids[3], {}, new Date('2026-10-26T19:02:00+07:00'));
  expect(confirmed.ok).toBe(true);
  await page.evaluate(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key: DOMAIN_STORAGE_KEY, value: confirmed.state});
  await page.reload();
  await page.clock.setSystemTime(new Date('2026-10-27T19:01:00+07:00'));
  await page.clock.runFor(60000);
  await expect.poll(async () => page.evaluate(({key, escrowId}) => JSON.parse(localStorage.getItem(key)).escrowTransactions.find(e => e.id === escrowId).classCloseoutAt, {key: DOMAIN_STORAGE_KEY, escrowId})).toBeTruthy();
  after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  expect(after.escrowTransactions.find(e => e.id === escrowId).status).toBe('held');
  await page.clock.setSystemTime(new Date('2026-10-28T19:03:00+07:00'));
  await page.clock.runFor(60000);
  await expect.poll(async () => page.evaluate(({key, escrowId}) => JSON.parse(localStorage.getItem(key)).escrowTransactions.find(e => e.id === escrowId).status, {key: DOMAIN_STORAGE_KEY, escrowId})).toBe('disbursed');
  after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  expect(after.wallets[tutor.id].availableBalance).toBe(tutorBalance + 198000);
  expect(after.wallets[learner.id].escrowBalance).toBe(escrowBalance - 220000);
  expect(after.wallets[tutor.id].ledger.filter(tx => tx.type === 'lesson_disbursed' && tx.refId === escrowId)).toHaveLength(1);
  await page.clock.runFor(60000);
  after = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  expect(after.wallets[tutor.id].ledger.filter(tx => tx.type === 'lesson_disbursed' && tx.refId === escrowId)).toHaveLength(1);
});

test('UI-COMP-T09 Tutor navigation preserves a direct route to the approved Income screen', async ({ page }) => {
  await resetDemo(page); await login(page, 'giabao', '/tutor/dashboard');
  const income = page.locator('.tutor-stitch-footer a[href="/tutor/wallet?tab=income"]');
  await expect(income).toHaveCount(1);
  await income.click();
  await expect(page).toHaveURL(/\/tutor\/wallet\?tab=income$/);
});

test('AUDIT core direct request remains shared through Tutor acceptance and Learner confirmation', async ({ page }) => {
  await resetDemo(page);
  await login(page, 'minhanh', '/tutors/quoc-bao');
  await page.locator('#profile-subjects').getByRole('button', { name: 'Tiếng Anh', exact: true }).click();
  await page.locator('#profile-subjects').getByRole('button', { name: 'THPT', exact: true }).click();
  await page.locator('#profile-calendar input[type=checkbox]').first().check();
  await page.locator('#profile-location').getByRole('button', { name: 'Online', exact: true }).click();
  await page.getByLabel('Mong muốn học tập *').fill('Kiểm tra luồng yêu cầu trực tiếp');
  await page.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }).click();
  await expect(page).toHaveURL(/\/requests\/[^/]+$/);
  const requestId = new URL(page.url()).pathname.split('/').at(-1);
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), DOMAIN_STORAGE_KEY);
  const { logout } = await import('./demoHelpers.js');
  await logout(page); await login(page, 'giabao', '/tutor/requests');
  await page.locator(`a[href="/tutor/requests/${requestId}"]`).click();
  await page.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }).click();
  await expect(page.getByText('Đã chấp thuận điều kiện · Chờ giữ học phí')).toBeVisible();
  const consented = await read();
  expect(consented.requests.find(item => item.id === requestId).status).toBe('pending');
  expect(consented.lessons.filter(item => item.requestId === requestId)).toHaveLength(0);
  const available = consented.wallets['demo-learner'].availableBalance;
  await logout(page); await login(page, 'minhanh', `/requests/${requestId}`);
  await page.getByRole('button', { name: 'Xác nhận giữ học phí', exact: true }).click();
  await page.clock.runFor(2500);
  await expect.poll(async () => (await read()).requests.find(item => item.id === requestId).status).toBe('accepted');
  const bound = await read(), req = bound.requests.find(item => item.id === requestId);
  expect(bound.lessons.filter(item => item.requestId === requestId)).toHaveLength(req.totalSessions);
  expect(req.totalSessions).toBe(4);
  expect(bound.wallets['demo-learner'].availableBalance).toBe(available - req.sessionFee * req.totalSessions);
  expect(bound.wallets['demo-learner'].ledger.filter(tx => tx.refId === req.funding.escrowId && tx.type === 'escrow_hold')).toHaveLength(1);
  await page.reload();
  expect((await read()).wallets['demo-learner'].ledger.filter(tx => tx.refId === req.funding.escrowId && tx.type === 'escrow_hold')).toHaveLength(1);
});
