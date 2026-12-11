import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, available, booking, create, db, deposit, hold, launchedOfferings, learner, live, pathFor, post, refund, reserve, total, tutor } from './s2-learner-direct-fixture.mjs';

test('MAT-06 terminal request views and expired reservation refund remain stable on reload', { timeout: 150000 }, async () => {
  const rejected = await create(launchedOfferings[0], 'Yêu cầu từ chối trước khi giữ phí.');
  const cancelled = await create(launchedOfferings[1], 'Yêu cầu hủy sau khi chấp thuận.');
  const expired = await create(launchedOfferings[2], 'Yêu cầu hết hạn sau khi giữ phí.');
  expect(await post(tutor, pathFor(rejected, 'reject'), {}, 200)).toMatchObject({ status: 'rejected' });
  await approve(cancelled);
  expect(await post(learner, pathFor(cancelled, 'cancel'), {}, 200)).toMatchObject({ status: 'cancelled' });
  for (const id of [rejected, cancelled]) expect(await booking(id)).toEqual({ lessons: [], reservations: [], ledger: [] });
  await approve(expired); await deposit(total); await live.scheduling.pause();
  try {
    const funded = await post(learner, pathFor(expired, 'fund'), { operationId: randomUUID() }, 200);
    expect(funded.fundingStatus).toBe('reserved');
    expect(await booking(expired)).toEqual({ lessons: [], reservations: [reserve('reserved')], ledger: [hold] });
    // Age the matching consent and hold deadlines together in the disposable DB.
    await db.query(`UPDATE tnm_private.direct_request_consents SET funding_requested_at=clock_timestamp()-interval '2 hours',
      funding_deadline=clock_timestamp()-interval '1 hour' WHERE request_id=$1`, [expired]);
    await db.query(`UPDATE tnm_private.request_tuition_reservations SET expires_at=
      (SELECT funding_deadline FROM tnm_private.direct_request_consents WHERE request_id=$1) WHERE request_id=$1`, [expired]);
    const expire = async () => (await db.query('SELECT tnm_private.expire_request_tuitions(10) AS count')).rows[0].count;
    expect(await expire()).toBe(1);
    expect(await expire()).toBe(0);
    expect(await booking(expired)).toEqual({ lessons: [], reservations: [reserve('expired')], ledger: [hold, refund] });
    expect(await available()).toBe(String(total));
    for (const [id, status, badge] of [[rejected, 'rejected', 'Đã từ chối'], [cancelled, 'cancelled', 'Đã hủy'], [expired, 'expired', 'Hết hạn']]) {
      for (const [actor, prefix] of [[learner, ''], [tutor, '/tutor']]) {
        const page = actor.page;
        await page.goto(`${prefix}/requests/${id}`);
        await page.reload();
        const response = await page.request.get(pathFor(id), { headers: actor.headers });
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ id, status });
        await expect(page.getByRole('main').getByText(badge, { exact: true }).first()).toBeVisible();
      }
    }
    expect(await booking(expired)).toEqual({ lessons: [], reservations: [reserve('expired')], ledger: [hold, refund] });
  } finally { await live.scheduling.resume(); }
});
