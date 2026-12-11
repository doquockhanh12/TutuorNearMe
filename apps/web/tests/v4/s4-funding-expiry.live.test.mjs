import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { expect } from '@playwright/test';
import {
  db, live, learner, create, launchedOfferings, approve, post, deposit,
  total, booking, available, hold, refund, reserve, pathFor, requestData,
} from './s2-learner-direct-fixture.mjs';
import { createClockFreezer } from './s4-e07-fixture.mjs';

const CLOCK_SIGS = [
  'tnm_private.expire_request_tuitions(integer)',
  'tnm_private.close_due_pending_request(uuid,boolean)',
  'tnm_private.release_request_tuition(uuid,boolean)',
];

const freezeClocks = async (clock, at) => {
  for (const sig of CLOCK_SIGS) await clock.freeze(sig, at);
};

const runExpirySweep = async () => {
  const { rows } = await db.query('SELECT tnm_private.expire_request_tuitions(100) AS n');
  return Number(rows[0].n);
};

test('FIN-10: funding expiry releases unscheduled reservation once after retry', { timeout: 100_000 }, async () => {
  expect(process.env.TNM_S4_SIMULATED).toBe('1');
  expect(new URL(live.origin).hostname).toBe('127.0.0.1');
  expect(new URL(live.profile.runtimeDatabaseUrl).hostname).toBe('127.0.0.1');

  const clock = createClockFreezer();
  await live.scheduling.pause();
  try {
    const id = await create(
      launchedOfferings[0],
      'Ôn luyện Toán lớp 10 để củng cố kiến thức trọng tâm và rèn kỹ năng giải đề',
    );
    await approve(id);
    await deposit(total);

    const operationId = randomUUID();
    await post(learner, pathFor(id, 'fund'), { operationId }, 200);
    await post(learner, pathFor(id, 'fund'), { operationId }, 200);

    expect(await available()).toBe('0');
    expect(await booking(id)).toEqual({
      reservations: [reserve('reserved')],
      lessons: [],
      ledger: [hold],
    });

    const { rows } = await db.query(
      'SELECT tnm_private.pending_request_match_deadline($1::uuid) AS due',
      [id],
    );
    const dueMs = new Date(rows[0].due).getTime();

    await freezeClocks(clock, new Date(dueMs - 1000));
    expect(await runExpirySweep()).toBe(0);

    await freezeClocks(clock, new Date(dueMs + 1000));
    expect(await runExpirySweep()).toBe(1);
    expect(await runExpirySweep()).toBe(0);

    expect(await available()).toBe(String(total));
    expect(await booking(id)).toEqual({
      reservations: [reserve('expired')],
      lessons: [],
      ledger: [hold, refund],
    });
    expect((await requestData(id)).status).toBe('expired');

    await learner.page.goto(`${live.origin}/learner/wallet`);
    await learner.page.reload();
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toContainText('720.000');
    await expect(learner.page.locator('.wallet-card--available')).not.toContainText(/demo/i);
  } finally {
    await clock.restore().finally(() => live.scheduling.resume());
  }
});
