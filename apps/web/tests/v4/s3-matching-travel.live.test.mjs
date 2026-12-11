import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, requestData, tutor } from './s2-learner-direct-fixture.mjs';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';

const require = createRequire(new URL('../../../api/package.json', import.meta.url));
const { ConfigService } = require('@nestjs/config');
const dist = resolve(process.env.S1_API_DIST || 'tmp/s3-integrated/apps/api/dist');
const { SchedulingRoutingService } = await import(pathToFileURL(resolve(dist, 'scheduling/scheduling-routing.service.js')));
const { solveSchedulingBatch } = await import(pathToFileURL(resolve(dist, 'scheduling/scheduling.js')));

test('MAT-03 signed learner and tutor see the same conflict without changing the existing booking', { timeout: 150000 }, async () => {
  const [first, second] = launchedOfferings;
  await db.query(`UPDATE tnm_private.offering_schedule_proposals SET weekday=(SELECT weekday FROM tnm_private.offering_schedule_proposals WHERE id=$1),
    starts_local=(SELECT starts_local FROM tnm_private.offering_schedule_proposals WHERE id=$1) WHERE id=$2`, [first.slot, second.slot]);
  const original = await create(first, 'Lịch lớp đã được xác nhận.');
  await approve(original);
  await deposit(1440000);
  await post(learner, pathFor(original, 'fund'), { operationId: randomUUID() }, 200);
  const baseline = await expectBound(original);
  const candidate = await create(second, 'Kiểm tra xung đột lịch đã xác nhận.');
  await approve(candidate);
  const proposed = (await db.query('SELECT starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=$1 ORDER BY starts_at', [candidate])).rows;
  expect(proposed).toHaveLength(4);
  expect(proposed.map(slot => baseline.lessons.some(lesson => slot.starts_at < lesson.ends_at && lesson.starts_at < slot.ends_at))).toEqual([true, true, true, true]);
  await post(learner, pathFor(candidate, 'fund'), { operationId: randomUUID() }, 200);
  await expect.poll(async () => (await requestData(candidate)).status, { timeout: 30000 }).toBe('schedule_conflict');
  expect(await booking(candidate)).toEqual({ lessons: [], reservations: [{ amount: '720000', sessions: 4, status: 'refunded' }], ledger: [
    { type: 'escrow_hold', status: 'posted', currency: 'VND', entries: ['-720000', '720000'] },
    { type: 'refund', status: 'posted', currency: 'VND', entries: ['-720000', '720000'] },
  ] });
  expect(await booking(original)).toEqual(baseline);
  expect((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [candidate])).rows).toEqual([]);
  for (const actor of [learner, tutor]) {
    const response = await actor.page.request.get(pathFor(candidate), { headers: actor.headers });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ id: candidate, status: 'schedule_conflict' });
  }
});

test('MAT-03 tutor-only overlap rejects a different learner without disturbing the prior contract', { timeout: 120000 }, async () => {
  const original = (await db.query("SELECT id FROM public.tutoring_requests WHERE status='accepted' AND tutor_id=$1 ORDER BY created_at LIMIT 1", [tutor.tutorId])).rows[0].id;
  const baseline = await booking(original);
  const offer = launchedOfferings[2];
  await db.query(`UPDATE tnm_private.offering_schedule_proposals SET weekday=(SELECT weekday FROM tnm_private.offering_schedule_proposals WHERE id=$1),
    starts_local=(SELECT starts_local FROM tnm_private.offering_schedule_proposals WHERE id=$1) WHERE id=$2`, [launchedOfferings[0].slot, offer.slot]);
  const account = await seedAccount(db, 'learner', 'Học viên thứ hai không có lịch', 668);
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1)', [account.id]);
  await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND')", [account.id]);
  const payment = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [account.id, payment, `s3-tutor-conflict-${payment}`]);
  const context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const other = { ...account, page, headers: await signIn(page, account, 'learner', '/learner/search') };
    await expect(page.getByRole('main')).toBeVisible();
    expect((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE learner_id=$1 AND status=$2', [account.id, 'confirmed'])).rows).toEqual([]);
    const candidate = (await post(other, '/api/requests', { operationId: randomUUID(), offeringId: offer.id,
      scheduleSlotIds: [offer.slot], format: 'online', goal: 'Kiểm tra lịch của gia sư với học viên khác.' }, 201)).id;
    await approve(candidate);
    const proposed = (await db.query('SELECT starts_at,ends_at FROM public.request_schedule_slots WHERE request_id=$1 ORDER BY starts_at', [candidate])).rows;
    expect(proposed).toHaveLength(4);
    expect(proposed.map(slot => baseline.lessons.some(lesson => slot.starts_at < lesson.ends_at && lesson.starts_at < slot.ends_at))).toEqual([true, true, true, true]);
    await post(other, pathFor(candidate, 'fund'), { operationId: randomUUID() }, 200);
    await expect.poll(async () => {
      const response = await other.page.request.get(pathFor(candidate), { headers: other.headers });
      expect(response.status()).toBe(200);
      return (await response.json()).status;
    }, { timeout: 30000 }).toBe('schedule_conflict');
    const rejected = await booking(candidate);
    expect(rejected.lessons).toEqual([]);
    expect(rejected.reservations).toEqual([{ amount: '720000', sessions: 4, status: 'refunded' }]);
    expect(rejected.ledger.map(row => row.type)).toEqual(['escrow_hold', 'refund']);
    expect((await db.query('SELECT id FROM public.confirmed_schedule_slots WHERE request_id=$1', [candidate])).rows).toEqual([]);
    expect(await booking(original)).toEqual(baseline);
    const response = await tutor.page.request.get(pathFor(candidate), { headers: tutor.headers });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ id: candidate, status: 'schedule_conflict' });
  } finally { await context.close(); }
});

test('MAT-03 route estimate plus buffer rejects one second short and accepts exact or longer gap', async () => {
  const minute = 60000, week = 7 * 86400000;
  const first = Date.parse('2030-01-07T09:00:00Z');
  const make = (start, locationId) => ({ startsAt: new Date(start), endsAt: new Date(start + 60 * minute), locationId, online: false });
  const commitments = Array.from({ length: 4 }, (_, i) => make(first + i * week, 'home-a'));
  const sessions = Array.from({ length: 4 }, (_, i) => make(first + i * week + 70 * minute, 'home-b'));
  const input = { candidates: [{ id: 'candidate', learnerId: 'learner', expectedTutorNetIncome: 720000n, sessions }], tutorCommitments: commitments, learnerCommitments: {} };
  const locations = [{ id: 'home-a', user_id: 'a', latitude: 10, longitude: 106, updated_at: new Date() },
    { id: 'home-b', user_id: 'b', latitude: 10.1, longitude: 106.1, updated_at: new Date() }];
  for (const [estimate, expected] of [[541, []], [540, ['candidate']], [539, ['candidate']]]) {
    const calls = [];
    const provider = { isConfigured: () => true, timedMatrix: async (origin, points, departure, transport) => {
      calls.push({ origin, points, departure, transport });
      return points.map(() => estimate);
    } };
    const routing = new SchedulingRoutingService(provider, new ConfigService({ SCHEDULING_TRANSPORT_MODE: 'car', SCHEDULING_TRAVEL_BUFFER_SECONDS: '60' }));
    const travelSeconds = await routing.prepare(input, locations);
    assert.deepEqual(solveSchedulingBatch({ ...input, travelSeconds }).winnerIds, expected, `estimate ${estimate} + buffer 60 versus gap 600`);
    assert.ok(calls.some(call => call.origin.lat === 10 && call.points[0].lat === 10.1 && call.transport === 'car'));
  }
});
