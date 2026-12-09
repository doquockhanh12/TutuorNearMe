import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, requestData, total } from './s2-learner-direct-fixture.mjs';

async function rescheduleFixture(offer, startsLocal) {
  const { rowCount } = await db.query(`UPDATE tnm_private.offering_schedule_proposals SET weekday=1, starts_local=$2::time WHERE id=$1`, [offer.slot, startsLocal]);
  expect(rowCount).toBe(1);
}

async function readAllocations(requestId) {
  const { rows } = await db.query(`SELECT lesson_id,amount_minor::text AS amount
    FROM tnm_private.request_tuition_allocations WHERE request_id=$1 ORDER BY lesson_id`, [requestId]);
  return rows;
}

test('TUT-11 native microbatch rejects a 14-minute gap, binds a 15-minute gap and reconciles every allocation', { timeout: 110_000 }, async () => {
  const [first, tooClose, validGap] = launchedOfferings;
  await rescheduleFixture(tooClose, '18:59');
  const firstRequest = await create(first, 'Lịch tổng hợp bắt đầu lúc mười tám giờ.');
  const tightRequest = await create(tooClose, 'Lịch tổng hợp cách buổi trước mười bốn phút.');
  for (const id of [firstRequest, tightRequest]) await approve(id);
  await deposit(total * 3);

  const csrf = await learner.page.request.get('/api/auth/csrf/session', { headers: learner.headers });
  expect(csrf.status()).toBe(200);
  const headers = { ...learner.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
  const fund = async id => {
    const reply = await learner.page.request.post(pathFor(id, 'fund'), { headers, data: { operationId: randomUUID() } });
    expect(reply.status()).toBe(200);
    const body = await reply.json();
    expect(body).toMatchObject({ requestId: id, fundingStatus: 'reserved', scheduling: { status: 'queued' } });
    return body.scheduling.batchId;
  };

  await live.scheduling.pause();
  try {
    const batchIds = await Promise.all([firstRequest, tightRequest].map(fund));
    expect(batchIds[0]).toEqual(expect.any(String));
    expect(batchIds[0]).toBe(batchIds[1]);
    for (const id of [firstRequest, tightRequest]) {
      expect((await booking(id)).lessons).toEqual([]);
      expect(await readAllocations(id)).toEqual([]);
    }
  } finally { await live.scheduling.resume(); }

  const race = [firstRequest, tightRequest];
  await expect.poll(async () => (await Promise.all(race.map(requestData))).map(row => row.status).sort(), { timeout: 24000 })
    .toEqual(['accepted', 'schedule_conflict']);
  const [winner, loser] = (await Promise.all(race.map(async id => ({ id, status: (await requestData(id)).status }))))
    .sort((a, b) => a.status.localeCompare(b.status)).map(row => row.id);
  const { lessons } = await expectBound(winner);
  expect(await readAllocations(winner)).toEqual(lessons.map(lesson => ({ lesson_id: lesson.id, amount: '180000' }))
    .sort((a, b) => a.lesson_id.localeCompare(b.lesson_id)));
  const rejected = await booking(loser);
  expect(rejected.lessons).toEqual([]);
  expect(await readAllocations(loser)).toEqual([]);
  expect(rejected.reservations).toEqual([{ amount: '720000', sessions: 4, status: 'refunded' }]);
  expect(rejected.ledger.map(row => row.type)).toEqual(['escrow_hold', 'refund']);

  await rescheduleFixture(validGap, winner === firstRequest ? '19:00' : '19:59');
  const validRequest = await create(validGap, 'Lịch tổng hợp cách buổi trước đủ mười lăm phút.');
  await approve(validRequest);
  await fund(validRequest);
  const later = (await expectBound(validRequest)).lessons;
  expect(later.map((lesson, index) => lesson.starts_at - lessons[index].ends_at)).toEqual(Array(4).fill(15 * 60_000));
  expect(await readAllocations(validRequest)).toHaveLength(4);
  expect((await booking(winner)).lessons).toEqual(lessons);
  console.log('TUT-11 native two concurrent reservations share a batch, one complete allocation wins and conflicting holds refund');
});
