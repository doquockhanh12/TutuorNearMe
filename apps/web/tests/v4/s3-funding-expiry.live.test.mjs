import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { approve, available, booking, create, db, deposit, hold, launchedOfferings, learner, live, pathFor, post,
  refund, requestData, reserve, total } from './s2-learner-direct-fixture.mjs';

test('DV-11 an unbound reservation expires at the original cutoff and refunds once', { timeout: 90000 }, async () => {
  const id = await create(launchedOfferings[0], 'Kiểm tra hết hạn khoản giữ học phí chưa được ghép.');
  await approve(id);
  await deposit(total);
  await live.scheduling.pause();
  const originals = [];
  try {
    const funded = await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
    expect(funded.fundingStatus).toBe('reserved');
    expect(await available()).toBe('0');
    expect(await booking(id)).toEqual({ lessons: [], reservations: [reserve('reserved')], ledger: [hold] });
    const { cutoff } = (await db.query('SELECT tnm_private.pending_request_match_deadline($1)::text AS cutoff', [id])).rows[0];
    expect(Date.parse(cutoff)).toBeGreaterThan(Date.now());
    for (const signature of ['tnm_private.close_due_pending_request(uuid,boolean)',
      'tnm_private.expire_request_tuitions(integer)', 'tnm_private.release_request_tuition(uuid,boolean)']) {
      const { sql } = (await db.query('SELECT pg_get_functiondef($1::regprocedure) AS sql', [signature])).rows[0];
      expect(sql).toContain('clock_timestamp()');
      originals.push(sql);
    }
    // In the disposable DB replace the expiry clock only. The booking and
    // cutoff remain those originally stored by the real request/fund APIs.
    const freeze = async offset => {
      for (const sql of originals) await db.query(sql.replaceAll('clock_timestamp()', `(TIMESTAMPTZ '${cutoff}' + interval '${offset} milliseconds')`));
    };
    const expire = async () => (await db.query('SELECT tnm_private.expire_request_tuitions(10) AS count')).rows[0].count;
    await freeze(-1);
    expect(await expire()).toBe(0);
    expect(await available()).toBe('0');
    await freeze(0);
    expect(await expire()).toBe(1);
    expect(await expire()).toBe(0);
    expect(await requestData(id)).toMatchObject({ id, status: 'expired' });
    expect(await available()).toBe(String(total));
    expect(await booking(id)).toEqual({ lessons: [], reservations: [reserve('expired')], ledger: [hold, refund] });
  } finally {
    for (const sql of originals) await db.query(sql);
    await live.scheduling.resume();
  }
});
