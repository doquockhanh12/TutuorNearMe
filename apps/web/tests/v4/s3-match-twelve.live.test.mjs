import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import { approve, booking, db, deposit, expectBound, expectCompletedScheduling, launchedOfferings, learner, live, pathFor, post, requestData } from './s2-learner-direct-fixture.mjs';

test('TF-MATCH-05 native two windows preserve a prebound class and reconcile twelve lessons', { timeout: 150000 }, async () => {
  const [firstOffer, secondOffer, existingOffer] = launchedOfferings;
  async function threeSlots(offer) {
    await db.query("UPDATE tnm_private.offering_schedule_proposals SET weekday=1,starts_local='18:00' WHERE id=$1", [offer.slot]);
    const slots = [offer.slot];
    for (const weekday of [3,6]) {
      const id = randomUUID(); slots.push(id);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
        VALUES($1,$2,$3,'18:00','Asia/Ho_Chi_Minh',1)`,[id,offer.id,weekday]);
    }
    return slots;
  }
  const firstSlots = await threeSlots(firstOffer);
  const secondSlots = await threeSlots(secondOffer);
  async function create(offer,slots) {
    const value = await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offer.id,scheduleSlotIds:slots,format:'online',
      goal:'Đối chiếu lịch học tổng hợp trong bốn tuần.'},201);
    await approve(value.id);
    return value.id;
  }
  const existing = await create(existingOffer,[existingOffer.slot]);
  await deposit(720000);
  await post(learner,pathFor(existing,'fund'),{operationId:randomUUID()},200);
  const before = await expectBound(existing);
  const [first,second] = [await create(firstOffer,firstSlots),await create(secondOffer,secondSlots)];
  await deposit(2160000);
  const csrf = await learner.page.request.get('/api/auth/csrf/session',{headers:learner.headers});
  const headers = {...learner.headers,Origin:live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken};
  const fund = id => learner.page.request.post(pathFor(id,'fund'),{headers,data:{operationId:randomUUID()}});
  await live.scheduling.pause();
  try {
    const firstResponse = await fund(first);
    expect(firstResponse.status()).toBe(200);
    const firstData = await firstResponse.json();
    const insufficient = await fund(second);
    expect(insufficient.status()).toBe(409);
    expect((await insufficient.json()).code).toBe('INSUFFICIENT_BALANCE');
    expect((await booking(second)).reservations).toEqual([]);
    await deposit(2160000);
    const until = new Date(firstData.scheduling.closesAt).getTime();
    await delay(Math.max(0,until-Date.now()+100));
    const nextResponse = await fund(second);
    expect(nextResponse.status()).toBe(200);
    const secondData = await nextResponse.json();
    expect(secondData.scheduling.batchId).not.toBe(firstData.scheduling.batchId);
    expect((await booking(first)).lessons).toEqual([]);
    expect((await booking(second)).lessons).toEqual([]);
  } finally { await live.scheduling.resume(); }
  await Promise.all([expectCompletedScheduling(first), expectCompletedScheduling(second)]);
  expect([(await requestData(first)).status, (await requestData(second)).status]).toEqual(['accepted', 'schedule_conflict']);
  const winner = await booking(first), loser = await booking(second);
  expect(winner.lessons).toHaveLength(12);
  const weekdays = winner.lessons.map(lesson => lesson.starts_at.toLocaleDateString('en-US',{weekday:'short',timeZone:'Asia/Ho_Chi_Minh'}));
  expect(['Mon','Wed','Sat'].map(day => weekdays.filter(value => value === day).length)).toEqual([4,4,4]);
  for (const day of ['Mon','Wed','Sat']) {
    const slots = winner.lessons.filter((_,index)=>weekdays[index]===day);
    expect(slots.slice(1).map((lesson,index)=>lesson.starts_at-slots[index].starts_at)).toEqual(Array(3).fill(7*86400000));
  }
  expect(winner.reservations).toEqual([{amount:'2160000',sessions:12,status:'bound'}]);
  expect(loser.lessons).toEqual([]);
  expect(loser.reservations).toEqual([{amount:'2160000',sessions:12,status:'refunded'}]);
  const ledgerEntry = type => ({type,status:'posted',currency:'VND',entries:['-2160000','2160000']});
  expect(loser.ledger).toEqual([ledgerEntry('escrow_hold'),ledgerEntry('refund')]);
  expect(winner.ledger).toEqual([ledgerEntry('escrow_hold')]);
  const allocations = (await db.query('SELECT lesson_id,amount_minor::text AS amount FROM tnm_private.request_tuition_allocations WHERE request_id=$1 ORDER BY lesson_id',[first])).rows;
  expect(allocations).toEqual(winner.lessons.map(lesson=>({lesson_id:lesson.id,amount:'180000'})).sort((a,b)=>a.lesson_id.localeCompare(b.lesson_id)));
  expect((await booking(existing)).lessons).toEqual(before.lessons);
  const requested = (await db.query('SELECT id,tutor_id,learner_id FROM public.tutoring_requests WHERE id=ANY($1::uuid[]) ORDER BY id',[[first,second,existing]])).rows;
  expect(new Set(requested.map(row=>row.tutor_id)).size).toBe(1);
  expect(new Set(requested.map(row=>row.learner_id)).size).toBe(1);
  for (const a of winner.lessons) for (const b of before.lessons) expect(a.ends_at <= b.starts_at || b.ends_at <= a.starts_at).toBe(true);
  expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.request_tuition_allocations WHERE request_id=$1',[second])).rows[0].n).toBe(0);
});
