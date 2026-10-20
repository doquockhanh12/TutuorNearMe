// Explicit live Staging runner. No production endpoints or client-activated fault flags.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import dotenv from 'dotenv';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { Observable } from 'rxjs';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from '../dist/app.module.js';
import { PrismaService } from '../dist/prisma/prisma.service.js';
import { ClassesController } from '../dist/classes/classes.controller.js';
import { httpLogging } from '../dist/common/http-logging.middleware.js';
import { applicationCorsOptions, trustedProxyConfig } from '../dist/auth/auth-security.config.js';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { createPreMatchFixtures } from './pre-match-staging.mjs';

const r = await createStagingRuntime({ testRun: process.env.TNM_E2E_RUN ?? 'p0-closeout-20261019T052200' });
assert.equal(r.testRun, 'p0-closeout-20261019T052200');
const config = new ConfigService(dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)))); config.skipProcessEnv = true;
assert.equal(new URL(config.getOrThrow('SUPABASE_URL')).origin, `https://${r.project}.supabase.co`);
assert.equal(decodeURIComponent(new URL(config.getOrThrow('DATABASE_URL')).username), `tnm_backend.${r.project}`);
const prisma = new PrismaService(config), context = new AsyncLocalStorage();
let app, active = null;
const observed = [];
function messages(value, seen = new Set(), depth = 0) {
  if (!value || depth > 8 || seen.has(value)) return '';
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return '';
  seen.add(value);
  return Object.getOwnPropertyNames(value).filter(k => k !== 'stack').map(k => messages(value[k], seen, depth + 1)).join(' ');
}
const routed = new Proxy(prisma, { get(target, key) {
  if (key === 'onModuleInit' || key === 'onModuleDestroy') return async () => {};
  if (key === '$transaction') return async (work, ...options) => {
    const activation = context.getStore();
    if (!activation) return target.$transaction(work, ...options);
    try {
      return await target.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.closeout_run',${r.testRun},true),set_config('tnm.closeout_request',${activation.requestId},true),set_config('tnm.closeout_fault_point',${activation.point},true)`;
        return work(tx);
      }, ...options);
    } catch (error) {
      const marker = messages(error).match(/TNM_CLOSEOUT_FAULT:([a-z-]+):(\d+)/);
      if (marker) observed.push({ point: marker[1], rowsInsideDatabase: Number(marker[2]) });
      throw error;
    }
  };
  const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
} });
try {
  await prisma.onModuleInit();
  const instrumentation = (await r.db.query("SELECT count(*)::int AS triggers FROM pg_trigger WHERE tgname IN ('closeout_first_ledger_leg','closeout_later_ledger_leg','closeout_receipt_insertion','closeout_first_escrow_allocation','closeout_final_precommit') AND tgenabled='O'")).rows[0];
  assert.equal(instrumentation.triggers, 5, 'Temporary guards were removed; reinstall through a reviewed new Staging migration before running this phase');
  assert.ok(Date.now() < Date.parse('2026-10-19T00:00:00Z'), 'Instrumentation time window has closed; no fixture writes allowed');
  for (const actor of [r.learner, r.tutor]) await r.login(actor);
  const fixtures = await createPreMatchFixtures(r, { testRun: r.testRun, futureBase: '2040-01-01T00:00:00.000Z' });
  const create = async label => {
    const f = await fixtures.makeDirect(`${r.testRun}:db-fault-${label}`, { feeMinor: '150000', sessionCount: 3 });
    return (await r.call(r.learner, 'requests', 201, { operationId: randomUUID(), offeringId: f.offeringId,
      availabilitySlotIds: f.availabilitySlotIds, format: 'online', goal: `${r.testRun}:db-fault-${label}` })).data.id;
  };
  const fundId = await create('funding'), bindId = await create('binding'), operationId = randomUUID();
  r.objects.sqlFaults = { fundId, bindId, operationId }; r.save('objects.json', r.objects);
  const snapshot = async requestId => ({ financial: await r.securitySnapshot(), state: await r.asActor(r.learner, async tx =>
    (await tx.query(`SELECT r.status,tnm_private.request_tuition_summary(r.id) AS funding,
      (SELECT count(*) FROM public.lessons WHERE request_id=r.id)::int AS lessons,
      (SELECT count(*) FROM public.confirmed_schedule_slots WHERE request_id=r.id)::int AS confirmed,
      (SELECT count(*) FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id WHERE l.request_id=r.id)::int AS escrows
      FROM public.tutoring_requests r WHERE r.id=$1`, [requestId])).rows[0]) });
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(routed).compile();
  app = module.createNestApplication({ rawBody: true, logger: false });
  const appConfig = app.get(ConfigService);
  assert.equal(new URL(appConfig.getOrThrow('SUPABASE_URL')).origin, `https://${r.project}.supabase.co`);
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(appConfig));
  app.setGlobalPrefix('api'); app.use(helmet({ hsts: false })); app.use(cookieParser()); app.use(httpLogging);
  app.enableCors(applicationCorsOptions(appConfig));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalInterceptors({ intercept(ctx, next) {
    const request = ctx.switchToHttp().getRequest();
    const selected = active && ctx.getClass() === ClassesController && request.method === 'POST'
      && request.params?.requestId === active.requestId && request.auth?.userId === active.actorId
      && ((active.action === 'fund' && ctx.getHandler() === ClassesController.prototype.fundPendingRequest)
        || (active.action === 'accept' && ctx.getHandler() === ClassesController.prototype.acceptRequest));
    return selected ? new Observable(subscriber => context.run(active, () => next.handle().subscribe(subscriber))) : next.handle();
  } });
  await app.listen(3001, '127.0.0.1');
  const inject = async (point, requestId, actor, action, body, expectedRows) => {
    const before = await snapshot(requestId), previous = observed.length;
    active = { point, requestId, actorId: actor.account.appUserId, action };
    let response;
    try {
      response = await fetch(`http://127.0.0.1:3001/api/requests/${requestId}/${action}`, { method: 'POST',
        headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json',
          Cookie: [...actor.jar].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': actor.csrf },
        body: JSON.stringify(body), signal: AbortSignal.timeout(35000) });
    } finally { active = null; }
    const data = await response.json();
    r.record(`In-DB injected ${point} HTTP result`, response.status === 503 ? 'PASS' : 'FAIL', { actualStatus: response.status, code: data.code, requestId: data.requestId });
    assert.equal(response.status, 503); assert.equal(observed.length, previous + 1, 'Exact SQL fault marker must be observed, not an unrelated 503');
    assert.deepEqual(observed.at(-1), { point, rowsInsideDatabase: expectedRows });
    assert.deepEqual(await snapshot(requestId), before);
    r.record(`In-DB ${point}: exact partial write reached; HTTP transaction fully rolled back`, 'PASS',
      { requestId, operationId: body.operationId, sqlMarker: observed.at(-1), httpRequestId: data.requestId });
  };
  for (const [point, rows] of [['first-ledger-leg', 1], ['later-ledger-leg', 2], ['receipt-insertion', 1], ['final-precommit', 1]])
    await inject(point, fundId, r.learner, 'fund', { operationId }, rows);
  await r.call(r.learner, `requests/${fundId}/fund`, 200, { operationId });
  const committed = await snapshot(fundId);
  await r.call(r.learner, `requests/${fundId}/fund`, 200, { operationId }); assert.deepEqual(await snapshot(fundId), committed);
  await r.call(r.learner, `requests/${fundId}/cancel`, 200, {});
  await r.call(r.learner, `requests/${bindId}/fund`, 200, { operationId: randomUUID() });
  await inject('first-escrow-allocation', bindId, r.tutor, 'accept', {}, 1);
  await r.call(r.tutor, `requests/${bindId}/accept`, 200, {});
  const matched = await snapshot(bindId); assert.equal(matched.state.lessons, 3); assert.equal(matched.state.escrows, 3);
  await r.call(r.tutor, `requests/${bindId}/accept`, 200, {}); assert.deepEqual(await snapshot(bindId), matched);
  r.save('sql-fault-evidence.json', { project: r.project, testRun: r.testRun, fixtures: r.objects.sqlFaults, observed, retried: true });
  await r.integrity('After all five in-DB fault boundaries and exact retries');
} catch (error) {
  r.record('SQL boundary closeout stopped', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 240) : undefined }); process.exitCode = 1;
} finally {
  active = null; if (app) await app.close(); context.disable(); await prisma.onModuleDestroy(); await r.close();
}
