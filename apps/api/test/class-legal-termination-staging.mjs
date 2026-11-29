// SQL behavior on one existing Staging fixture. Only the temporary Auth sessions
// are created outside rollback; no Storage object or decision is persisted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const requestId = '93715ce0-146e-4ffc-9e10-391de562de3b';
const learnerId = '02550408-ce9f-4647-8def-a4e610537e6f';
const tutorId = '1baac0d2-a9e4-43fe-9198-38357c27a7dd';
const api = new URL('../', import.meta.url);
const fixtures = new URL('../../../artifacts/staging-test/', import.meta.url);
const testFixture = new URL('attendance-1794052973223-0d6c8ea3/manifest.local.json', fixtures);
const adminFixture = new URL('stg-ident-20261127/', fixtures);
const read = name => import(new URL('node_modules/.cache/tnm-class-lifecycle-journey/' + name + '.js', api));
const port = 44592;
let phase = 'verify staging target';
let app, db, learner, admin;

function target(dsn, role) {
  const url = new URL(dsn);
  assert.equal(decodeURIComponent(url.username), `${role}.${project}`);
  assert.equal(url.pathname, '/postgres');
  assert.match(url.hostname, /\.pooler\.supabase\.com$/u);
  assert.ok([...url.searchParams.keys()].every(key =>
    ['sslmode','sslrootcert','connection_limit','pool_timeout','pgbouncer'].includes(key)));
}

function native(path, input, session) {
  return new Promise((resolve, reject) => {
    const body = input === undefined ? null : JSON.stringify(input);
    const req = request(`http://127.0.0.1:${port}/api${path}`, {
      method: 'POST', timeout: 20000,
      headers: {
        'X-TNM-Client': 'native',
        ...(body ? {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)} : {}),
        ...(session ? { Authorization: 'Bearer ' + session.tokens.accessToken,
          'X-Account-Id': session.context.accountId, 'X-Account-Context': session.context.context } : {}),
      },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode !== (path === '/auth/login' ? 200 : 204)) {
          reject(new Error(`Auth ${path} returned HTTP ${res.statusCode}`));
          return;
        }
        try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null); }
        catch { reject(new Error('Invalid auth response')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Local auth timeout')));
    req.end(body ?? undefined);
  });
}

async function login(fixture) {
  const session = await native('/auth/login', { role: fixture.role, email: fixture.email, password: fixture.password });
  assert.equal(session.state, 'authenticated');
  assert.equal(session.context.accountId, fixture.userId);
  assert.equal(session.user.role, fixture.role);
  assert.match(session.tokens.refreshToken.slice(0,36), /^[0-9a-f-]{36}$/u);
  return session;
}

function stageAdmin() {
  const { accountId } = JSON.parse(readFileSync(new URL('admin-evidence.json', adminFixture)));
  const unwrap = '$s=ConvertTo-SecureString ([Console]::In.ReadToEnd()); $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}';
  const result = spawnSync('pwsh.exe', ['-NoProfile','-NonInteractive','-Command',unwrap], {
    input: readFileSync(new URL('admin-secret.dpapi', adminFixture),'utf8'), windowsHide:true, encoding:'utf8',
  });
  assert.equal(result.status, 0);
  const credentials = JSON.parse(result.stdout);
  assert.equal(credentials.project, project);
  assert.match(credentials.email, /^tnm-admin-/u);
  return { ...credentials, userId: accountId, role:'admin' };
}

async function launch(env) {
  const module = await Test.createTestingModule({imports:[(await read('app.module')).AppModule]})
    .overrideProvider(ConfigService).useValue(new ConfigService({ ...env, PORT: String(port), ATTENDANCE_CLEANUP_ENABLED: 'false' }))
    .compile();
  module.get(ConfigService).skipProcessEnv = true;
  for (const source of [
    'common/runtime-metrics.service','payments/payments.service','classes/classes.service','classes/restricted-class-cleanup.service',
    'classes/renewal-reminders.service','users/avatars.service','tutors/video-processing.service','tutors/tutor-videos.service',
    'tutors/tutor-documents.service','auth/auth-flow.service','lessons/completion.service','lessons/attendance-capture.service',
    'lessons/absence-notices.service','identity/ekyc-evidence.service',
  ]) {
    const worker = Object.values(await read(source)).find(value => typeof value === 'function' && value.prototype?.onModuleInit);
    assert.ok(worker, `Missing worker ${source}`);
    module.get(worker).onModuleInit = () => {};
  }
  const local = module.createNestApplication({logger:false,rawBody:true});
  local.setGlobalPrefix('api');
  local.use(cookieParser());
  local.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));
  await local.listen(port,'127.0.0.1');
  return local;
}

const row = async (sql, values = []) => (await db.query(sql, values)).rows[0];
const lookup = session => session.tokens.refreshToken.slice(0,36);
const actor = session => row("SELECT set_config('tnm.actor_user_id',$1,true)", [session.context.accountId]);
const deny = async (work, code) => {
  await db.query('SAVEPOINT denied');
  await assert.rejects(work, error => error.code === code);
  await db.query('ROLLBACK TO SAVEPOINT denied');
  await db.query('RELEASE SAVEPOINT denied');
};
const fingerprint = () => row(`
  SELECT (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.request_id) FROM tnm_private.request_tuition_reservations f
    WHERE f.request_id=$1) AS reserve,
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.lesson_id) FROM tnm_private.request_tuition_allocations a WHERE a.request_id=$1) AS allocations,
  (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM tnm_private.request_tuition_allocations a
    JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id WHERE a.request_id=$1) AS escrows,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public.ledger_transactions t WHERE t.reference_id=$1
    OR t.id=(SELECT initial_transaction_id FROM tnm_private.request_tuition_reservations WHERE request_id=$1)) AS transactions,
  (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id=e.transaction_id
    WHERE t.reference_id=$1 OR t.id=(SELECT initial_transaction_id FROM tnm_private.request_tuition_reservations WHERE request_id=$1)) AS entries,
  (SELECT count(*)::int FROM tnm_private.class_termination_financial_audits a
    JOIN tnm_private.class_terminations t ON t.id=a.termination_id WHERE t.request_id=$1) AS penalties,
  (SELECT count(*)::int FROM tnm_private.class_termination_discipline_refs d WHERE d.account_id=ANY($2::uuid[])) AS discipline
`, [requestId,[learnerId,tutorId]]);
const counts = () => row(`
  SELECT count(*)::int AS total,
    count(*) FILTER (WHERE l.starts_at>clock_timestamp() AND l.status='scheduled' AND s.status='confirmed')::int AS future,
    count(*) FILTER (WHERE l.status='cancelled' AND s.status='cancelled')::int AS cancelled,
    count(*) FILTER (WHERE x.class_termination_id IS NOT NULL
      AND tnm_private.class_termination_cancelled_lesson(l.request_id,l.id))::int AS linked
  FROM public.lessons l LEFT JOIN public.confirmed_schedule_slots s ON s.id=l.confirmed_schedule_slot_id
  LEFT JOIN public.lesson_cancellations x ON x.lesson_id=l.id WHERE l.request_id=$1
`, [requestId]);

try {
  const env = parse(readFileSync(new URL('.env',api)));
  const config = parse(readFileSync(new URL('.env.staging.runtime.local',api)));
  assert.equal(new URL(env.SUPABASE_URL).origin,`https://${project}.supabase.co`);
  assert.notEqual(env.NODE_ENV,'production');
  target(env.DATABASE_URL,'tnm_backend');
  target(config.TNM_STAGING_MIGRATION_DATABASE_URL,'postgres');
  db = new pg.Client({connectionString:config.TNM_STAGING_MIGRATION_DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:15000});
  await db.connect();
  const before = await counts();
  assert.deepEqual(before,{total:4,future:4,cancelled:0,linked:0},'Exact dormant fixture is no longer four future sessions');
  const pair = await row(`SELECT r.learner_id,t.user_id AS tutor_id,r.status FROM public.tutoring_requests r
    JOIN public.tutor_profiles t ON t.id=r.tutor_id WHERE r.id=$1`,[requestId]);
  assert.deepEqual(pair,{learner_id:learnerId,tutor_id:tutorId,status:'accepted'});
  assert.equal((await row("SELECT count(*)::int AS n FROM supabase_migrations.schema_migrations WHERE version='20261128106000'")).n,1);

  phase = 'real local API role sessions';
  const manifest=JSON.parse(readFileSync(testFixture));
  assert.equal(manifest.project,project);
  const fixture=manifest.fixtures.find(item=>item.role==='learner' && item.userId===learnerId);
  assert.ok(fixture?.email.includes('tnm-attendance'));
  app = await launch(env);
  learner=await login(fixture);
  admin=await login(stageAdmin());
  const adminId=admin.context.accountId;

  phase = 'begin rollback-only fixture';
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout='3s'");
  const beforeMoney = await fingerprint();
  assert.equal(beforeMoney.reserve[0].status,'bound');
  assert.equal(beforeMoney.escrows.length,4);
  const prior = await row('SELECT count(*)::int AS n FROM tnm_private.class_terminations WHERE request_id=$1',[requestId]);
  assert.equal(prior.n,0);
  let evidence = await row(`SELECT e.id FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
    WHERE l.request_id=$1 AND e.status='ready' AND e.owner_user_id IN ($2,$3,$4)
      AND e.sha256 ~ '^[a-f0-9]{64}$' ORDER BY e.id LIMIT 1`,[requestId,adminId,learnerId,tutorId]);
  const evidenceSource = evidence ? 'existing-ready-metadata' : 'rollback-only-ready-metadata';
  if (!evidence) {
    const id=randomUUID(), text=Buffer.from('Staging regression evidence metadata only');
    evidence=await row(`INSERT INTO tnm_private.lesson_evidence
      (id, lesson_id, owner_user_id, purpose, object_path, status, sha256, size_bytes, mime_type, uploaded_at)
      SELECT $2,l.id,$3,'response',l.id||'/'||$2::uuid||'.png','ready',$4,$5,'image/png',clock_timestamp()
      FROM public.lessons l WHERE l.request_id=$1 ORDER BY l.starts_at LIMIT 1 RETURNING id`,
    [requestId,id,adminId,createHash('sha256').update(text).digest('hex'),text.length]);
  }
  assert.ok(evidence?.id);
  const legal=(session, ids = [evidence.id], reference = 'STAGING-ROLLBACK-LEGAL-01') => row(
    'SELECT tnm_private.verify_class_legal_termination($1,$2,$3,$4,$5,$6,$7::uuid[]) AS result',
    [session.context.accountId,lookup(session),requestId,reference,'STAGING TEST AUTHORITY',
      'Staging regression fixture only. Không phải quyết định pháp lý.',ids]);
  const voluntary=(session, action, body={}) => row('SELECT tnm_private.class_termination_command($1,$2,$3,$4,$5::jsonb) AS result',
    [session.context.accountId,requestId,lookup(session),action,JSON.stringify(body)]);

  phase = 'runtime grants and role/evidence gates';
  const grants=await row(`SELECT has_function_privilege('tnm_backend',
    'tnm_private.verify_class_legal_termination(uuid,uuid,uuid,text,text,text,uuid[])','EXECUTE') AS backend,
    has_function_privilege('authenticated',
    'tnm_private.verify_class_legal_termination(uuid,uuid,uuid,text,text,text,uuid[])','EXECUTE') AS client`);
  assert.deepEqual(grants,{backend:true,client:false});
  await actor(learner);
  await deny(()=>legal(learner),'CT002');
  const pending=(await voluntary(learner,'request',{reason:'Staging rollback: voluntary request pending'})).result.termination;
  assert.equal(pending.status,'awaiting_response');
  await actor(admin);
  await deny(()=>voluntary(admin,'read'),'CT004');
  await deny(()=>legal(admin,[randomUUID()]),'CT001');
  await deny(()=>legal(admin,[evidence.id,evidence.id]),'CT001');
  await deny(()=>row('SELECT tnm_private.verify_class_legal_termination($1,$2,$3,$4,$5,$6,$7::uuid[])',
    [adminId,lookup(learner),requestId,'wrong-session','Fixture authority','Mismatched Admin session fixture',[evidence.id]]),'CT002');

  phase = 'legal action and idempotency';
  const {result}=await legal(admin);
  assert.equal(result.effect,'applied');
  assert.ok(result.terminationEffectiveAt);
  assert.deepEqual((await legal(admin)).result,result);
  await deny(()=>legal(admin,[evidence.id],'STAGING-ROLLBACK-OTHER-REFERENCE'),'CT008');
  await actor(learner);
  const after=(await voluntary(learner,'read')).result.termination;
  assert.equal(after.id,pending.id);
  assert.equal(after.source,'legal');
  assert.equal(after.status,'effective');
  assert.equal(after.terminationEffectiveAt,result.terminationEffectiveAt);
  await deny(()=>voluntary(learner,'confirm',{expectedRevision:after.revision}),'CT006');
  phase = 'future release without financial or discipline mutation';
  assert.deepEqual(await counts(),{total:4,future:0,cancelled:4,linked:4});
  assert.deepEqual(await fingerprint(),beforeMoney);
  assert.equal((await row("SELECT count(*)::int AS n FROM public.audit_logs WHERE entity_id=$1 AND action='class.termination.legal'",[requestId])).n,1);
  const notified=(await row(`SELECT array_agg(recipient_id ORDER BY recipient_id) AS accounts FROM public.notifications
    WHERE recipient_id IN ($1,$2) AND type='class_termination_updated'
      AND title='Thông báo quyết định pháp lý về lớp' AND created_at>=transaction_timestamp()`,[learnerId,tutorId])).accounts;
  assert.deepEqual(notified,[learnerId,tutorId].sort());

  phase = 'verify hosted rollback';
  await db.query('ROLLBACK');
  assert.deepEqual(await counts(),before);
  assert.deepEqual(await fingerprint(),beforeMoney);
  assert.deepEqual(await row(`SELECT
    (SELECT count(*)::int FROM tnm_private.class_legal_termination_decisions WHERE request_id=$1) AS legal,
    (SELECT count(*)::int FROM tnm_private.class_terminations WHERE request_id=$1) AS termination
  `,[requestId]),{legal:0,termination:0});
  console.log(JSON.stringify({status:'PASS',mode:'staging-rollback',requestId,activeFutureLessonsChecked:4,
    evidenceSource,authenticatedRoles:['learner','admin'],runtimeGrantVerified:true,
    financialFingerprintUnchanged:true,persistedDecisions:0}));
} catch(error) {
  process.exitCode=1;
  console.error(JSON.stringify({status:'FAIL',phase,code:error.code??error.name,
    message: String(error.message??'').replace(/(?:postgres(?:ql)?|https?):\/\/\S+/gu,'[redacted URL]').slice(0,250)}));
} finally {
  await db?.query('ROLLBACK').catch(()=>{});
  await db?.end().catch(()=>{});
  for (const session of [admin,learner]) if (session) await native('/auth/logout',undefined,session).catch(()=>{});
  await app?.close();
}
