// Root-controlled integration helper. Importing never connects, reads credentials, or runs tests.
// Uses the actual compiled ClassesService and real restricted-role Prisma transactions.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

const project = 'axluynjbepziayabjlnv';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function snapshot(prisma, learnerId, requestId) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${learnerId},true)`;
    const [row] = await tx.$queryRaw`
      SELECT jsonb_build_object(
        'requestId',r.id,'status',r.status,'goal',r.goal,'learnerId',r.learner_id,'tutorUserId',t.user_id,
        'sessionCount',(SELECT count(*) FROM public.request_schedule_slots WHERE request_id=r.id),
        'firstStart',(SELECT min(starts_at) FROM public.request_schedule_slots WHERE request_id=r.id),
        'funding',tnm_private.request_tuition_summary(r.id),
        'lessons',(SELECT COALESCE(jsonb_agg(l.id ORDER BY l.id),'[]'::jsonb) FROM public.lessons l WHERE l.request_id=r.id),
        'confirmed',(SELECT COALESCE(jsonb_agg(c.id ORDER BY c.id),'[]'::jsonb) FROM public.confirmed_schedule_slots c WHERE c.request_id=r.id),
        'escrows',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',o.id,'status',o.status,'amount',o.amount_minor::text) ORDER BY o.id),'[]'::jsonb)
          FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id WHERE l.request_id=r.id),
        'availability',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'status',a.status,'startsAt',a.starts_at,'endsAt',a.ends_at) ORDER BY a.id),'[]'::jsonb)
          FROM public.tutor_availability_slots a WHERE a.id IN (SELECT source_tutor_availability_slot_id FROM public.request_schedule_slots WHERE request_id=r.id)),
        'ledger',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',x.id,'type',x.transaction_type,'status',x.status,'key',x.idempotency_key,
          'legs',(SELECT jsonb_agg(jsonb_build_object('accountId',e.financial_account_id,'amount',e.amount_minor::text) ORDER BY e.financial_account_id) FROM public.ledger_entries e WHERE e.transaction_id=x.id)) ORDER BY x.id),'[]'::jsonb)
          FROM public.ledger_transactions x WHERE x.reference_id=r.id),
        'availableMinor',(SELECT balance_minor::text FROM public.financial_account_balances WHERE owner_user_id=r.learner_id AND account_type='user_available' AND currency='VND')
      ) AS data FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
      WHERE r.id=${requestId}::uuid AND r.learner_id=${learnerId}::uuid AND r.source_type='direct'`;
    assert.ok(row?.data, 'Root must supply an existing owned direct request');
    return row.data;
  });
}

export function failureProxy(prisma, { point, requestId, sessionCount, evidence, failure }) {
  return new Proxy(prisma, {
    get(target, key) {
      if (key !== '$transaction') {
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return (work, ...options) => {
        assert.equal(typeof work, 'function', 'Only callback transactions are instrumented');
        return target.$transaction(async tx => {
          const result = await work(new Proxy(tx, {
          get(transaction, property) {
            if (property === 'lessons' && point === 'after-first-lesson') {
              return new Proxy(transaction.lessons, {
                get(delegate, method) {
                  if (method !== 'create') {
                    const value = Reflect.get(delegate, method);
                    return typeof value === 'function' ? value.bind(delegate) : value;
                  }
                  return async (...args) => {
                    assert.equal(args[0]?.data?.request_id, requestId);
                    const result = await delegate.create(...args);
                    const [counts] = await transaction.$queryRaw`
                      SELECT (SELECT count(*)::int FROM public.lessons WHERE request_id=${requestId}::uuid) AS lessons,
                        (SELECT count(*)::int FROM public.confirmed_schedule_slots WHERE request_id=${requestId}::uuid) AS confirmed`;
                    assert.deepEqual(counts, { lessons: 1, confirmed: 1 });
                    evidence.push({ point, lessonsWrittenInsideTransaction: counts.lessons, confirmedWrittenInsideTransaction: counts.confirmed });
                    throw failure;
                  };
                },
              });
            }
            const value = Reflect.get(transaction, property);
            if (property === '$queryRaw' && point === 'after-escrow-bind') {
              return async (...args) => {
                const result = await value.apply(transaction, args);
                const sql = Array.isArray(args[0]) ? args[0].join('?') : '';
                if (/\bSELECT\s+tnm_private\.bind_request_tuition\s*\(/i.test(sql)) {
                  assert.ok(args.slice(1).includes(requestId), 'Binding must target only the supplied fixture');
                  const [counts] = await transaction.$queryRaw`
                    SELECT (SELECT count(*)::int FROM public.lessons WHERE request_id=${requestId}::uuid) AS lessons,
                      (SELECT count(*)::int FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id WHERE l.request_id=${requestId}::uuid) AS escrows,
                      tnm_private.request_tuition_summary(${requestId}::uuid) AS funding`;
                  assert.equal(counts.lessons, sessionCount);
                  assert.equal(counts.escrows, sessionCount);
                  assert.equal(counts.funding.fundingStatus, 'bound');
                  evidence.push({ point, lessonsWrittenInsideTransaction: counts.lessons, escrowsWrittenInsideTransaction: counts.escrows,
                    fundingStatusInsideTransaction: counts.funding.fundingStatus });
                  throw failure;
                }
                return result;
              };
            }
            return typeof value === 'function' ? value.bind(transaction) : value;
          },
          }));
          if (point === 'before-commit') {
            const [counts] = await tx.$queryRaw`
              SELECT r.status,(SELECT count(*)::int FROM public.lessons WHERE request_id=r.id) AS lessons,
                (SELECT count(*)::int FROM tnm_private.wallet_sandbox_operations o JOIN public.lessons l ON l.id=o.lesson_id WHERE l.request_id=r.id) AS escrows,
                tnm_private.request_tuition_summary(r.id) AS funding FROM public.tutoring_requests r WHERE r.id=${requestId}::uuid`;
            assert.equal(counts.status, 'accepted');
            assert.equal(counts.lessons, sessionCount);
            assert.equal(counts.escrows, sessionCount);
            assert.equal(counts.funding.fundingStatus, 'bound');
            evidence.push({ point, requestStatusInsideTransaction: counts.status, lessonsWrittenInsideTransaction: counts.lessons,
              escrowsWrittenInsideTransaction: counts.escrows, fundingStatusInsideTransaction: counts.funding.fundingStatus });
            throw failure;
          }
          return result;
        }, ...options);
      };
    },
  });
}

/**
 * Root must supply a real initialized PrismaService, projectRef, testRun, learnerId,
 * tutorUserId and one isolated, already-funded direct requestId with >=2 sessions.
 * Its goal must start '<testRun>:', with the first lesson >=5 minutes away.
 * Suspend other mutation groups for the supplied pair while comparing snapshots.
 * Leaves the original pending reservation intact; root later accepts/cancels it normally.
 * These are service + DB rollback checks, not HTTP failure-injection evidence.
 */
export async function runFinancialFailureRollback({ prisma, projectRef, testRun, requestId, learnerId, tutorUserId, record = () => {} }) {
  assert.equal(projectRef, project, 'Refusing non-designated Staging');
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  for (const id of [requestId, learnerId, tutorUserId]) assert.match(id, uuid);
  assert.notEqual(learnerId, tutorUserId);
  const [role] = await prisma.$queryRaw`
    SELECT current_user::text AS current_role,session_user::text AS session_role,
      r.rolsuper,r.rolbypassrls,r.rolinherit FROM pg_roles r WHERE r.rolname=current_user`;
  assert.deepEqual(role, { current_role: 'tnm_backend', session_role: 'tnm_backend', rolsuper: false, rolbypassrls: false, rolinherit: false });
  const { ClassesService } = await import('../dist/classes/classes.service.js');
  const before = await snapshot(prisma, learnerId, requestId);
  assert.ok(before.goal?.startsWith(`${testRun}:`), 'Request must belong to this exact fixture namespace');
  assert.equal(before.learnerId, learnerId);
  assert.equal(before.tutorUserId, tutorUserId);
  assert.equal(before.status, 'pending');
  assert.equal(before.funding.fundingStatus, 'reserved');
  assert.ok(Number.isInteger(before.sessionCount) && before.sessionCount >= 2);
  assert.deepEqual(before.lessons, []);
  assert.deepEqual(before.confirmed, []);
  assert.deepEqual(before.escrows, []);
  assert.equal(before.availability.length, before.sessionCount);
  assert.ok(before.availability.every(slot => slot.status === 'available'));
  assert.equal(before.ledger.length, 1);
  assert.equal(before.ledger[0].type, 'escrow_hold');
  assert.equal(before.ledger[0].status, 'posted');
  assert.equal(before.ledger[0].legs.reduce((sum, leg) => sum + BigInt(leg.amount), 0n), 0n);
  const evidence = [];
  for (const point of ['after-first-lesson', 'after-escrow-bind', 'before-commit']) {
    const [{ now }] = await prisma.$queryRaw`SELECT clock_timestamp() AS now`;
    assert.ok(Date.parse(before.firstStart) - new Date(now).getTime() >= 300000, 'Use a future fixture; do not backdate or race expiry');
    const failure = new Error(`Intentional Staging rollback: ${point}`);
    const service = new ClassesService(failureProxy(prisma, { point, requestId, sessionCount: before.sessionCount, evidence, failure }));
    await assert.rejects(service.acceptRequest(tutorUserId, requestId), error => error === failure || error?.cause === failure,
      'The injected failure must be reached; an earlier real DB error is not a passing rollback case');
    assert.equal(evidence.at(-1)?.point, point);
    const after = await snapshot(prisma, learnerId, requestId);
    assert.deepEqual(after, before, `${point}: request, original hold, wallet, availability, bookings and escrows must match baseline`);
    record(`Failure injection ${point}: real service + restricted DB fully rolled back`, 'PASS', { requestId, ...evidence.at(-1) });
  }
  return { requestId, evidence, statusAfter: before.status, fundingStatusAfter: before.funding.fundingStatus,
    limitation: 'Escrow insertion is inside one SQL function; injection occurs after the full bind, not after its first escrow.' };
}

/**
 * Separate fresh UNFUNDED fixture: simulate the funding transaction committing,
 * then losing its service response. Retry the same operationId through the real
 * service and require the existing receipt to return with one hold/debit only.
 * Unlike the rollback cases this intentionally leaves a funded pending request.
 * Root owns subsequent normal cancellation/acceptance; no rows are deleted here.
 */
export async function runFundingLostResponse({ prisma, projectRef, testRun, requestId, learnerId, tutorUserId, operationId, record = () => {} }) {
  assert.equal(projectRef, project);
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  for (const id of [requestId, learnerId, tutorUserId, operationId]) assert.match(id, uuid);
  assert.equal(operationId[14], '4', 'Funding receipt operationId must be UUIDv4');
  const [role] = await prisma.$queryRaw`SELECT current_user::text AS current_role,session_user::text AS session_role`;
  assert.deepEqual(role, { current_role: 'tnm_backend', session_role: 'tnm_backend' });
  const { ClassesService } = await import('../dist/classes/classes.service.js');
  const before = await snapshot(prisma, learnerId, requestId);
  assert.ok(before.goal?.startsWith(`${testRun}:`));
  assert.equal(before.tutorUserId, tutorUserId);
  assert.equal(before.status, 'pending');
  assert.equal(before.funding.fundingStatus, 'unfunded');
  assert.ok(before.sessionCount >= 2);
  assert.deepEqual(before.ledger, []);
  assert.deepEqual(before.lessons, []);
  assert.deepEqual(before.confirmed, []);
  const [{ now }] = await prisma.$queryRaw`SELECT clock_timestamp() AS now`;
  assert.ok(Date.parse(before.firstStart) - new Date(now).getTime() >= 300000);
  assert.ok(BigInt(before.availableMinor) >= BigInt(before.funding.amountMinor), 'Root must provide enough sandbox available balance');
  const failure = new Error('Intentional Staging lost response after funding commit');
  let committed = false;
  const lostResponsePrisma = new Proxy(prisma, {
    get(target, key) {
      if (key === '$transaction') return async (...args) => {
        await target.$transaction(...args);
        committed = true;
        throw failure;
      };
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await assert.rejects(new ClassesService(lostResponsePrisma).fundPendingRequest(learnerId, requestId, operationId),
    error => error === failure || error?.cause === failure, 'Only the deliberate post-commit response loss is expected');
  assert.equal(committed, true);
  const afterCommit = await snapshot(prisma, learnerId, requestId);
  assert.equal(afterCommit.funding.fundingStatus, 'reserved');
  assert.equal(afterCommit.funding.amountMinor, before.funding.amountMinor);
  assert.equal(afterCommit.status, 'pending');
  assert.equal(afterCommit.ledger.length, 1);
  assert.equal(afterCommit.ledger[0].type, 'escrow_hold');
  assert.equal(BigInt(afterCommit.availableMinor), BigInt(before.availableMinor) - BigInt(before.funding.amountMinor));
  const result = await new ClassesService(prisma).fundPendingRequest(learnerId, requestId, operationId);
  assert.deepEqual(result, afterCommit.funding);
  assert.deepEqual(await snapshot(prisma, learnerId, requestId), afterCommit, 'Same operationId replay must not debit, post, or book again');
  const receipts = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${learnerId},true)`;
    return tx.$queryRaw`SELECT operation_kind,response FROM public.core_api_mutation_receipts
      WHERE actor_user_id=${learnerId}::uuid AND operation_id=${operationId}::uuid`;
  });
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].operation_kind, 'request_tuition_funding');
  assert.deepEqual(receipts[0].response, result);
  record('Lost response after funding commit: same receipt replays one real hold/debit', 'PASS', { requestId, operationId });
  return { requestId, operationId, committed: true, replayed: true, funding: result };
}

/**
 * Real HTTP failure injection in a temporary AppModule on 127.0.0.1:3001.
 * Uses existing authenticated Tutor cookies/CSRF and all original guards/providers.
 * Only this exact owned fixture's acceptRequest handler can activate the proxy.
 * No fault header, production endpoint, database trigger, or role change is added.
 * Root runs this explicitly, pauses other mutation groups, then retries normally
 * on its existing :3000 server. Importing this module still performs no I/O.
 */
export async function runHttpFinancialFailureRollback(runtime, fixture, prisma) {
  assert.equal(runtime.projectRef ?? runtime.project, project);
  const tutor = runtime.clients?.tutor ?? runtime.tutor;
  const learner = runtime.clients?.learner ?? runtime.learner;
  const tutorUserId = tutor?.account?.appUserId, learnerId = learner?.account?.appUserId;
  const { requestId } = fixture;
  const testRun = fixture.testRun ?? runtime.testRun;
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  for (const id of [requestId, learnerId, tutorUserId]) assert.match(id, uuid);
  assert.ok(tutor.jar instanceof Map && tutor.jar.size > 0 && typeof tutor.csrf === 'string' && tutor.csrf.length > 0,
    'Root must supply an existing real authenticated Tutor session and CSRF token');
  const [role] = await prisma.$queryRaw`
    SELECT current_user::text AS current_role,session_user::text AS session_role,
      r.rolsuper,r.rolbypassrls,r.rolinherit FROM pg_roles r WHERE r.rolname=current_user`;
  assert.deepEqual(role, { current_role: 'tnm_backend', session_role: 'tnm_backend', rolsuper: false, rolbypassrls: false, rolinherit: false });
  const before = await snapshot(prisma, learnerId, requestId);
  assert.ok(before.goal?.startsWith(`${testRun}:`));
  assert.equal(before.tutorUserId, tutorUserId);
  assert.equal(before.status, 'pending');
  assert.equal(before.funding.fundingStatus, 'reserved');
  assert.ok(Number.isInteger(before.sessionCount) && before.sessionCount >= 2);
  assert.deepEqual(before.lessons, []);
  assert.deepEqual(before.confirmed, []);
  assert.deepEqual(before.escrows, []);
  assert.equal(before.availability.length, before.sessionCount);
  assert.ok(before.availability.every(slot => slot.status === 'available'));
  const [{ Test }, { ValidationPipe }, { ConfigService }, { Observable }, { default: cookieParser }, { default: helmet },
    { AppModule }, { PrismaService }, { ClassesController }, { httpLogging }, { applicationCorsOptions, trustedProxyConfig }] = await Promise.all([
    import('@nestjs/testing'), import('@nestjs/common'), import('@nestjs/config'), import('rxjs'), import('cookie-parser'), import('helmet'),
    import('../dist/app.module.js'), import('../dist/prisma/prisma.service.js'), import('../dist/classes/classes.controller.js'),
    import('../dist/common/http-logging.middleware.js'), import('../dist/auth/auth-security.config.js'),
  ]);
  const storage = new AsyncLocalStorage();
  const routedPrisma = new Proxy(prisma, {
    get(target, key) {
      // This application borrows the root-owned initialized Prisma connection.
      if (key === 'onModuleInit' || key === 'onModuleDestroy') return async () => {};
      if (key === '$transaction') return (...args) => {
        const activation = storage.getStore();
        return activation ? failureProxy(target, activation).$transaction(...args) : target.$transaction(...args);
      };
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService).useValue(routedPrisma).compile();
  const app = module.createNestApplication({ rawBody: true, logger: false });
  const evidence = [];
  let active = null;
  try {
    const config = app.get(ConfigService);
    assert.equal(new URL(config.getOrThrow('SUPABASE_URL')).origin, `https://${project}.supabase.co`);
    const configuredDatabase = new URL(config.getOrThrow('DATABASE_URL'));
    assert.equal(decodeURIComponent(configuredDatabase.username), `tnm_backend.${project}`);
    assert.ok(configuredDatabase.hostname.endsWith('.pooler.supabase.com'));
    app.getHttpAdapter().getInstance().set('trust proxy', trustedProxyConfig(config));
    app.setGlobalPrefix('api');
    app.use(helmet({ hsts: config.get('NODE_ENV') === 'production' }));
    app.use(cookieParser());
    app.use(httpLogging);
    app.enableCors(applicationCorsOptions(config));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalInterceptors({
      intercept(context, next) {
        const request = context.switchToHttp().getRequest();
        const selected = active && context.getClass() === ClassesController
          && context.getHandler() === ClassesController.prototype.acceptRequest
          && request.method === 'POST' && request.params?.requestId === requestId && request.auth?.userId === tutorUserId;
        if (!selected) return next.handle();
        const activation = active;
        return new Observable(subscriber => storage.run(activation, () => next.handle().subscribe(subscriber)));
      },
    });
    await app.listen(3001, '127.0.0.1');
    for (const point of ['after-first-lesson', 'after-escrow-bind', 'before-commit']) {
      const [{ now }] = await prisma.$queryRaw`SELECT clock_timestamp() AS now`;
      assert.ok(Date.parse(before.firstStart) - new Date(now).getTime() >= 300000, 'Use a future fixture; do not race expiry');
      const pointEvidence = [];
      active = { point, requestId, sessionCount: before.sessionCount, evidence: pointEvidence,
        failure: new Error(`Intentional HTTP Staging rollback: ${point}`) };
      let response;
      try {
        response = await fetch(`http://127.0.0.1:3001/api/requests/${requestId}/accept`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(35000),
          headers: { Origin: 'http://127.0.0.1:5173', Accept: 'application/json', 'Content-Type': 'application/json',
            Cookie: [...tutor.jar].map(([key, value]) => `${key}=${value}`).join('; '), 'X-CSRF-Token': tutor.csrf }, body: '{}',
        });
      } finally { active = null; }
      const body = await response.json();
      assert.equal(response.status, 503, `${point}: expected deliberate service failure after the real guards`);
      assert.equal(body.code, 'SERVICE_UNAVAILABLE');
      assert.equal(pointEvidence.length, 1, 'The selected DB injection must be reached; an unrelated HTTP 503 cannot pass');
      assert.equal(pointEvidence[0].point, point);
      assert.deepEqual(await snapshot(prisma, learnerId, requestId), before,
        `${point}: HTTP failure must fully restore request, wallet, original hold, availability, bookings and escrows`);
      const row = { ...pointEvidence[0], actualStatus: response.status, requestId, httpRequestId: body.requestId };
      evidence.push(row);
      runtime.record(`HTTP failure injection ${point}: real guards/service/restricted DB rolled back`, 'PASS', row);
    }
    return { requestId, port: 3001, evidence, statusAfter: before.status, fundingStatusAfter: before.funding.fundingStatus };
  } finally {
    active = null;
    await app.close();
    storage.disable();
  }
}
