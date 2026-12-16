import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, db, deposit, expectCompletedScheduling, launchedOfferings, learner, pathFor, post, tutor } from './s2-learner-direct-fixture.mjs';

const week = 7 * 86400000;
const fee = '180000';

test('MAT-02 two weekly slots bind eight lessons and renewal is a separate contract', { timeout: 150000 }, async () => {
  const offer = launchedOfferings[0];
  const second = randomUUID();
  await db.query("UPDATE tnm_private.offering_schedule_proposals SET weekday=1,starts_local='18:00' WHERE id=$1", [offer.slot]);
  await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
    VALUES($1,$2,4,'19:00','Asia/Ho_Chi_Minh',1)`, [second, offer.id]);
  const original = await post(learner, '/api/requests', { operationId: randomUUID(), offeringId: offer.id,
    scheduleSlotIds: [offer.slot, second], format: 'online', goal: 'Luyện tập hai buổi mỗi tuần trong bốn tuần.' }, 201);
  await approve(original.id);
  await deposit(1440000);
  await post(learner, pathFor(original.id, 'fund'), { operationId: randomUUID() }, 200);
  await expectCompletedScheduling(original.id);
  const before = await booking(original.id);
  expect(before.lessons).toHaveLength(8);
  expect(before.reservations).toEqual([{ amount: '1440000', sessions: 8, status: 'bound' }]);
  expect(before.ledger).toEqual([{ type: 'escrow_hold', status: 'posted', currency: 'VND', entries: ['-1440000', '1440000'] }]);
  const locals = before.lessons.map(l => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(l.starts_at));
  for (const [day, time] of [['Mon', '18:00'], ['Thu', '19:00']]) {
    const lessons = before.lessons.filter((_, i) => locals[i].includes(day));
    expect(lessons).toHaveLength(4);
    for (const lesson of lessons) expect(new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(lesson.starts_at)).toBe(time);
    expect(lessons.slice(1).map((lesson, i) => lesson.starts_at - lessons[i].starts_at)).toEqual([week, week, week]);
  }
  expect(before.lessons.map(l => [l.status, l.ends_at - l.starts_at])).toEqual(Array(8).fill(['scheduled', 45 * 60000]));
  const rows = (await db.query(`SELECT l.id,w.original_ordinal,a.amount_minor::text AS amount
    FROM public.lessons l JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=l.id
    JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=l.request_id
    WHERE l.request_id=$1 ORDER BY l.starts_at,l.id`, [original.id])).rows;
  expect(rows).toEqual(before.lessons.map((l, i) => ({ id: l.id, original_ordinal: i + 1, amount: fee })));
  console.log('MAT-02 original eight exact slots, ordinals, allocations and hold verified');
  const readOriginal = async actor => {
    const response = await actor.page.request.get(pathFor(original.id), { headers: actor.headers });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const originalReads = await Promise.all([readOriginal(learner), readOriginal(tutor)]);

  const sessions = before.lessons.map(l => ({ startsAt: new Date(l.starts_at.getTime() + 4 * week).toISOString(), endsAt: new Date(l.ends_at.getTime() + 4 * week).toISOString() }));
  const proposal = await post(learner, pathFor(original.id, 'renewal-proposals'), { operationId: randomUUID(), feePerSessionMinor: '175000', format: 'online', sessions }, 201);
  expect(proposal.originalTerms).toMatchObject({ feePerSessionMinor: fee, currency: 'VND' });
  await post(learner, `/api/renewal-proposals/${proposal.proposalId}/accept`, { operationId: randomUUID() }, 404);
  expect((await booking(original.id)).lessons).toEqual(before.lessons);
  const accepted = await post(tutor, `/api/renewal-proposals/${proposal.proposalId}/accept`, { operationId: randomUUID() }, 200);
  expect(accepted.requestId).not.toBe(original.id);
  expect(accepted).toMatchObject({ status: 'counterparty_consented', fundingStatus: 'unfunded', classCreated: false });
  const renewed = (await db.query('SELECT source_type,status,fee_per_session_minor::text AS fee FROM public.tutoring_requests WHERE id=$1', [accepted.requestId])).rows;
  expect(renewed).toEqual([{ source_type: 'renewal', status: 'pending', fee: '175000' }]);
  expect((await booking(accepted.requestId)).lessons).toEqual([]);
  await deposit(1400000);
  await post(learner, pathFor(accepted.requestId, 'fund'), { operationId: randomUUID() }, 200);
  await expect.poll(async () => (await booking(accepted.requestId)).lessons.length, { timeout: 30000 }).toBe(8);
  const next = await booking(accepted.requestId);
  expect(next.reservations).toEqual([{ amount: '1400000', sessions: 8, status: 'bound' }]);
  expect(next.lessons.map(l => ({ startsAt: l.starts_at.toISOString(), endsAt: l.ends_at.toISOString() }))).toEqual(sessions);
  expect(next.lessons.every(l => !before.lessons.some(old => old.id === l.id))).toBe(true);
  const nextRows = (await db.query(`SELECT l.id,w.original_ordinal,a.amount_minor::text AS amount
    FROM public.lessons l JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=l.id
    JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=l.request_id
    WHERE l.request_id=$1 ORDER BY l.starts_at,l.id`, [accepted.requestId])).rows;
  expect(nextRows).toEqual(next.lessons.map((l, i) => ({ id: l.id, original_ordinal: i + 1, amount: '175000' })));
  expect(await booking(original.id)).toEqual(before);
  expect(await Promise.all([readOriginal(learner), readOriginal(tutor)])).toEqual(originalReads);
});
