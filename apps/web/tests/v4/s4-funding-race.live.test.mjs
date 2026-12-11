import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve,
  available,
  booking,
  create,
  deposit,
  hold,
  launchedOfferings,
  learner,
  live,
  pathFor,
  reserve,
  total,
} from './s2-learner-direct-fixture.mjs';
import { signIn } from './s2-live/marketplace-fixture.mjs';

async function openLearnerSession() {
  const context = await learner.context.browser().newContext({
    baseURL: live.origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, learner, 'learner', '/requests');
  await expect(page.getByRole('main')).toBeVisible();
  await page.goto('about:blank');
  return { context, page, headers };
}

async function prefetchCsrf(session) {
  const res = await session.page.request.get('/api/auth/csrf/session', { headers: session.headers });
  expect(res.status()).toBe(200);
  const { csrfToken } = await res.json();
  expect(typeof csrfToken).toBe('string');
  return csrfToken;
}

async function sendFund(session, id, operationId, csrfToken) {
  const response = await session.page.request.post(pathFor(id, 'fund'), {
    headers: { ...session.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { operationId },
  });
  return { session, id, operationId, status: response.status(), body: await response.json() };
}

test('DV-24: concurrent fund race allows single reserve and idempotent retry', async () => {
  expect(process.env.TNM_S4_SIMULATED).toBe('1');
  expect(['127.0.0.1', 'localhost', '::1']).toContain(new URL(live.origin).hostname);

  const firstId = await create(launchedOfferings[0], 'S4 concurrent funding race A');
  const secondId = await create(launchedOfferings[1] ?? launchedOfferings[0], 'S4 concurrent funding race B');
  await approve(firstId);
  await approve(secondId);
  await deposit(total);
  expect(await available()).toBe(String(total));

  const sessions = [];
  let paused = false;
  try {
    await live.scheduling.pause();
    paused = true;

    const firstSession = await openLearnerSession();
    sessions.push(firstSession);
    const secondSession = await openLearnerSession();
    sessions.push(secondSession);

    const [firstCsrf, secondCsrf] = await Promise.all([
      prefetchCsrf(firstSession),
      prefetchCsrf(secondSession),
    ]);
    const [firstOp, secondOp] = [randomUUID(), randomUUID()];
    const results = await Promise.all([
      sendFund(firstSession, firstId, firstOp, firstCsrf),
      sendFund(secondSession, secondId, secondOp, secondCsrf),
    ]);

    const winners = results.filter(r => r.status === 200);
    const losers = results.filter(r => r.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);

    const [winner] = winners;
    const [loser] = losers;
    expect(winner.body.fundingStatus).toBe('reserved');
    expect(loser.body.code).toBe('INSUFFICIENT_BALANCE');

    const expectedWinnerDb = { reservations: [reserve('reserved')], lessons: [], ledger: [hold] };
    const expectedLoserDb = { reservations: [], lessons: [], ledger: [] };
    expect(await booking(winner.id)).toEqual(expectedWinnerDb);
    expect(await booking(loser.id)).toEqual(expectedLoserDb);
    expect(await available()).toBe('0');

    const retryCsrf = await prefetchCsrf(winner.session);
    const retry = await sendFund(winner.session, winner.id, winner.operationId, retryCsrf);
    expect(retry.status).toBe(200);
    expect(retry.body.fundingStatus).toBe('reserved');
    expect(await booking(winner.id)).toEqual(expectedWinnerDb);
    expect(await booking(loser.id)).toEqual(expectedLoserDb);
    expect(await available()).toBe('0');
  } finally {
    await Promise.allSettled(sessions.map(s => s.context.close()));
    if (paused) await live.scheduling.resume();
  }
});
