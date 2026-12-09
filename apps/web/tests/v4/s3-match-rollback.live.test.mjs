import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, live, pathFor, post, requestData,
  reserve, total } from './s2-learner-direct-fixture.mjs';

test('DV-09 DV-10 actual BIND rolls back all rows on late failure and retries exactly once', { timeout: 90000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra ghi lịch nguyên tử và phục hồi worker.');
  await approve(id);
  await deposit(total);
  await live.scheduling.pause();
  try {
    const operationId = randomUUID();
    const funded = await post(learner, pathFor(id, 'fund'), { operationId }, 200);
    const batchId = funded.scheduling.batchId;
    const batch = async () => (await db.query('SELECT status,attempts,error_code FROM tnm_private.scheduling_batches WHERE id=$1', [batchId])).rows[0];
    const allocations = async () => (await db.query('SELECT count(*)::int AS count FROM tnm_private.request_tuition_allocations WHERE request_id=$1', [id])).rows[0].count;
    const confirmed = async () => (await db.query('SELECT count(*)::int AS count FROM public.confirmed_schedule_slots WHERE request_id=$1', [id])).rows[0].count;
    let injected = 0;
    await expect.poll(() => live.scheduling.step(() => {
      injected++;
      throw new Error('Synthetic failure before scheduling transaction commits');
    }), { timeout: 12000 }).toBe(true);
    expect(injected).toBe(1);
    expect(await batch()).toMatchObject({ status: 'queued', attempts: 1, error_code: 'SCHEDULING_RETRY_REQUIRED' });
    expect(await requestData(id)).toMatchObject({ status: 'pending' });
    expect(await booking(id)).toEqual({ lessons: [], reservations: [reserve('reserved')], ledger: [hold] });
    expect(await allocations()).toBe(0);
    expect(await confirmed()).toBe(0);

    await expect.poll(() => live.scheduling.step(), { timeout: 12000 }).toBe(true);
    const booked = await expectBound(id);
    expect(await batch()).toMatchObject({ status: 'completed', attempts: 2, error_code: null });
    expect(await allocations()).toBe(4);
    expect(await confirmed()).toBe(4);
    expect(await live.scheduling.step()).toBe(false);
    expect(await post(learner, pathFor(id, 'fund'), { operationId }, 200)).toMatchObject({ requestId: id });
    expect(await booking(id)).toEqual(booked);
    expect(await allocations()).toBe(4);
    expect(await confirmed()).toBe(4);
  } finally {
    await live.scheduling.resume();
  }
});
