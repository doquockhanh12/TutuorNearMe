import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { launch, loadFixtures, login, readAdminFixture, transport } from './class-lifecycle-journey-staging.mjs';

const port = Number(process.argv[2] ?? 39147);
assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535);
const results = [];
let step = 'load existing Staging fixtures';
let application;
try {
  const { tutor, learner } = loadFixtures();
  step = 'launch local API against Staging';
  const { app } = await launch('status', port, 'dist/');
  application = app;
  const call = transport(port);
  step = 'anonymous GET';
  await call('GET', '/tutor/rewards', null, undefined, 401);
  results.push({ case: step, status: 401 });
  step = 'Tutor login and own Rewards status';
  const tutorSession = await login(call, tutor);
  const status = await call('GET', '/tutor/rewards', tutorSession, undefined, 200);
  assert.equal(status.tutorAccountId, tutor.userId);
  assert.equal(status.policy.policyVersion, 'V2.0');
  assert.equal(status.policy.programStatus, 'unpublished');
  assert.equal(status.policy.sandboxEnabled, false);
  assert.equal(status.policy.livePayoutEnabled, false);
  assert.equal(Number.isInteger(status.pool.totalQualifiedWeeks), true);
  results.push({ case: step, status: 200, pool: status.pool });
  step = 'Tutor requested cycle does not exist';
  await call('GET', `/tutor/rewards/cycles/${randomUUID()}`, tutorSession, undefined, 404);
  results.push({ case: step, status: 404 });
  step = 'Learner login and role boundary';
  const learnerSession = await login(call, learner);
  await call('GET', '/tutor/rewards', learnerSession, undefined, 403);
  results.push({ case: step, status: 403 });
  step = 'load existing Staging Admin fixture';
  const admin = readAdminFixture();
  step = 'Admin login and queue';
  const adminSession = await login(call, admin);
  const queue = await call('GET', '/admin/tutor-rewards?page=1&limit=10', adminSession, undefined, 200);
  assert.ok(Array.isArray(queue));
  results.push({ case: step, status: 200, queueLength: queue.length });
  step = 'Admin authorized Tutor read';
  const selected = await call('GET', `/admin/tutor-rewards/tutors/${tutor.userId}`, adminSession, undefined, 200);
  assert.equal(selected.tutorAccountId, tutor.userId);
  assert.deepEqual(selected.pool, status.pool);
  results.push({ case: step, status: 200 });
  console.log(JSON.stringify({ environment: 'local API + Supabase Staging', at: new Date().toISOString(), results }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ environment: 'local API + Supabase Staging', step, code: error.code ?? error.name, results }));
  process.exitCode = 1;
} finally {
  await application?.close();
}
