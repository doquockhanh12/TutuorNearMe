import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, available, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, requestData, tutor } from './s2-learner-direct-fixture.mjs';

test('MAT-05/06 conflict is a durable business outcome with one refund and no retry', { timeout: 150000 }, async () => {
  const [first, second] = launchedOfferings;
  await db.query(`UPDATE tnm_private.offering_schedule_proposals SET weekday=(SELECT weekday FROM tnm_private.offering_schedule_proposals WHERE id=$1),
    starts_local=(SELECT starts_local FROM tnm_private.offering_schedule_proposals WHERE id=$1) WHERE id=$2`, [first.slot, second.slot]);
  const winner = await create(first, 'Lịch đã xác nhận trước của lớp đầu tiên.');
  await approve(winner);
  await deposit(1440000);
  await post(learner, pathFor(winner, 'fund'), {operationId:randomUUID()}, 200);
  const baseline = await expectBound(winner);
  const loser = await create(second, 'Lịch lớp thứ hai cần được kiểm tra xung đột.');
  await approve(loser);
  await live.scheduling.pause();
  try {
    const operationId = randomUUID();
    const funded = await post(learner, pathFor(loser, 'fund'), {operationId}, 200);
    const batchId = funded.scheduling.batchId;
    await expect.poll(() => live.scheduling.step(), {timeout: 15000}).toBe(true);
    expect(await requestData(loser)).toMatchObject({id:loser,status:'schedule_conflict'});
    const terminal = await booking(loser);
    expect(terminal).toEqual({lessons:[], reservations:[{amount:'720000',sessions:4,status:'refunded'}], ledger:[
      {type:'escrow_hold',status:'posted',currency:'VND',entries:['-720000','720000']},
      {type:'refund',status:'posted',currency:'VND',entries:['-720000','720000']} ]});
    expect(await available()).toBe('720000');
    expect((await db.query('SELECT status,attempts,error_code FROM tnm_private.scheduling_batches WHERE id=$1',[batchId])).rows)
      .toEqual([{status:'completed',attempts:1,error_code:null}]);
    expect((await db.query('SELECT outcome FROM tnm_private.scheduling_outcome_outbox WHERE request_id=$1',[loser])).rows)
      .toEqual([{outcome:'schedule_conflict'}]);
    expect(await live.scheduling.step()).toBe(false);
    expect(await post(learner, pathFor(loser,'fund'), {operationId}, 200)).toMatchObject({requestId:loser});
    expect(await booking(loser)).toEqual(terminal);
    expect(await booking(winner)).toEqual(baseline);
    expect((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1',[loser])).rows).toEqual([]);
    expect((await db.query('SELECT lesson_id FROM tnm_private.request_tuition_allocations WHERE request_id=$1',[loser])).rows).toEqual([]);
    for (const actor of [learner,tutor]) {
      const read = async () => {
        const response = await actor.page.request.get(pathFor(loser), {headers:actor.headers});
        expect(response.status()).toBe(200);
        const body=await response.json();
        expect(body).toMatchObject({id:loser,status:'schedule_conflict'});
        expect(JSON.stringify(body)).not.toContain(winner);
        return body;
      };
      const before = await read();
      await actor.page.reload();
      expect(await read()).toEqual(before);
    }
  } finally { await live.scheduling.resume(); }
});
