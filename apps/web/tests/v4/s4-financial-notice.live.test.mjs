import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';
import {
  db, deposit, launchedOfferings, learner, live, post, responseFor, total, tutor,
} from './s2-learner-direct-fixture.mjs';
import { signIn } from './s2-live/marketplace-fixture.mjs';

const bell = page => page.getByRole('button', { name: 'Thông báo', exact: true });
const panel = page => page.getByRole('region', { name: 'Thông báo của bạn' });
const item = (page, title) => panel(page).locator('.u408-notif-item', { hasText: title });

async function openNotices(page) {
  await bell(page).click();
  await expect(panel(page)).toHaveClass(/is-open/);
}

async function clickNotice(page, id, title, targetPath) {
  const marked = responseFor(page, 'PATCH', `/api/notifications/${id}/read`);
  await item(page, title).click();
  expect((await marked).status()).toBe(200);
  await expect(page).toHaveURL(url => url.pathname === targetPath && !url.pathname.startsWith('/messages'));
}

test('FIN-25 linked financial notices mark read, route to targets, and isolate accounts', { timeout: 90_000 }, async () => {
  const chatRequests = [];
  learner.page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (/^\/api\/(?:conversations|commercial-offers)(?:\/|$)/.test(pathname)) chatRequests.push(pathname);
  });
  await deposit(total);
  const created = await post(learner, '/api/requests', {
    operationId: randomUUID(),
    offeringId: launchedOfferings[0].id,
    scheduleSlotIds: [launchedOfferings[0].slot],
    format: 'online',
    goal: 'Kiểm tra thông báo tài chính',
  }, 201);
  const requestId = created.id;
  const missingClassId = randomUUID();
  const [nWallet, nRequest, nMissing, nRead, nTutor] = [
    randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(),
  ];

  await db.query(
    `INSERT INTO public.notifications(id,recipient_id,type,title,body,action_url,read_at,created_at) VALUES
     ($1,$2,'wallet_deposit','Nạp ví học phí thành công','Ví của bạn đã ghi nhận 720.000 đ.','/learner/wallet',NULL,'2026-12-10T10:00:00Z'),
     ($3,$2,'payment_request','Yêu cầu giữ học phí đã tạo','Xem chi tiết giữ học phí cho yêu cầu mới.',$4,NULL,'2026-12-10T09:30:00Z'),
     ($5,$2,'class_escrow','Lớp học không còn khả dụng','Liên kết lớp tài chính này không còn tồn tại.',$6,NULL,'2026-12-10T09:00:00Z'),
     ($7,$2,'wallet_settlement','Đã đối soát học phí kỳ trước','Khoản thanh toán kỳ trước đã hoàn tất.','/learner/wallet','2026-12-09T12:00:00Z','2026-12-09T10:00:00Z'),
     ($8,$9,'tutor_wallet','Đối soát ví gia sư mới','Kiểm tra số dư và đối soát thu nhập gia sư.','/tutor/wallet',NULL,'2026-12-10T10:05:00Z')`,
    [
      nWallet, learner.id,
      nRequest, `/requests/${requestId}`,
      nMissing, `/learner/classes/${missingClassId}`,
      nRead,
      nTutor, tutor.id,
    ],
  );

  const counts = async id => (await db.query(`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE read_at IS NULL)::int AS unread FROM public.notifications WHERE recipient_id=$1`, [id])).rows[0];
  const learnerCounts = await counts(learner.id), tutorCounts = await counts(tutor.id);
  assert.ok(learnerCounts.total <= 20 && tutorCounts.total <= 20, 'Fixture notices must fit the loaded page');
  const badgeText = n => n > 9 ? '9+' : String(n);

  const initialLoad = responseFor(learner.page, 'GET', '/api/notifications');
  await learner.page.goto('/learner/dashboard');
  expect((await initialLoad).status()).toBe(200);
  await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(learnerCounts.unread));

  await openNotices(learner.page);
  await expect(panel(learner.page).locator('.u408-notif-item')).toHaveCount(learnerCounts.total);
  await expect(panel(learner.page).locator('.u408-notif-item.is-unread')).toHaveCount(learnerCounts.unread);
  await expect(item(learner.page, 'Đã đối soát học phí kỳ trước')).not.toHaveClass(/is-unread/);
  await expect(item(learner.page, 'Đối soát ví gia sư mới')).toHaveCount(0);

  await clickNotice(learner.page, nWallet, 'Nạp ví học phí thành công', '/learner/wallet');
  await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
  await expect(learner.page.getByText(/720[.,]000\s*đ/).first()).toBeVisible();
  await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(learnerCounts.unread - 1));

  const reloaded = responseFor(learner.page, 'GET', '/api/notifications');
  await learner.page.reload();
  expect((await reloaded).status()).toBe(200);
  await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(learnerCounts.unread - 1));

  await openNotices(learner.page);
  await expect(panel(learner.page).locator('.u408-notif-item.is-unread')).toHaveCount(learnerCounts.unread - 1);
  await expect(item(learner.page, 'Nạp ví học phí thành công')).not.toHaveClass(/is-unread/);

  await clickNotice(learner.page, nRequest, 'Yêu cầu giữ học phí đã tạo', `/requests/${requestId}`);
  await expect(learner.page.getByRole('heading', { name: 'Chi tiết yêu cầu học', exact: true })).toBeVisible();
  await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(learnerCounts.unread - 2));

  await openNotices(learner.page);
  const missingResponse = learner.page.waitForResponse(response => response.status() === 404
    && new URL(response.url()).pathname.startsWith('/api/') && new URL(response.url()).pathname.includes(missingClassId));
  await clickNotice(learner.page, nMissing, 'Lớp học không còn khả dụng', `/learner/classes/${missingClassId}`);
  expect((await missingResponse).status()).toBe(404);
  await expect(learner.page.getByRole('heading', { name: 'Không tìm thấy lớp học', exact: true })).toBeVisible();
  await expect(learner.page.getByText('Lớp không tồn tại hoặc không thuộc tài khoản của bạn.', { exact: true })).toBeVisible();
  await expect(learner.page.locator('body')).not.toContainText('Dữ liệu demo');
  if (learnerCounts.unread === 3) await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveCount(0);
  else await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(learnerCounts.unread - 3));

  await learner.page.goto('/learner/dashboard');
  await learner.page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(learner.page).toHaveURL(url => url.pathname === '/login');
  expect((await learner.page.request.get('/api/notifications')).status()).toBe(401);

  const tutorHeaders = await signIn(learner.page, tutor, 'tutor', '/tutor/dashboard');
  await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(tutorCounts.unread));
  await openNotices(learner.page);
  await expect(panel(learner.page).locator('.u408-notif-item')).toHaveCount(tutorCounts.total);
  await expect(item(learner.page, 'Đối soát ví gia sư mới')).toHaveClass(/is-unread/);
  for (const leaked of ['Nạp ví học phí thành công', 'Yêu cầu giữ học phí đã tạo', 'Lớp học không còn khả dụng', 'Đã đối soát học phí kỳ trước']) {
    await expect(item(learner.page, leaked)).toHaveCount(0);
  }

  const tutorFeed = await learner.page.request.get('/api/notifications', { headers: tutorHeaders });
  expect(tutorFeed.status()).toBe(200);
  const tutorIds = (await tutorFeed.json()).data.map(row => row.id);
  assert.ok(tutorIds.includes(nTutor));
  for (const id of [nWallet,nRequest,nMissing,nRead]) assert.ok(!tutorIds.includes(id));

  const csrf = await learner.page.request.get('/api/auth/csrf/session', { headers: tutorHeaders });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const crossRead = await learner.page.request.patch(`/api/notifications/${nWallet}/read`, {
    headers: { ...tutorHeaders, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: {},
  });
  expect(crossRead.status()).toBe(404);

  await clickNotice(learner.page, nTutor, 'Đối soát ví gia sư mới', '/tutor/wallet');
  await expect(learner.page.getByRole('heading', { name: 'Ví & Thu nhập', exact: true })).toBeVisible();
  if (tutorCounts.unread === 1) await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveCount(0);
  else await expect(bell(learner.page).locator('.u408-notif-badge')).toHaveText(badgeText(tutorCounts.unread - 1));
  assert.deepEqual(chatRequests, []);
});


