// Actual UI mutations against the pinned Staging backend; no routes are mocked.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium, expect } from '@playwright/test';
import { stagingEvidencePng } from '../../../api/test/staging-completion-e2e.mjs';
const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const dotenv = require('dotenv');
const root = new URL('../../../../', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('artifacts/staging-test/full-run.local.json', root)));
assert.equal(manifest.projectRef, 'axluynjbepziayabjlnv');
const run = process.env.TNM_E2E_RUN ?? 'p0-closeout-20261019T052200'; assert.match(run, /^p0-closeout-[A-Za-z0-9_-]{6,80}$/);
const objects = JSON.parse(fs.readFileSync(new URL(`artifacts/staging-test/${run}/objects.json`, root)));
const adminSecrets = dotenv.parse(fs.readFileSync(new URL('apps/api/.env.staging.admin-tests.local', root)));
const dir = new URL(`artifacts/staging-test/${run}/browser-closeout/`, root); fs.mkdirSync(dir, { recursive: true });
const checks = [], sessions = [], responses = [], browser = await chromium.launch({ headless: true });
const base = 'http://127.0.0.1:5173';
const record = (label, result = 'PASS', extra = {}) => { checks.push({ at: new Date().toISOString(), label, result, ...extra }); console.log(`${result} ${label}`); };
async function login(role, email) {
  const account = role === 'admin' ? { email: adminSecrets.AUTH_STAGING_ADMIN02_EMAIL, password: adminSecrets.AUTH_STAGING_ADMIN02_PASSWORD }
    : manifest.accounts.find(x => x.email === (email ?? `tnm-stage-${role}02@example.test`)); assert.ok(account?.password);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, timezoneId: 'Asia/Ho_Chi_Minh' });
  const page = await context.newPage(); sessions.push({ role, page, context });
  page.on('pageerror', error => record(`${role}: uncaught browser error`, 'FAIL', { name: error.name }));
  page.on('response', response => { const url = new URL(response.url()); if (url.pathname.startsWith('/api/')) responses.push({ actor: account.email,
    method: response.request().method(), path: url.pathname, status: response.status(), requestId: response.headers()['x-request-id'] }); });
  await page.goto(`${base}/login`); await page.getByPlaceholder('Nhập địa chỉ email').fill(account.email);
  await page.getByPlaceholder('Nhập mật khẩu', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL(url => url.pathname !== '/login', { timeout: 45000 });
  record(`${account.email}: genuine UI login`); return page;
}
async function wallet(page) { const response = await page.context().request.get(`${base}/api/wallet/me`); assert.equal(response.status(), 200); return response.json(); }
async function screenshot(page, label) {
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 1050 });
    await page.screenshot({ path: new URL(`${label}-${width}.png`, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: true });
    if (width === 320) await page.screenshot({ path: new URL(`${label}-320-viewport.png`, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: false });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  }
  await page.setViewportSize({ width: 1440, height: 1050 }); record(`${label}: four responsive screenshots without page overflow`);
}
async function openLesson(page, role, fixture) {
  await page.goto(`${base}/${role}/${role === 'tutor' ? 'timetable' : 'schedule'}`);
  const weeks = await page.evaluate(iso => { const monday = value => { const d = new Date(value); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
    return Math.round((monday(new Date()) - monday(iso)) / 604800000); }, fixture.starts_at);
  assert.ok(Math.abs(weeks) <= 52);
  for (let i = 0; i < Math.abs(weeks); i++) await page.getByRole('button', { name: weeks > 0 ? 'Tuần trước' : 'Tuần sau', exact: true }).click();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(fixture.starts_at));
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).format(new Date(fixture.starts_at));
  await page.getByRole('button', { name: new RegExp(`${date} ${time}`) }).click({ timeout: 30000 });
  const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
  await expect(panel.getByRole('status')).not.toHaveText('Đang tải trạng thái xác nhận…', { timeout: 30000 }); return panel;
}
try {
  if (process.argv.includes('--booking-wallet') || process.argv.includes('--payout-only')) {
    const learner = await login('learner'), tutor = await login('tutor'), id = objects.uiBooking.requestId;
    if (!process.argv.includes('--payout-only')) {
    await learner.goto(`${base}/requests/${id}`);
    const funding = learner.getByRole('region', { name: 'Học phí yêu cầu học' });
    await expect(funding.getByRole('heading')).toContainText('Chưa thanh toán', { timeout: 30000 });
    await tutor.goto(`${base}/tutor/requests/${id}`); await expect(tutor.getByRole('button', { name: 'Nhận yêu cầu', exact: true })).toBeDisabled({ timeout: 30000 });
    await funding.getByRole('checkbox').check();
    const paid = learner.waitForResponse(x => x.url().endsWith(`/requests/${id}/fund`) && x.request().method() === 'POST');
    await funding.getByRole('button', { name: 'Xác nhận giữ toàn bộ học phí', exact: true }).dblclick(); assert.equal((await paid).status(), 200);
    await learner.reload(); await expect(learner.getByRole('region', { name: 'Học phí yêu cầu học' })).toContainText('Đã giữ', { timeout: 30000 });
    await tutor.reload(); const accept = tutor.getByRole('button', { name: 'Nhận yêu cầu', exact: true }); await expect(accept).toBeEnabled({ timeout: 30000 });
    const matched = tutor.waitForResponse(x => x.url().endsWith(`/requests/${id}/accept`) && x.request().method() === 'POST');
    tutor.once('dialog', dialog => dialog.accept());
    await accept.click(); assert.equal((await matched).status(), 200);
    await learner.reload(); await expect(learner.getByRole('heading', { name: 'Chi tiết yêu cầu học' })).toBeVisible();
    assert.equal(responses.filter(x => x.path.endsWith(`/requests/${id}/fund`) && x.method === 'POST').length, 1);
    record('UI explicit full funding, double-click protection, Tutor acceptance and authoritative reload', 'PASS', { requestId: id });
    await screenshot(learner, 'funded-booking');
    await learner.goto(`${base}/learner/wallet`); await expect(learner.locator('.wallet-sandbox')).toBeVisible();
    const before = BigInt((await wallet(learner)).data.find(x => x.currency === 'VND').balance_minor);
    await learner.getByRole('button', { name: 'Nạp tiền sandbox', exact: true }).click();
    const depositForm = learner.getByRole('form', { name: 'Nạp tiền sandbox' }); await depositForm.getByLabel('Số tiền VND').fill('1000');
    const intentResponse = learner.waitForResponse(x => x.url().endsWith('/api/payments/intents') && x.request().method() === 'POST');
    await depositForm.getByRole('button', { name: 'Gửi yêu cầu sandbox' }).click(); const intent = await (await intentResponse).json();
    await expect(learner.locator('.wallet-sandbox').getByRole('status')).toContainText('Đã nạp', { timeout: 30000 });
    assert.equal(BigInt((await wallet(learner)).data.find(x => x.currency === 'VND').balance_minor), before + 1000n);
    await learner.locator('.wallet-sandbox').getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    const row = learner.locator('.wallet-sandbox tbody tr').filter({ hasText: intent.id });
    await row.getByRole('button', { name: 'Hoàn tiền sandbox', exact: true }).click();
    const refund = learner.getByRole('form', { name: 'Yêu cầu hoàn tiền sandbox' });
    await refund.getByLabel('Lý do').fill(`${run}: synthetic UI deposit refunded in full; no bank provider.`);
    await refund.getByRole('button', { name: 'Gửi yêu cầu sandbox' }).click();
    await expect(learner.locator('.wallet-sandbox').getByRole('status')).toContainText('Đã hoàn', { timeout: 30000 });
    assert.equal(BigInt((await wallet(learner)).data.find(x => x.currency === 'VND').balance_minor), before);
    record('Learner UI actual sandbox deposit and owned full refund restore exact available balance', 'PASS', { paymentId: intent.id });
    }
    await tutor.goto(`${base}/tutor/wallet`); await expect(tutor.locator('.wallet-sandbox')).toBeVisible();
    await tutor.getByRole('button', { name: 'Yêu cầu rút sandbox', exact: true }).click();
    const payout = tutor.getByRole('form', { name: 'Yêu cầu rút sandbox' });
    await payout.getByLabel('Số tiền VND').fill('30000000'); await payout.getByRole('button', { name: 'Gửi yêu cầu sandbox' }).click();
    await expect(tutor.locator('.wallet-sandbox').getByRole('alert')).toContainText(/thu nhập|điều kiện|số dư/i, { timeout: 30000 });
    await payout.getByLabel('Số tiền VND').fill('10000'); await payout.getByRole('button', { name: 'Gửi yêu cầu sandbox' }).click();
    await expect(tutor.locator('.wallet-sandbox').getByRole('status')).toContainText('Đã chi sandbox', { timeout: 30000 });
    record('Tutor UI excludes 30m fixture funds; payout from confirmed earnings succeeds'); await screenshot(tutor, 'earnings-payout');
  } else if (process.argv.includes('--admin-refund-check')) {
    const state = JSON.parse(fs.readFileSync(new URL('ui-dispute-locked.json', dir)));
    assert.equal(state.lessonId, objects.uiDispute.id);
    const admin = await login('admin'); await admin.goto(`${base}/admin/finance`);
    const section = admin.locator('.admin-section').filter({ has: admin.getByRole('heading', { name: 'Tranh chấp học phí' }) });
    await section.getByRole('combobox', { name: /Trạng thái/ }).selectOption('refund');
    await section.locator('article').filter({ hasText: state.disputeId }).getByRole('button', { name: 'Xem bằng chứng và xử lý' }).click();
    await expect(section.getByRole('region').getByRole('status')).toContainText('Admin đã hoàn tiền', { timeout: 30000 });
    await section.getByRole('button', { name: /Xem ảnh minh chứng/ }).click(); await expect(section.getByRole('img')).toBeVisible({ timeout: 30000 });
    await expect(section.getByRole('button', { name: 'Xác nhận quyết định tài chính' })).toHaveCount(0);
    const response = await admin.context().request.get(`${base}/api/admin/finance/disputes/${state.disputeId}`);
    assert.equal(response.status(), 200); const persisted = await response.json();
    assert.equal(persisted.escrow.status, 'refunded'); assert.equal(persisted.dispute.status, 'refund');
    fs.writeFileSync(new URL('ui-admin-refund-reloaded.json', dir), JSON.stringify({ lessonId: state.lessonId, disputeId: state.disputeId,
      escrowStatus: persisted.escrow.status, disputeStatus: persisted.dispute.status, requestId: response.headers()['x-request-id'] }, null, 2));
    await screenshot(admin, 'admin-ui-refund');
    await admin.setViewportSize({ width: 320, height: 1050 });
    await section.getByRole('region').screenshot({ path: new URL('admin-refund-evidence-320.png', dir).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    record('Admin UI refund committed in prior mutation remains visible after fresh login, with private evidence and no repeat financial decision', 'PASS', { lessonId: state.lessonId, disputeId: state.disputeId });
  } else if (process.argv.includes('--participant-label')) {
    const learner = await login('learner'), fixture = objects.completionLessons.find(x => x.label === 'ui-approve');
    const result = await learner.context().request.get(`${base}/api/lessons/${fixture.id}`); assert.equal(result.status(), 200);
    const row = await result.json(), name = row.tutor_profiles.users_tutor_profiles_user_idTousers.display_name; assert.ok(name);
    await openLesson(learner, 'learner', fixture);
    await expect(learner.getByRole('dialog')).toContainText(`Gia sư: ${name}`, { timeout: 10000 });
    record('UI-P0-NAME-01: lesson participant display name comes from the authorized lesson API');
    await screenshot(learner, 'lesson-participant-name');
  } else if (process.argv.includes('--invalid-image')) {
    const tutor = await login('tutor', objects.uiDispute.tutorEmail), panel = await openLesson(tutor, 'tutor', objects.uiDispute);
    const before = responses.filter(x => /\/evidence\/upload-intent$/.test(x.path) && x.method === 'POST').length;
    await panel.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({ name: 'invalid-image.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG image') });
    await expect(panel.getByRole('alert')).toContainText('Không thể đọc ảnh', { timeout: 10000 });
    assert.equal(responses.filter(x => /\/evidence\/upload-intent$/.test(x.path) && x.method === 'POST').length, before);
    record('UI-P0-IMG-01: invalid PNG has actionable Vietnamese error and consumes no upload intent');
    await screenshot(tutor, 'invalid-image-message');
  } else if (process.argv.includes('--approval') || process.argv.includes('--dispute')) {
    const disputing = process.argv.includes('--dispute');
    const fixture = disputing ? objects.uiDispute : objects.completionLessons.find(x => x.label === 'ui-approve');
    assert.ok(Date.parse(fixture.ends_at) - Date.now() < 3700000, 'Fixture must end naturally within this run');
    while (Date.now() < Date.parse(fixture.ends_at) + 1500) {
      const remaining = Date.parse(fixture.ends_at) + 1500 - Date.now();
      console.log(`WAIT ${Math.ceil(remaining / 1000)}s for the real lesson end; server clock is unchanged`);
      await new Promise(resolve => setTimeout(resolve, Math.min(30000, remaining)));
    }
    const tutor = await login('tutor', fixture.tutorEmail), panel = await openLesson(tutor, 'tutor', fixture);
    await panel.getByLabel('Báo cáo kết quả buổi học').fill(`${run}: synthetic real UI report of completed exercises and agreed learning results.`);
    await panel.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({ name: 'synthetic-result.png', mimeType: 'image/png', buffer: stagingEvidencePng() });
    await expect(panel.getByRole('button', { name: /Xem ảnh minh chứng/ })).toBeVisible({ timeout: 30000 });
    await panel.getByRole('button', { name: 'Gửi Learner xác nhận', exact: true }).click();
    await expect(panel.getByRole('status')).toContainText('Chờ Learner xác nhận', { timeout: 30000 });
    const learner = await login('learner'), review = await openLesson(learner, 'learner', fixture);
    await review.getByRole('button', { name: /Xem ảnh minh chứng/ }).click(); await expect(review.getByRole('img')).toBeVisible({ timeout: 30000 });
    await review.getByLabel('Đánh giá việc hoàn thành').fill(`${run}: reviewed the submitted report and private image; ${disputing ? 'request independent Admin dispute review.' : 'confirm the agreed learning session completed.'}`);
    if (disputing) {
      await review.getByRole('button', { name: 'Phản đối · Khóa escrow', exact: true }).click();
      await expect(review.getByRole('status')).toContainText('Đang tranh chấp', { timeout: 30000 });
      await screenshot(learner, 'dispute-locked');
      const response = await learner.context().request.get(`${base}/api/lessons/${fixture.id}/completion`); const state = await response.json();
      assert.equal(state.escrow.status, 'disputed'); assert.equal(state.dispute.status, 'open');
      fs.writeFileSync(new URL('ui-dispute-locked.json', dir), JSON.stringify({ lessonId: fixture.id, escrowId: state.escrow.id, status: state.escrow.status, disputeId: state.dispute.id }, null, 2));
      const admin = await login('admin'); await admin.goto(`${base}/admin/finance`);
      const section = admin.locator('.admin-section').filter({ has: admin.getByRole('heading', { name: 'Tranh chấp học phí' }) });
      const row = section.locator('article').filter({ hasText: state.dispute.id }); await row.getByRole('button', { name: 'Xem bằng chứng và xử lý' }).click({ timeout: 30000 });
      await section.getByRole('button', { name: /Xem ảnh minh chứng/ }).click(); await expect(section.getByRole('img')).toBeVisible({ timeout: 30000 });
      await section.getByLabel('Lý do quyết định').fill(`${run}: independent Admin inspected report and evidence; full synthetic learner refund.`);
      const resolution = admin.waitForResponse(x => x.url().endsWith(`/disputes/${state.dispute.id}/resolve`) && x.request().method() === 'POST');
      await section.getByRole('button', { name: 'Xác nhận quyết định tài chính' }).click(); assert.equal((await resolution).status(), 201);
      await section.getByRole('combobox', { name: /Trạng thái/ }).selectOption('refund');
      await section.locator('article').filter({ hasText: state.dispute.id }).getByRole('button', { name: 'Xem bằng chứng và xử lý' }).click();
      await expect(section.getByRole('region').getByRole('status')).toContainText('Admin đã hoàn tiền', { timeout: 30000 });
      await screenshot(admin, 'admin-ui-refund'); record('Full Tutor upload → Learner contest → private Admin evidence review → atomic refund UI flow', 'PASS', { lessonId: fixture.id, disputeId: state.dispute.id });
    } else {
      await review.getByLabel('Điểm chất lượng (không bắt buộc)').selectOption('1'); await review.getByRole('checkbox').check();
      await review.getByRole('button', { name: 'Xác nhận và giải ngân escrow' }).click();
      await expect(review.getByRole('status')).toContainText('Đã xác nhận hoàn thành', { timeout: 30000 });
      await screenshot(learner, 'learner-ui-confirmed');
      await learner.reload(); await openLesson(learner, 'learner', fixture);
      record('Full Tutor private PNG/report → Learner assessment/explicit approval → settlement persisted after reload', 'PASS', { lessonId: fixture.id });
    }
  } else throw new Error('Select one explicit UI mutation phase');
} catch (error) {
  record('UI closeout failed', 'FAIL', { reason: error.name, assertion: error instanceof assert.AssertionError ? error.message.slice(0, 250) : undefined });
  for (const { role, page } of sessions) {
    const url = new URL(page.url());
    if (url.pathname !== '/login') { await page.screenshot({ path: new URL(`failure-${role}-${Date.now()}.png`, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: true });
      fs.writeFileSync(new URL(`failure-${role}-${Date.now()}.txt`, dir), (await page.locator('body').innerText()).slice(0, 16000)); }
  }
  process.exitCode = 1;
} finally {
  for (const { role, context } of sessions) {
    try { const csrf = await context.request.get(`${base}/api/auth/csrf/session`); if (csrf.ok()) { const { csrfToken } = await csrf.json();
      const logout = await context.request.post(`${base}/api/auth/logout`, { headers: { Origin: base, 'X-CSRF-Token': csrfToken } }); record(`${role}: UI logout`, logout.status() === 204 ? 'PASS' : 'FAIL', { status: logout.status() }); } } catch { record(`${role}: logout unconfirmed`, 'FAIL'); }
    await context.close();
  }
  await browser.close(); const stamp = Date.now();
  fs.writeFileSync(new URL(`checks-${stamp}.json`, dir), JSON.stringify({ project: manifest.projectRef, checks, responses }, null, 2));
}
