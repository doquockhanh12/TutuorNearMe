import { expect, test } from '@playwright/test';
import { login, logout, resetDemo } from './demoHelpers.js';
import { demoReferenceData } from '../../src/data/demoReferenceData.js';

test.beforeEach(async ({ page }) => resetDemo(page));

async function createCanonicalOnlineRequest(page, goal) {
  await login(page, 'minhanh', '/tutors/quoc-bao');
  await page.locator('#profile-subjects').getByRole('button', { name: 'Tiếng Anh', exact: true }).click();
  await page.locator('#profile-subjects').getByRole('button', { name: 'THPT', exact: true }).click();
  await page.locator('#profile-calendar').getByRole('checkbox').first().check();
  await page.locator('#profile-location').getByRole('button', { name: 'Online', exact: true }).click();
  await page.getByLabel('Mong muốn học tập *').fill(goal);
  await page.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }).click();
  await expect(page).toHaveURL(/\/requests\/[^/]+$/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  await expect.poll(() => page.evaluate((requestId) => JSON.parse(localStorage.getItem('tnm.demo.domain.v1'))
    .requests.some((item) => item.id === requestId), id)).toBe(true);
  return id;
}

async function fundAfterTutorConsent(page, requestId) {
  await logout(page);
  await login(page, 'giabao', `/tutor/requests/${requestId}`);
  await page.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã chấp thuận điều kiện · Chờ giữ học phí' })).toBeVisible();
  await logout(page);
  await login(page, 'minhanh', `/requests/${requestId}`);
  const funding = page.getByRole('region', { name: 'Học phí yêu cầu học' });
  await funding.getByRole('checkbox').check();
  await funding.getByRole('button', { name: 'Xác nhận giữ toàn bộ học phí', exact: true }).click();
  await expect.poll(() => page.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem('tnm.demo.domain.v1'));
    const request = state.requests.find((item) => item.id === id);
    const lessons = state.lessons.filter((item) => item.requestId === id);
    return { status: request?.status, fundingStatus: request?.funding?.fundingStatus, lessonCount: lessons.length,
      allNotCompleted: lessons.every((lesson) => lesson.status !== 'completed') };
  }, requestId)).toEqual({ status: 'accepted', fundingStatus: 'bound', lessonCount: 4, allNotCompleted: true });
}

test('BUG-001 learner-created request appears for the canonical tutor and decision returns to learner', async ({ page }) => {
  const requestId = await createCanonicalOnlineRequest(page, 'Luyện giao tiếp');
  await logout(page);
  await login(page, 'giabao', '/tutor/requests');
  const requestLink = page.locator(`a[href="/tutor/requests/${requestId}"]`);
  await expect(requestLink).toBeVisible();
  await requestLink.click();
  await page.getByRole('button', { name: 'Chấp thuận điều kiện', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã chấp thuận điều kiện · Chờ giữ học phí' })).toBeVisible();
  const afterConsent = await page.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem('tnm.demo.domain.v1'));
    const request = state.requests.find((item) => item.id === id);
    return { status: request.status, consent: request.funding.consentStatus,
      funding: request.funding.fundingStatus,
      lessons: state.lessons.filter((item) => item.requestId === id).length };
  }, requestId);
  expect(afterConsent).toEqual({ status: 'pending', consent: 'approved', funding: 'unfunded', lessons: 0 });
  await logout(page);
  await login(page, 'minhanh', `/requests/${requestId}`);
  await expect(page.locator('main')).toContainText('Chờ giữ học phí');
  await page.getByRole('region', { name: 'Học phí yêu cầu học' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Xác nhận giữ toàn bộ học phí', exact: true }).click();
  await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).requests.find((item) => item.id === id)?.status, requestId)).toBe('accepted');
  const boundLessons = await page.evaluate((id) => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).lessons.filter((item) => item.requestId === id), requestId);
  expect(boundLessons).toHaveLength(4);
  expect(boundLessons.every((lesson) => lesson.status !== 'completed')).toBe(true);
});

test('BUG-002 learner cannot complete an accepted request', async ({ page }) => {
  await login(page, 'minhanh', '/requests/demo-02');
  await expect(page.getByRole('heading', { name: 'Tiếng Anh với Trần Gia Bảo' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Đã xác nhận');
  await expect(page.getByRole('button', { name: 'Đánh dấu đã học xong' })).toHaveCount(0);
});

test('BUG-013 missing legacy request areas do not imply an online lesson', async ({ page }) => {
  await login(page, 'minhanh', '/requests/demo-02');
  await expect(page.locator('main')).toContainText('Tại nhà');
  await expect(page.locator('main')).toContainText('Chưa cung cấp địa chỉ cụ thể');
  await expect(page.locator('main')).not.toContainText('Không yêu cầu khu vực — học online');
});

test('BUG-003 learner filters use canonical states with separate completed lesson presentation', async ({ page }) => {
  await login(page, 'minhanh', '/requests');
  await page.getByRole('button', { name: /Đang tìm \/ Chờ phản hồi/ }).click();
  await expect(page.getByRole('link', { name: 'Toán · Nguyễn Mai Anh', exact: true })).toBeVisible();
  await expect(page.locator('a[href="/requests/demo-02"]')).toHaveCount(0);
  await page.getByRole('button', { name: /Hoàn tất \/ Đã đóng/ }).click();
  const completedCard = page.locator('article.learner-owned-card').filter({ has: page.locator('a[href="/learner/classes/post-105"]') });
  await expect(completedCard).toContainText('Hoàn tất');
  await expect(completedCard.getByRole('progressbar', { name: '8 trong 8 buổi đã hoàn tất' })).toBeVisible();
  const completedRequest = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('tnm.demo.domain.v1'));
    const request = state.requests.find((item) => item.id === 'demo-03');
    const lessons = state.lessons.filter((item) => item.requestId === 'demo-03');
    return { requestStatus: request?.status, lessonStatuses: lessons.map((item) => item.status) };
  });
  expect(completedRequest.requestStatus).toBe('accepted');
  expect(completedRequest.lessonStatuses.length).toBeGreaterThan(0);
  expect(completedRequest.lessonStatuses.every((status) => status === 'completed')).toBe(true);
});

test('BUG-004 learner request and class badges expose distinct semantic tones', async ({ page }) => {
  await login(page, 'minhanh', '/requests/demo-01');
  await expect(page.locator('main .badge').filter({ hasText: 'Chờ phản hồi' })).toHaveClass(/badge--warning/);
  await page.getByRole('button', { name: 'Hủy yêu cầu' }).click();
  await expect(page.locator('main .badge').filter({ hasText: 'Đã hủy' })).toHaveClass(/badge--danger/);
  await logout(page);
  const requestId = await createCanonicalOnlineRequest(page, 'Kiểm tra sắc thái trạng thái yêu cầu');
  await expect(page.locator('main .badge').filter({ hasText: 'Chờ phản hồi' })).toHaveClass(/badge--warning/);
  await fundAfterTutorConsent(page, requestId);
  await expect(page.locator('main .badge').filter({ hasText: 'Đã xác nhận' })).toHaveClass(/badge--success/);
  await page.goto('/learner/classes/post-105');
  await expect(page.locator('main .badge').filter({ hasText: 'Hoàn tất' })).toHaveClass(/badge--info/);
});

for (const [decision, button, label, tone] of [['rejected','Từ chối','Đã từ chối','flow-error'], ['accepted','Chấp thuận điều kiện','Đã chấp thuận điều kiện · Chờ giữ học phí','tutor-stitch-badge--info']]) {
  test(`BUG-005 tutor ${decision} response feedback uses correct semantics`, async ({ page }) => {
    const requestId = decision === 'accepted'
      ? await createCanonicalOnlineRequest(page, 'Kiểm tra chấp thuận và giữ học phí riêng biệt')
      : 'req-1';
    if (decision === 'accepted') await logout(page);
    await login(page, 'giabao', `/tutor/requests/${requestId}`);
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: label })).toHaveClass(new RegExp(tone));
    if (decision === 'accepted') {
      const request = await page.evaluate((id) => JSON.parse(localStorage.getItem('tnm.demo.domain.v1')).requests.find((item) => item.id === id), requestId);
      expect(request.status).toBe('pending');
      expect(request.funding.consentStatus).toBe('approved');
      expect(request.funding.fundingStatus).toBe('unfunded');
    }
  });
}

test('BUG-006 tutor identity stays consistent across header dashboard profile and public profile', async ({ page }) => {
  await login(page, 'giabao', '/tutor/dashboard');
  await expect(page.getByRole('heading', { name: /Xin chào, Trần Gia Bảo/ })).toBeVisible();
  await expect(page.locator('#tutor-profile-summary')).toContainText('Trần Gia Bảo');
  await expect(page.getByRole('banner').getByRole('img', { name: 'Ảnh đại diện của Trần Gia Bảo' })).toBeVisible();
  await page.goto('/tutor/profile');
  await expect(page.getByLabel(/Họ và tên/)).toHaveValue('Trần Gia Bảo');
  await logout(page);
  await page.goto('/tutors/quoc-bao');
  await expect(page.getByRole('heading', { name: 'Trần Gia Bảo', exact: true })).toBeVisible();
});

test('BUG-007 tutor geography and public profile agree without rewriting request origins', async ({ page }) => {
  await login(page, 'giabao', '/tutor/profile');
  await expect(page.getByLabel('Địa chỉ giảng dạy cụ thể', { exact: true })).toHaveValue('Thủ Đức');
  await page.goto('/tutor/dashboard');
  await expect(page.locator('#tutor-profile-summary')).toContainText('Thủ Đức');
  await expect(page.locator('#tutor-profile-summary')).not.toContainText('Hà Nội');
});

test('BUG-008 functional tutor fees use session units and keep existing amounts', async ({ page }) => {
  await login(page, 'giabao', '/tutor/dashboard');
  await expect(page.locator('#tutor-profile-summary')).toContainText('220.000đ / buổi');
  await expect(page.locator('main')).not.toContainText('/giờ');
  const requestFee = demoReferenceData.requests.find((r) => r.id === 'req-1').sessionFee;
  await expect(page.locator('.reference-request').first()).toContainText(`${requestFee.toLocaleString('vi-VN')}đ / buổi`);
  await page.goto('/tutor/find-students');
  await expect(page.getByRole('combobox', { name: 'Học phí tối đa / buổi', exact: true })).toHaveValue('500000');
  await page.getByText('Bộ lọc nâng cao · Chọn nhiều môn và khu vực', { exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Học phí tối thiểu' })).toHaveAttribute('aria-valuetext', /mỗi buổi/);
});

test('BUG-003 tutor sees learner cancellation as cancelled rather than rejected', async ({ page }) => {
  await login(page, 'minhanh', '/requests/demo-01');
  await page.getByRole('button', { name: 'Hủy yêu cầu' }).click();
  // demo-01 belongs to another public Tutor; use the canonical Tutor's request flow.
  const id = await createCanonicalOnlineRequest(page, demoReferenceData.requests[0].goal);
  await expect(page).toHaveURL(new RegExp(`/requests/${id}$`));
  await page.getByRole('button', { name: 'Hủy yêu cầu' }).click();
  await logout(page);
  await login(page, 'giabao', `/tutor/requests/${id}`);
  await expect(page.locator('main .badge')).toHaveText('Đã hủy');
  await expect(page.locator('main .badge')).toHaveClass(/badge--danger/);
  await expect(page.getByRole('button', { name: 'Nhận yêu cầu', exact: true })).toHaveCount(0);
  await page.goto('/tutor/requests');
  await expect(page.locator(`a[href="/tutor/requests/${id}"]`)).toContainText('Đã hủy');
});

test('BUG-009 dashboard pending total matches the same tutor inbox after decision', async ({ page }) => {
  await login(page, 'giabao', '/tutor/requests');
  await page.getByRole('button', { name: 'Chờ phản hồi', exact: true }).click();
  const count = await page.locator('.tutor-request-row').count();
  expect(count).toBeGreaterThan(0);
  await page.goto('/tutor/dashboard');
  await expect(page.getByRole('heading', { name: `Yêu cầu học mới (${count})` })).toBeVisible();
  await expect(page.locator('.reference-stat').filter({ hasText: 'Yêu cầu học mới' }).locator('strong')).toHaveText(String(count));
  await page.goto('/tutor/requests/req-1');
  await page.getByRole('button', { name: 'Từ chối', exact: true }).click();
  await page.goto('/tutor/dashboard');
  await expect(page.getByRole('heading', { name: `Yêu cầu học mới (${count - 1})` })).toBeVisible();
});

test('BUG-010 learner cannot select past-week or ended-today sessions', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-10-05T18:00:00+07:00'));
  await login(page, 'minhanh', '/tutors/gia-huy');
  await page.getByRole('button', { name: 'Tuần trước', exact: true }).click();
  const pastWeekSessions = page.locator('.profile-session-table button');
  expect(await pastWeekSessions.count()).toBeGreaterThan(0);
  for (const button of await pastWeekSessions.all()) await expect(button).toBeDisabled();
  await page.getByRole('button', { name: 'Trở về hiện tại' }).click();
  await expect(page.getByRole('heading', { name: 'Lịch rảnh trong tuần' })).toBeVisible();
  await expect(page.getByRole('button', { name: /06\/10.*19:00–20:30/ })).toBeEnabled();
  await page.clock.setSystemTime(new Date('2026-10-06T20:31:00+07:00'));
  await page.goto('/tutors/gia-huy');
  await expect(page.getByRole('button', { name: /06\/10.*19:00–20:30/ })).toBeDisabled();
});

test('BUG-012 tutor private address remains owner-only while public offering data stays intact', async ({ page }) => {
  const offering = demoReferenceData.tutorOfferings.find((item) => item.id === 'cls-ielts-65-speaking-writing');
  const privateAddress = 'PRIVATE-ADDRESS-DO-NOT-PUBLISH-2026';
  await login(page, 'minhanh', '/tutors/quoc-bao');
  await page.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click();
  await logout(page);
  await login(page, 'giabao', '/tutor/profile');
  await page.getByLabel('Địa chỉ giảng dạy cụ thể', { exact: true }).fill(privateAddress);
  await page.getByRole('button', { name: 'Lưu hồ sơ demo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu hồ sơ' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Địa chỉ giảng dạy cụ thể', { exact: true })).toHaveValue(privateAddress);
  await logout(page);
  await login(page, 'minhanh', '/tutors/quoc-bao');
  await expect(page.getByRole('heading', { name: 'Trần Gia Bảo', exact: true })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(privateAddress);
  await expect(page.locator('#profile-subjects')).toContainText(offering.subject);
  for (const level of offering.levels) await expect(page.locator('#profile-subjects')).toContainText(level);
  await expect(page.locator('.profile-identity__action')).toContainText(offering.price.toLocaleString('vi-VN'));
  await expect(page.locator('.profile-identity__action')).toContainText(`${offering.sessionMinutes} phút / buổi`);
  await expect(page.locator('main')).toContainText(offering.intro);
  await expect(page.locator('.profile-distance-note')).toContainText('Thủ Đức');
  await page.goto('/learner/dashboard');
  const savedTutor = page.locator('#saved-tutors a[href="/tutors/quoc-bao"]');
  await expect(savedTutor).toContainText('Trần Gia Bảo');
  await expect(savedTutor).not.toContainText(privateAddress);
  await page.goto('/learner/search');
  const searchResults = page.getByRole('region', { name: 'Kết quả tìm gia sư' });
  await expect(searchResults.getByRole('heading', { name: 'Trần Gia Bảo' })).toHaveCount(2);
  await expect(searchResults).toContainText(offering.title);
  await expect(searchResults).toContainText(offering.price.toLocaleString('vi-VN'));
  await expect(searchResults).not.toContainText(privateAddress);
  await page.reload();
  await page.goto('/tutors/quoc-bao');
  await expect(page.getByRole('heading', { name: 'Trần Gia Bảo', exact: true })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(privateAddress);
});

test('BUG-014 future lesson has notes but no Tutor confirmation before its response window', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-10-06T12:00:00+07:00'));
  await login(page, 'giabao', '/tutor/timetable');
  await page.getByRole('button', { name: /Toán Nguyễn Minh Anh · Buổi 2\/12 2026-10-07/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
  await expect(dialog).toContainText('Đã xác nhận');
  await expect(dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' })).toHaveCount(0);
  await expect(dialog.getByLabel('Ghi chú cho lớp học')).toBeVisible();
});

for (const [subject, learner, sessionIndex, date, now] of [
  ['Toán', 'Nguyễn Minh Anh', 1, '2026-10-05', '2026-10-05T16:00:00+07:00'],
  ['Tiếng Anh', 'Nguyễn Minh Anh', 8, '2026-11-21', '2026-11-21T20:01:00+07:00'],
]) {
  test(`BUG-014 eligible ${subject} lesson records Tutor confirmation without finalizing outcome`, async ({ page }) => {
    await page.clock.setSystemTime(new Date(now));
    await login(page, 'giabao', '/tutor/timetable');
    await page.getByRole('button', { name: new RegExp(`${subject} ${learner} · Buổi ${sessionIndex}\\/12 ${date}`) }).click();
    const dialog = page.getByRole('dialog', { name: 'Chi tiết lớp học' });
    const note = `Completion note ${subject} ${date}`;
    await dialog.getByLabel('Ghi chú cho lớp học').fill(note);
    await dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' }).click();
    await expect(dialog.getByRole('status').filter({ hasText: 'Đã ghi nhận xác nhận của gia sư' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Đánh dấu hoàn tất' })).toHaveCount(0);
    await expect(dialog.getByLabel('Ghi chú cho lớp học')).toHaveValue(note);
    const stateAfterTutorConfirmation = await page.evaluate(({subject, date, sessionIndex}) => {
      const state = JSON.parse(localStorage.getItem('tnm.demo.domain.v1'));
      return state.lessons.find((lesson) => lesson.subject === subject && lesson.date === date && lesson.sessionIndex === sessionIndex);
    }, { subject, date, sessionIndex });
    expect(stateAfterTutorConfirmation.tutorConfirmedCompletedAt).toBeTruthy();
    expect(stateAfterTutorConfirmation.status).not.toBe('completed');
    expect(stateAfterTutorConfirmation.notes).toBe(note);
    await page.reload();
    await page.getByRole('button', { name: new RegExp(`${subject} ${learner} · Buổi ${sessionIndex}\\/12 ${date}`) }).click();
    await expect(page.getByLabel('Ghi chú cho lớp học')).toHaveValue(note);
  });
}
