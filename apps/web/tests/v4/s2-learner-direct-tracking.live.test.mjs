import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import {
  approve, cancelName, confirmName, create, db, deposit, detailFor, expectBound, launchedOfferings,
  learner, live, openDetail, pathFor, post, responseFor, total, tutor,
} from './s2-learner-direct-fixture.mjs';

test('LRN-23 distinguishes two Offering schedules and filters terminal Learner requests on reload', { timeout: 145_000 }, async () => {
  const { page } = learner;
  const [first, second, failedOffer, successOffer] = launchedOfferings;
  const waitingGoal = 'Theo dõi gói căn thức đang chờ phản hồi.';
  const rejectedGoal = 'Theo dõi gói hệ phương trình đã bị từ chối.';
  const failedGoal = 'Theo dõi gói bị trùng lịch đã hoàn phí.';
  const acceptedGoal = 'Theo dõi gói đã xác nhận lịch thành công.';
  const waiting = await create(first, waitingGoal);
  const rejected = await create(second, rejectedGoal);
  const failed = await create(failedOffer, failedGoal);
  const accepted = await create(successOffer, acceptedGoal);
  const gaps = [];
  const records = [
    [waiting, first, waitingGoal, 'pending', /Chờ phản hồi/],
    [rejected, second, rejectedGoal, 'rejected', /Đã từ chối/],
    [failed, failedOffer, failedGoal, 'schedule_conflict', /Trùng lịch|Không xếp được lịch/],
    [accepted, successOffer, acceptedGoal, 'accepted', /Đã xác nhận/],
  ];
  const verify = async (message, assertion) => {
    try { await assertion(); }
    catch (error) { gaps.push(new Error(message, { cause: error })); }
  };
  expect(await post(tutor, pathFor(rejected, 'reject'), {}, 200)).toMatchObject({ status: 'rejected' });
  await approve(failed);
  await approve(accepted);
  await deposit(total);
  await live.scheduling.pause();
  try {
    expect(await post(learner, pathFor(failed, 'fund'), { operationId: randomUUID() }, 200))
      .toMatchObject({ requestId: failed, fundingStatus: 'reserved', scheduling: { status: 'queued' } });
    const queued = await openDetail(failed);
    await expect(queued).toContainText('Hệ thống đang xử lý lịch học.');
    await expect(queued.getByRole('button', { name: confirmName })).toHaveCount(0);
    await db.query(`UPDATE tnm_private.scheduling_batches SET status='failed'
      WHERE id=(SELECT batch_id FROM tnm_private.scheduling_candidates WHERE request_id=$1)`, [failed]);
    expect((await db.query('SELECT tnm_private.expire_request_tuitions(10) AS ended')).rows).toEqual([{ ended: 1 }]);
    const reconciled = await db.query(`SELECT r.status, f.status AS funding_status
      FROM public.tutoring_requests r JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id
      WHERE r.id=$1`, [failed]);
    expect(reconciled.rows).toEqual([{ status: 'schedule_conflict', funding_status: 'refunded' }]);
    expect(await post(learner, pathFor(accepted, 'fund'), { operationId: randomUUID() }, 200))
      .toMatchObject({ requestId: accepted, fundingStatus: 'reserved', scheduling: { status: 'queued' } });
  } finally { await live.scheduling.resume(); }
  await expectBound(accepted);

  for (const [id, offering, goal, state, label] of records) {
    const [loaded, main] = await Promise.all([responseFor(page, 'GET', pathFor(id)), openDetail(id)]);
    expect(loaded.status()).toBe(200);
    const source = await loaded.json();
    expect(source).toMatchObject({ id, status: state, offering_id: offering.id, goal });
    await expect(main).toContainText(goal);
    await delay(1500);
    const reread = responseFor(page, 'GET', pathFor(id));
    await page.reload();
    const fresh = await reread;
    expect(fresh.status()).toBe(200);
    expect(await fresh.json()).toMatchObject({ id, status: state, offering_id: offering.id, request_schedule_slots: source.request_schedule_slots });
    await expect(main.locator('.learner-post-slot-chips .learner-post-slot-badge')).toHaveCount(4);
    await expect(main.locator('.learner-post-slot-chips .learner-post-slot-badge').first()).toContainText(offering.time);
    await verify(`${state} detail displays the exact Offering title`, () =>
      expect(main.getByText(offering.title, { exact: true }).first()).toBeVisible({ timeout: 2000 }));
    await verify(`${state} detail shows its distinct status`, () =>
      expect(main.getByText(label).first()).toBeVisible({ timeout: 2000 }));
    if (state !== 'pending') await expect(main.getByRole('button', { name: cancelName, exact: true })).toHaveCount(0);
    const link = main.getByRole('link', { name: 'Tạo yêu cầu mới' });
    await expect(link).toHaveAttribute('href', `/requests/new?tutor=${tutor.tutorId}&offering=${offering.id}`);
    if (state === 'rejected') {
      await link.click();
      await expect(page.locator('#profile-request').getByText(offering.title, { exact: true })).toBeVisible();
      await expect(page.locator('#profile-calendar').getByRole('checkbox', { name: new RegExp(offering.time) })).toBeVisible();
    }
  }

  for (const open of [() => page.goto('/requests'), () => page.reload()]) {
    await delay(1500);
    await open();
    const row = goal => page.getByRole('article').filter({ hasText: goal });
    for (const [id, offering, goal, state, label] of records) {
      const card = row(goal);
      await expect(card).toContainText(offering.time);
      await expect(card.locator(`a[href="${detailFor(id)}"]`).first()).toBeVisible();
      await verify(`${state} list row displays the exact Offering title`, () => expect(card).toContainText(offering.title, { timeout: 2000 }));
      await verify(`${state} list row shows its distinct status`, () => expect(card).toContainText(label, { timeout: 2000 }));
    }
    for (const [name, present, absent] of [
      ['Đang tìm / Chờ phản hồi', [waitingGoal], [rejectedGoal, failedGoal, acceptedGoal]],
      ['Đã chốt / Đang học', [acceptedGoal], [waitingGoal, rejectedGoal, failedGoal]],
      ['Hoàn tất / Đã đóng', [rejectedGoal, failedGoal], [waitingGoal, acceptedGoal]],
    ]) {
      await page.getByRole('button', { name, exact: true }).click();
      for (const goal of present) await verify(`${name} includes ${goal}`, () => expect(row(goal)).toBeVisible({ timeout: 2000 }));
      for (const goal of absent) await expect(row(goal)).toHaveCount(0);
    }
  }
  const search = page.getByRole('searchbox').or(page.getByRole('textbox', { name: 'Tìm môn học, khối lớp hoặc gia sư' }));
  await search.fill('Không có dữ liệu cho bộ lọc kiểm thử này');
  await expect(page.getByRole('heading', { name: 'Không có lớp hoặc yêu cầu phù hợp' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tìm gia sư phù hợp' })).toHaveAttribute('href', '/learner/search');
  if (gaps.length) throw new AggregateError(gaps, 'Direct request tracking contract');
});
