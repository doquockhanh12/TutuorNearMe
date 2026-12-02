import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const appRoot = new URL('../', import.meta.url);
const fixtureRoot = new URL('../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/', import.meta.url);
const expectedAccount = { learner: '02550408-ce9f-4647-8def-a4e610537e6f', tutor: '1baac0d2-a9e4-43fe-9198-38357c27a7dd' };
const week = 7 * 86_400_000;
const duration = 15 * 60_000;
const day = 86_400_000;
const stages = ['open', 'check-in', 'check-out', 'complete', 'terminate', 'settle', 'status'];

export { stateFor, launch, loadFixtures, readAdminFixture, transport, login, readMoney, readStaging, requestCloseout, runSettlementWorker };

function loadFixtures() {
  const manifest = JSON.parse(readFileSync(new URL('manifest.local.json', fixtureRoot), 'utf8'));
  assert.equal(manifest.project, project);
  const fixtures = Object.fromEntries(Object.entries(expectedAccount).map(([role, userId]) => {
    const fixture = manifest.fixtures.find(entry => entry.role === role);
    assert.equal(fixture?.userId, userId);
    assert.ok(fixture.password && fixture.email.includes('tnm-attendance'));
    return [role, fixture];
  }));
  assert.notEqual(fixtures.learner.authId, fixtures.tutor.authId);
  return fixtures;
}

function readAdminFixture() {
  const dir = new URL('../stg-ident-20261127/', fixtureRoot);
  const { accountId } = JSON.parse(readFileSync(new URL('admin-evidence.json', dir)));
  const command = '$s=ConvertTo-SecureString ([Console]::In.ReadToEnd()); $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}';
  const result = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8', windowsHide: true, input: readFileSync(new URL('admin-secret.dpapi', dir), 'utf8'),
  });
  assert.equal(result.status, 0, 'Authorized Staging Admin fixture unavailable');
  const fixture = JSON.parse(result.stdout);
  assert.equal(fixture.project, project);
  assert.match(fixture.email, /^tnm-admin-/u);
  return { role: 'admin', userId: accountId, email: fixture.email, password: fixture.password };
}

function assertStagingDsn(dsn, role) {
  const target = new URL(dsn);
  assert.equal(decodeURIComponent(target.username), `${role}.${project}`);
  assert.equal(target.pathname, '/postgres');
  assert.match(target.hostname, /\.pooler\.supabase\.com$/u);
  assert.ok([...target.searchParams.keys()].every(key =>
    ['sslmode', 'sslrootcert', 'connection_limit', 'pool_timeout', 'pgbouncer'].includes(key)));
}

function stateFor(statePath, firstStart, format, stage) {
  const path = statePath instanceof URL ? fileURLToPath(statePath) : resolve(statePath);
  let state;
  try { state = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT' || stage !== 'open') throw error;
    assert.ok(Date.parse(firstStart) > Date.now() + 5 * 60_000, 'Choose a future first lesson');
    assert.ok(['in_person', 'online'].includes(format));
    state = {
      project, firstStart: new Date(firstStart).toISOString(), format, operations: {},
      sessions: Array.from({ length: 4 }, (_, index) => {
        const starts = Date.parse(firstStart) + index * week;
        return { startsAt: new Date(starts).toISOString(), endsAt: new Date(starts + duration).toISOString() };
      }),
    };
  }
  assert.equal(state.project, project);
  if (firstStart) assert.equal(state.firstStart, new Date(firstStart).toISOString());
  if (format) assert.equal(state.format, format);
  const save = () => {
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
    renameSync(temporary, path);
  };
  const operation = key => {
    if (!state.operations[key]) { state.operations[key] = randomUUID(); save(); }
    return state.operations[key];
  };
  return { state, save, operation };
}

async function launch(stage, port, buildPath, options = {}) {
  const env = parse(readFileSync(options.envFile ?? new URL('.env', appRoot)));
  assert.equal(new URL(env.SUPABASE_URL).origin, `https://${project}.supabase.co`);
  assertStagingDsn(env.DATABASE_URL, 'tnm_backend');
  assert.notEqual(env.NODE_ENV, 'production');
  const read = name => import(new URL(`${buildPath}${name}.js`, appRoot));
  const { AppModule } = await read('app.module');
  if (options.loopbackHealth === true) {
    const { HealthController } = await read('health/health.controller');
    const { IS_PUBLIC_KEY } = await read('auth/public.decorator');
    // This launch helper only listens on loopback. Keep the protected DB health
    // endpoint and business guards intact even in this fixture process.
    Reflect.defineMetadata(IS_PUBLIC_KEY, true, HealthController.prototype.check);
  }
  const config = new ConfigService({
    ...env, PORT: String(port), ATTENDANCE_CLEANUP_ENABLED: 'false',
    PAYMENTS_SANDBOX_AUTOPROCESS: 'off', PAYMENTS_SANDBOX_CLASS_SETTLEMENT: 'off',
    HOMEWORK_STORAGE_SWEEP_ENABLED: 'false',
    TUTOR_REWARDS_SANDBOX_WORKER: 'off',
    ...options.config,
  });
  config.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConfigService).useValue(config).compile();
  const paused = [
    ['common/runtime-metrics.service', 'RuntimeMetricsService'],
    ['classes/restricted-class-cleanup.service', 'RestrictedClassCleanupService'],
    ['classes/renewal-reminders.service', 'RenewalRemindersService'],
    ['users/avatars.service', 'AvatarsService'], ['tutors/video-processing.service', 'VideoProcessingService'],
    ['tutors/tutor-videos.service', 'TutorVideosService'], ['tutors/tutor-documents.service', 'TutorDocumentsService'],
    ['auth/auth-flow.service', 'AuthFlowService'], ['lessons/completion.service', 'CompletionService'],
    ['lessons/attendance-capture.service', 'AttendanceCaptureService'], ['lessons/absence-notices.service', 'AbsenceNoticesService'],
    ['identity/ekyc-evidence.service', 'EkycEvidenceService'],
    ['payments/payments.service', 'PaymentsService'],
  ];
  if (stage !== 'open') paused.push(['classes/classes.service', 'ClassesService']);
  for (const [source, name] of paused) {
    const target = (await read(source))[name];
    assert.ok(target, `Missing lifecycle target ${name}`);
    module.get(target).onModuleInit = () => {};
  }
  const app = module.createNestApplication({ logger: options.logger ?? false, rawBody: true });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  try { await app.listen(port, '127.0.0.1'); } catch (error) { await app.close(); throw error; }
  return { app, payments: module.get((await read('payments/payments.service')).PaymentsService) };
}

function transport(port) {
  const origin = `http://127.0.0.1:${port}/api`;
  return async (method, path, session, input, ...allowed) => {
    assert.ok(path.startsWith('/') && !path.startsWith('//'));
    const multipart = input instanceof FormData || input?.form instanceof FormData;
    const form = input instanceof FormData ? input : input?.form;
    const encoded = multipart ? new Response(form) : null;
    const payload = encoded ? Buffer.from(await encoded.arrayBuffer()) :
      input === undefined ? undefined : Buffer.from(JSON.stringify(input));
    const response = await new Promise((resolve, reject) => {
      const req = request(origin + path, {
        method, timeout: 35_000,
        headers: {
          'X-TNM-Client': 'native',
          ...(session ? { Authorization: `Bearer ${session.tokens.accessToken}`,
            'X-Account-Id': session.context.accountId, 'X-Account-Context': session.context.context } : {}),
          ...(payload ? { 'Content-Type': encoded?.headers.get('content-type') ?? 'application/json', 'Content-Length': payload.length } : {}),
          ...(input?.captureNonce && multipart ? { 'X-Capture-Nonce': input.captureNonce } : {}),
        },
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const bytes = Buffer.concat(chunks);
          let data = bytes.length ? bytes : null;
          if (res.headers['content-type']?.includes('application/json')) {
            try { data = JSON.parse(bytes.toString('utf8')); } catch { data = null; }
          }
          resolve({ status: res.statusCode, data });
        });
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('Local API request timed out')));
      req.end(payload);
    });
    const { data } = response;
    const code = typeof data?.code === 'string' && /^[A-Z_0-9]{1,60}$/u.test(data.code) ? data.code : null;
    if (!(allowed.length ? allowed : [200]).includes(response.status)) {
      throw new Error(`${method} ${path} → ${response.status}${code ? ' ' + code : ''}`);
    }
    return data;
  };
}

async function openClassPost(ctx) {
  const { call, learner, tutor, admin, state, save, operation, available } = ctx;
  const amount = 40_000n * 4n;
  if (!state.applicationId) assert.ok(await available(learner) >= amount, 'Fixture sandbox wallet cannot cover tuition');
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(state.firstStart));
  const part = type => local.find(p => p.type === type).value;
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(part('weekday')) + 1;
  assert.ok(weekday);
  if (!state.classId) {
    const post = await call('POST', '/classes', learner, {
      operationId: operation('class-post'), title: 'Staging QA · Lịch sử Việt Nam',
      learningGoal: 'Luyện phân tích nguồn tư liệu và lập mốc sự kiện Cách mạng tháng Tám qua bốn buổi.',
      disciplineId: '16d4e146-4ef2-4a4b-b213-01e1ce4e5386',
      addressId: '257df0e7-bb7e-4879-b980-c559ebc930ad',
      educationLevelIds: ['123674cf-57d2-4ecc-b4f0-fbee148722fb'], format: 'in_person', sessionMinutes: 15,
      feePerSessionMinor: '40000', schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday, startsAt: `${part('hour')}:${part('minute')}` }] },
    }, 201);
    assert.ok(['approved', 'pending'].includes(post.moderation_status));
    state.classId = post.id;
    save();
  }
  const review = `/admin/classes/${state.classId}/moderation`;
  if (!state.moderated) {
    const current = await call('GET', review, admin, undefined, 200);
    if (current.moderation_status !== 'approved') {
      state.moderationRevision ??= current.revision;
      save();
      const result = await call('POST', review, admin, { operationId: operation('moderate'), action: 'approve',
        expectedRevision: state.moderationRevision, reason: 'Xác minh bài kiểm thử Staging và nội dung môn Lịch sử.' }, 200);
      assert.equal(result.moderation_status, 'approved');
    }
    state.moderated = true;
    save();
  }
  const applications = `/classes/${state.classId}/applications`;
  if (!state.applicationId) {
    const result = await call('POST', applications, tutor, {
      operationId: operation('apply'), offeringId: 'b44ca678-b36a-4d6d-8d03-cd19c4631193',
      coverNote: 'Ứng tuyển đúng hồ sơ lớp kiểm thử Lịch sử và lịch đã công bố.',
    }, 201);
    assert.equal(result.status, 'submitted');
    assert.equal(result.feePerSessionMinor, '40000');
    state.applicationId = result.id;
    save();
  }
  const choice = `${applications}/${state.applicationId}/accept`;
  const consent = { operationId: operation('fund'), paymentConsent: true };
  const funded = await call('POST', choice, learner, consent, 200);
  state.requestId = funded.requestId;
  state.batchId = funded.batchId;
  state.tuitionVnd = '40000';
  save();
  const replay = await call('POST', choice, learner, consent, 200);
  assert.equal(replay.requestId, funded.requestId);
  assert.equal(replay.batchId, funded.batchId);
}

async function login(call, fixture) {
  const session = await call('POST', '/auth/login', null,
    { email: fixture.email, password: fixture.password, role: fixture.role }, 200);
  assert.equal(session.state, 'authenticated');
  assert.equal(session.user.role, fixture.role);
  assert.equal(session.context.accountId, fixture.userId);
  assert.ok(session.tokens.accessToken && session.context.context);
  return session;
}

async function readStaging(query, ...values) {
  const config = parse(readFileSync(new URL('.env.staging.runtime.local', appRoot)));
  const dsn = config.TNM_STAGING_MIGRATION_DATABASE_URL;
  assertStagingDsn(dsn, 'postgres');
  const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 12_000, statement_timeout: 15_000 });
  try {
    await db.connect();
    await db.query('BEGIN READ ONLY');
    return (await db.query(query, values)).rows[0];
  } catch (error) {
    throw new Error(`Scoped Staging read failed (${error.code ?? error.name})`);
  } finally {
    await db.query('ROLLBACK').catch(() => {});
    await db.end().catch(() => {});
  }
}

function readMoney(requestId) {
  return readStaging(`
    SELECT clock_timestamp() AS observed_at, r.id AS request_id, r.source_type,
      f.status AS reservation_status, f.amount_minor::text AS reserved_vnd,
      tnm_private.canonical_bound_funding_valid(r.id) AS valid_hold,
      (SELECT count(*)::int FROM public.ledger_transactions WHERE id=f.initial_transaction_id
        AND status='posted' AND transaction_type='escrow_hold') AS posted_holds,
      (SELECT count(*)::int FROM public.lessons WHERE request_id=r.id) AS lesson_count,
      (SELECT count(*)::int FROM public.confirmed_schedule_slots WHERE request_id=r.id) AS slot_count,
      (SELECT count(*)::int FROM tnm_private.request_tuition_allocations WHERE request_id=r.id) AS allocation_count,
      (SELECT platform_fee_bps FROM tnm_private.class_fee_snapshots WHERE request_id=r.id) AS fee_bps,
      c.closed_at, c.closed_at+interval '24 hours' AS appeal_deadline, s.ledger_transaction_id,
      s.gross_hundredths::text, s.platform_fee_hundredths::text,
      s.tutor_income_hundredths::text, s.learner_refund_hundredths::text,
      (SELECT status FROM public.ledger_transactions WHERE id=s.ledger_transaction_id) AS ledger_status,
      (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id=r.id
        AND transaction_type='class_settlement') AS settlement_count,
      (SELECT count(*)::int FROM public.ledger_entries WHERE transaction_id=s.ledger_transaction_id) AS posted_entries,
      (SELECT coalesce(sum(amount_exact),0)::text FROM public.ledger_entries WHERE transaction_id=s.ledger_transaction_id) AS net,
      (SELECT count(*)::int FROM tnm_private.class_appeal_cases a WHERE a.request_id=r.id) AS cases,
      (SELECT jsonb_agg(o.status ORDER BY o.id) FROM tnm_private.request_tuition_allocations a
        JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id WHERE a.request_id=r.id) AS allocation_outcomes
    FROM public.tutoring_requests r
    LEFT JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id
    LEFT JOIN tnm_private.class_financial_closeouts c ON c.request_id=r.id
    LEFT JOIN tnm_private.class_financial_settlements s ON s.request_id=r.id
    WHERE r.id=$1`, requestId);
}

async function bind(ctx, requestId) {
  const { call, learner, tutor, state, save } = ctx;
  let status;
  for (let attempts = 0; attempts < 55; attempts++) {
    status = await call('GET', `/requests/${requestId}/scheduling`, learner);
    if (['completed', 'failed'].includes(status.status)) break;
    await wait(1000);
  }
  assert.ok(status?.status === 'completed' && status.winnerIds?.includes(requestId),
    `Scheduling has no successful result (${status?.status ?? 'unknown'})`);
  const lessons = [];
  for (const session of [learner, tutor]) {
    const result = await call('GET', `/lessons?requestId=${requestId}`, session);
    const rows = [...result.data].sort((a,b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    assert.deepEqual(rows.map(row => ({ startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString() })), state.sessions);
    assert.ok(rows.every(row => row.status === 'scheduled'));
    lessons.push(rows.map(row => row.id));
  }
  assert.deepEqual(lessons[0], lessons[1]);
  state.lessonIds = lessons[0];
  save();
  const money = await readMoney(requestId);
  assert.match(money.source_type, /^(class_application|direct)$/u);
  assert.equal(money.reservation_status, 'bound');
  assert.equal(money.posted_holds, 1);
  assert.equal(money.valid_hold, true);
  assert.deepEqual([money.lesson_count,money.slot_count,money.allocation_count], [4,4,4]);
  assert.equal(money.allocation_outcomes.filter(status => status === 'held').length, 4);
  state.tuitionVnd ??= (BigInt(money.reserved_vnd) / 4n).toString();
  assert.equal(BigInt(money.reserved_vnd), 4n * BigInt(state.tuitionVnd));
  state.bound = true;
  save();
  return state.lessonIds;
}

function fileForm(bytes, filename, mime = 'application/octet-stream', fields = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('file', new Blob([bytes], { type: mime }), filename);
  return form;
}

async function preparation(ctx) {
  const { call, learner, tutor, state, operation, save } = ctx;
  const path = `/lessons/${state.lessonIds[0]}/materials`;
  for (const [kind, originalName, content] of [
    ['lesson_material', 'class-qa-notes.md', '# Dữ liệu kiểm thử\nĐọc tư liệu và đối chiếu mốc sự kiện.'],
    ['homework', 'class-qa-homework.csv', 'item,exercise\n1,Đối chiếu hai nguồn dữ liệu\n'],
  ]) {
    if (!state.materials?.[kind]) {
      const fields = { kind, originalName, operationId: operation('material-' + kind) };
      if (kind === 'homework') {
        state.homeworkSubmissionDeadline ??= state.sessions[1].startsAt;
        save();
        fields.submissionDeadlineAt = state.homeworkSubmissionDeadline;
      }
      const item = await call('POST', path, tutor, fileForm(content, originalName, 'text/plain', fields), 201);
      assert.ok(item.id);
      (state.materials ??= {})[kind] = item.id;
      save();
    }
    const id = state.materials[kind];
    const bytes = await call('GET', `${path}/${id}/download`, learner);
    assert.deepEqual(bytes, Buffer.from(content));
    (state.materialDownloads ??= {})[kind] = bytes.length;
    save();
  }
}

async function recordAttendance(ctx, type, options) {
  const { call, tutor, state, save, operation } = ctx;
  if (state.attendance?.[type]) return;
  const { photoPath, fixture, stage } = options;
  const start = Date.parse(state.sessions[0].startsAt), end = Date.parse(state.sessions[0].endsAt);
  const recordedStart = Date.parse(state.attendance?.check_in?.recordedAt);
  const earliestCheckout = Math.max(end, recordedStart + end - start);
  assert.ok(type === 'check_in' ? Date.now() >= start && Date.now() < end : Date.now() >= earliestCheckout,
    `Current clock cannot record ${type}`);
  const root = `/lessons/${state.lessonIds[0]}`;
  let photo, name;
  if (fixture) {
    const sharp = (await import('sharp')).default;
    const stageColor = type === 'check_in' ? 'teal' : 'navy';
    const label = `STAGING ${state.lessonIds[0]} ${type}`;
    photo = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240">
      <rect width="420" height="240" fill="${stageColor}"/><text x="8" y="120" font-size="13" fill="white">${label}</text>
      </svg>`)).png().toBuffer();
    name = `staging-${stage}.png`;
  } else {
    assert.ok(photoPath, 'Provide an actual image path or explicitly request authorized fixture evidence');
    photo = readFileSync(photoPath);
    name = /\.jpe?g$/iu.test(photoPath) ? 'attendance.jpg' : 'attendance.png';
  }
  const gps = options.gps ?? (fixture && state.format === 'in_person' ? await readStaging(`
    SELECT l.latitude::float AS latitude,l.longitude::float AS longitude,5 AS "accuracyM"
    FROM public.lessons l WHERE l.id=$1 AND l.request_id=$2 AND l.learner_id=$3
      AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
  `, state.lessonIds[0], state.requestId, expectedAccount.learner) : null);
  assert.ok(state.format === 'online' || (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)
    && Number.isFinite(gps.accuracyM)), 'In-person attendance requires GPS evidence');
  const intent = await call('POST', `${root}/attendance/evidence/upload-intent`, tutor,
    { operationId: operation(type + '-intent'), eventType: type }, 201);
  const status = intent.result ? intent : await call('POST', `${root}/evidence/${intent.evidenceId}/content`, tutor,
    { form: fileForm(photo, name, name.endsWith('.jpg') ? 'image/jpeg' : 'image/png'), captureNonce: intent.captureNonce }, 201);
  if (state.format === 'in_person' && !status.result) {
    await call('POST', `${root}/attendance/gps-attempts`, tutor, {
      operationId: operation(type + '-gps'), captureId: intent.captureId, captureNonce: intent.captureNonce,
      outcome: 'measured', ...gps,
    }, 200);
  }
  const attendance = await call('POST', `${root}/attendance`, tutor, {
    operationId: operation(type + '-submit'), captureId: intent.captureId, captureNonce: intent.captureNonce,
  }, 200);
  assert.equal(attendance.verificationResult, 'verified');
  const stored = await readStaging(`
    SELECT e.status='ready' AND e.sha256 IS NOT NULL AND e.watermark_sha256 IS NOT NULL
      AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-evidence-private' AND o.name=e.object_path)
      AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-evidence-private' AND o.name=e.watermark_object_path)
      AS checked
    FROM tnm_private.lesson_evidence e WHERE e.id=$1 AND e.lesson_id=$2
  `, intent.evidenceId, state.lessonIds[0]);
  assert.equal(stored?.checked, true, 'Attendance original or watermark was not verified in Storage');
  (state.attendance ??= {})[type] = { id: attendance.attendanceId, evidenceId: intent.evidenceId,
    recordedAt: attendance.recordedAt, verification: attendance.verificationResult, storageVerified: true,
    provenance: fixture ? 'scripted-staging-fixture' : 'supplied-capture-file' };
  save();
}

async function completeFirst(ctx) {
  const { call, tutor, learner, state, save, operation } = ctx;
  assert.ok(state.attendance?.check_in && state.attendance?.check_out);
  const path = `/lessons/${state.lessonIds[0]}`;
  let summary = await call('GET', path + '/completion', learner);
  if (!state.reported && !summary.report && !summary.teachingOutcome?.outcome) {
    const intent = await call('POST', path + '/evidence/upload-intent', tutor,
      { operationId: operation('completion-evidence') }, 201);
    const sharp = (await import('sharp')).default;
    const evidence = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240">
      <rect width="420" height="240" fill="olive"/><text x="8" y="120" font-size="15" fill="white">STAGING WORK ${state.lessonIds[0]}</text>
    </svg>`)).png().toBuffer();
    if (!summary.evidence?.some(file => file.id === intent.evidenceId && file.status === 'ready')) {
      await call('POST', `${path}/evidence/${intent.evidenceId}/content`, tutor, fileForm(evidence, 'fixture-lesson-work.png', 'image/png'), 201);
    }
    await call('POST', path + '/completion-submit', tutor, {
      operationId: operation('tutor-report'), evidenceIds: [intent.evidenceId],
      report: 'Kịch bản Staging xác nhận báo cáo sau giờ học và tài liệu thực hành của buổi đầu.',
    }, 200);
    state.reported = true;
    save();
    summary = await call('GET', path + '/completion', learner);
  }
  if (summary.teachingOutcome?.outcome !== 'completed') {
    assert.ok(summary.completionWindow?.revision && Date.now() >= Date.parse(state.sessions[0].endsAt));
    const review = { operationId: operation('learner-confirm'), decision: 'approve',
      assessment: 'Learner kiểm thử xác nhận buổi hoàn thành sau giờ kết thúc.',
      expectedRevision: state.completionRevision ?? summary.completionWindow.revision };
    state.completionRevision ??= review.expectedRevision;
    save();
    const confirmed = await call('POST', path + '/completion-review', learner, review, 200);
    assert.equal(confirmed.status, 'completed');
  }
  for (const actor of [learner, tutor]) {
    const result = await call('GET', path + '/completion', actor);
    assert.equal(result.teachingOutcome?.outcome, 'completed');
    assert.equal(result.teachingOutcome?.attendanceQuestionsRequired, false);
    assert.equal(result.escrow?.status, 'held');
  }
  const money = await readMoney(state.requestId);
  assert.equal(money.ledger_transaction_id, null);
  assert.equal(money.allocation_outcomes.filter(status => status === 'held').length, 4);
  state.completed = true;
  save();
}

async function terminateRemainder(ctx) {
  const { call, tutor, learner, state, operation, save } = ctx;
  assert.equal(state.completed, true);
  const path = `/requests/${state.requestId}/termination`;
  let current = (await call('GET', path, tutor)).termination;
  if (!current?.id) current = (await call('POST', path, learner, {
    operationId: operation('termination'), reason: 'Hai bên chỉ kết thúc ba buổi tương lai của ca kiểm thử kết hợp.',
  }, 201)).termination;
  if (current.status !== 'effective') {
    assert.equal(current.status, 'awaiting_response');
    const consent = { operationId: operation('termination-consent'), expectedRevision: current.revision, agreed: true };
    current = (await call('POST', path + '/respond', tutor, consent, 200)).termination;
    const replay = await call('POST', path + '/respond', tutor, consent, 200);
    assert.equal(replay.termination.terminationEffectiveAt, current.terminationEffectiveAt);
  }
  assert.equal(current.status, 'effective');
  assert.ok(current.terminationEffectiveAt);
  for (const role of [learner, tutor]) {
    const lessons = (await call('GET', `/lessons?requestId=${state.requestId}`, role)).data;
    assert.equal(lessons.length, 4);
    assert.notEqual(lessons.find(lesson => lesson.id === state.lessonIds[0])?.status, 'cancelled');
    assert.deepEqual(state.lessonIds.slice(1).map(id => lessons.find(lesson => lesson.id === id)?.status),
      ['cancelled', 'cancelled', 'cancelled']);
    const preserved = await call('GET', `/lessons/${state.lessonIds[0]}/completion`, role);
    assert.equal(preserved.teachingOutcome?.outcome, 'completed');
  }
  state.terminatedAt = current.terminationEffectiveAt;
  save();
}

async function requestCloseout(ctx) {
  const { state, payments, financialRequests } = ctx;
  assert.equal(payments.enabled, true);
  const scope = await readStaging(`
    SELECT count(*)::int AS unexpected
    FROM public.tutoring_requests r JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id
    WHERE r.status='accepted' AND f.status='bound' AND r.id<>ALL($1::uuid[])
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c WHERE c.request_id=r.id)
      AND tnm_private.canonical_bound_funding_valid(r.id)
      AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=r.id
        AND coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id),'') NOT IN ('completed','not_completed')
        AND NOT tnm_private.class_absence_cancelled_lesson(l.id)
        AND NOT tnm_private.class_agreed_termination_cancelled_lesson(r.id,l.id))
    `, [state.requestId, ...financialRequests]);
  assert.equal(scope.unexpected, 0, 'Closeout worker has an unrelated eligible Staging request');
  await payments.markDueClassCloseout();
}

async function runSettlementWorker(ctx) {
  const { state, payments, financialRequests } = ctx;
  assert.equal(payments.enabled, true);
  const scope = await readStaging(`
    SELECT count(*)::int AS unexpected FROM tnm_private.class_financial_closeouts c
    LEFT JOIN tnm_private.class_settlement_worker_retries rr ON rr.request_id=c.request_id
    WHERE c.request_id<>ALL($1::uuid[])
      AND tnm_private.class_settlement_appeal_gate(c.request_id,c.closed_at,clock_timestamp())
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.request_id=c.request_id)
      AND (rr.request_id IS NULL OR (NOT rr.reconciliation_required AND rr.retry_at<=clock_timestamp()))
    `, [state.requestId, ...financialRequests]);
  assert.equal(scope.unexpected, 0, 'Settlement worker has an unrelated eligible Staging request');
  await payments.settleDueClasses();
}

async function finalize(ctx) {
  const { state, save, call, tutor, learner, admin, runFinancialWorkers } = ctx;
  assert.ok(state.terminatedAt);
  let money = await readMoney(state.requestId);
  if (!money.closed_at && runFinancialWorkers) {
    await requestCloseout(ctx);
    money = await readMoney(state.requestId);
  }
  if (!money.closed_at || +money.observed_at <= +money.appeal_deadline || (!runFinancialWorkers && !money.ledger_transaction_id)) {
    return { status: 'waiting', closedAt: money.closed_at, appealDeadline: money.appeal_deadline,
      reason: money.closed_at ? 'class appeal deadline or settlement worker still pending' : 'class closeout marker pending' };
  }
  assert.equal(money.cases, 0, 'This scenario requires the natural appeal window without a submitted case');
  if (runFinancialWorkers) {
    await runSettlementWorker(ctx);
    money = await readMoney(state.requestId);
  }
  assert.equal(money.ledger_status, 'posted');
  assert.equal(money.settlement_count, 1);
  assert.equal(Number(money.net), 0);
  assert.deepEqual([...money.allocation_outcomes].sort(), ['refunded', 'refunded', 'refunded', 'settled']);
  const fee = BigInt(state.tuitionVnd) * 100n;
  const platform = (fee * BigInt(money.fee_bps) + 5000n) / 10_000n;
  assert.deepEqual([money.gross_hundredths, money.platform_fee_hundredths, money.tutor_income_hundredths, money.learner_refund_hundredths],
    [fee, platform, fee - platform, fee * 3n].map(String));
  const path = `/admin/finance/transactions/${money.ledger_transaction_id}`;
  const tx = await call('GET', path, admin);
  assert.equal(tx.id, money.ledger_transaction_id);
  assert.equal(tx.status, 'posted');
  assert.ok(Date.parse(tx.posted_at) > +money.appeal_deadline);
  const entries = await call('GET', path + '/entries', admin);
  assert.equal(entries.data.length, money.posted_entries);
  const expectedEntries = [
    ['escrow_liability', null, -4n * fee],
    ['user_available', expectedAccount.learner, 3n * fee],
    ['user_available', expectedAccount.tutor, fee - platform],
    ['platform_revenue', null, platform],
  ].filter(([, , amount]) => amount !== 0n);
  const minor = value => {
    assert.match(value, /^-?\d+\.\d\d$/u);
    return BigInt(value.replace('.', ''));
  };
  for (const [type, owner, amount] of expectedEntries) {
    assert.ok(entries.data.some(entry => entry.financial_accounts.account_type === type &&
      entry.financial_accounts.owner_user_id === owner && minor(entry.amount_exact) === amount));
  }
  const lesson = `/lessons/${state.lessonIds[0]}/completion`;
  assert.equal((await call('GET', lesson, learner)).escrow.status, 'settled');
  assert.equal((await call('GET', lesson, tutor)).escrow.status, 'settled');
  state.settlement = { ledgerTransactionId: money.ledger_transaction_id, closedAt: money.closed_at,
    appealDeadline: money.appeal_deadline, netVnd: money.net, tutorIncomeHundredths: money.tutor_income_hundredths,
    refundHundredths: money.learner_refund_hundredths, platformFeeHundredths: money.platform_fee_hundredths };
  save();
  return { status: 'passed', ...state.settlement };
}

export async function runStagingJourney(options) {
  const { stage, statePath, port = 44582, firstStart, format, open = openClassPost,
    buildPath = 'node_modules/.cache/tnm-class-lifecycle-journey/', runFinancialWorkers = false, financialRequests = [] } = options;
  assert.ok(stages.includes(stage));
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
  assert.ok(!runFinancialWorkers || ['terminate','settle'].includes(stage));
  const storage = stateFor(statePath, firstStart, format, stage);
  const { state, save } = storage;
  if (stage !== 'open') assert.ok(state.bound && state.requestId);
  const fixtures = loadFixtures();
  const { app, payments } = await launch(stage, port, buildPath);
  const call = transport(port), sessions = [];
  const withFixture = async fixture => {
    const session = await login(call, fixture);
    sessions.push(session);
    return session;
  };
  try {
    const learner = await withFixture(fixtures.learner);
    const tutor = await withFixture(fixtures.tutor);
    const admin = ['open','settle'].includes(stage) ? await withFixture(readAdminFixture()) : null;
    const ctx = { ...storage, call, learner, tutor, admin, runFinancialWorkers, payments, financialRequests,
      available: async session => {
        const wallet = await call('GET', '/wallet/me', session);
        const available = wallet.data.find(a => a.currency === 'VND' && a.account_type === 'user_available');
        return BigInt(available.balance_minor);
      },
    };
    ctx.waitForBinding = requestId => bind(ctx, requestId);
    let outcome;
    if (stage === 'open') {
      if (!state.bound) await open(ctx);
      if (!state.bound) await ctx.waitForBinding(state.requestId);
      if (Date.now() < Date.parse(state.firstStart)) await preparation(ctx);
    } else if (stage === 'check-in' || stage === 'check-out') {
      if (stage === 'check-out') assert.ok(state.attendance?.check_in);
      await recordAttendance(ctx, stage === 'check-in' ? 'check_in' : 'check_out', options);
    } else if (stage === 'complete') await completeFirst(ctx);
    else if (stage === 'terminate') {
      await terminateRemainder(ctx);
      if (runFinancialWorkers) await requestCloseout(ctx);
    }
    else if (stage === 'settle') outcome = await finalize(ctx);
    const money = await readMoney(state.requestId);
    if (money.closed_at) {
      state.closedAt = money.closed_at;
      state.appealDeadline = money.appeal_deadline;
      save();
    }
    return {
      stage, status: 'passed', requestId: state.requestId, classId: state.classId, applicationId: state.applicationId,
      batchId: state.batchId, lessonIds: state.lessonIds, sessions: state.sessions, materials: state.materials,
      materialDownloads: state.materialDownloads,
      attendance: state.attendance, completed: state.completed, terminatedAt: state.terminatedAt,
      closedAt: money.closed_at, appealDeadline: money.appeal_deadline,
      postedHoldVnd: money.reserved_vnd, allocationOutcomes: money.allocation_outcomes, ...outcome,
    };
  } finally {
    for (const session of sessions.reverse()) await call('POST', '/auth/logout', session, undefined, 204).catch(() => {
      console.error('Staging fixture session logout failed');
    });
    await app.close();
  }
}

export async function advanceStagingJourney(options, onMilestone = () => {}) {
  assert.equal(options.fixture, true, 'The unattended advance command requires authorized Staging fixture evidence');
  assert.ok(!options.settleWhenDue || options.runFinancialWorkers);
  const read = () => stateFor(options.statePath, options.firstStart, options.format, 'status').state;
  const state = read();
  assert.ok(state.bound);
  const run = async (stage, runFinancialWorkers) => {
    const result = await runStagingJourney({ ...options, stage, runFinancialWorkers });
    onMilestone(result);
    return result;
  };
  const waitFor = async instant => {
    const target = Date.parse(instant);
    assert.ok(Number.isFinite(target));
    while (Date.now() < target) await wait(Math.min(60_000, target - Date.now()));
  };
  if (!state.attendance?.check_in) {
    await waitFor(state.sessions[0].startsAt);
    await run('check-in', false);
  }
  if (!read().attendance?.check_out) {
    const start = Date.parse(state.sessions[0].startsAt);
    const end = Date.parse(state.sessions[0].endsAt);
    const recordedStart = Date.parse(read().attendance?.check_in?.recordedAt);
    await waitFor(new Date(Math.max(end, recordedStart + end - start) + 1000).toISOString());
    await run('check-out', false);
  }
  if (!read().completed) await run('complete', false);
  if (!read().terminatedAt || (options.runFinancialWorkers && !read().closedAt)) {
    await run('terminate', options.runFinancialWorkers);
  }
  if (options.settleWhenDue && !read().settlement) {
    const deadline = read().appealDeadline;
    assert.ok(deadline, 'Class closeout marker unavailable; resume settle after the worker records it');
    await waitFor(new Date(Date.parse(deadline) + 1000).toISOString());
    let settlement = await run('settle', true);
    for (let pending = 0; settlement.status === 'waiting' && pending < 3; pending += 1) {
      await wait(10_000);
      settlement = await run('settle', true);
    }
    assert.equal(settlement.status, 'passed', 'Supabase has not reached the appeal deadline; resume settlement from the saved state');
    const replay = await run('settle', true);
    assert.equal(replay.status, 'passed');
    assert.equal(replay.ledgerTransactionId, settlement.ledgerTransactionId, 'Replayed settlement changed the posted transaction');
  }
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    state: { type: 'string' }, 'first-start': { type: 'string' }, port: { type: 'string', default: '44582' },
    photo: { type: 'string' }, latitude: { type: 'string' }, longitude: { type: 'string' },
    'accuracy-m': { type: 'string' }, fixture: { type: 'boolean' }, 'run-financial-workers': { type: 'boolean' },
    'settle-when-due': { type: 'boolean' }, 'financial-request': { type: 'string', multiple: true },
  } });
  assert.equal(positionals.length, 1, 'Provide one journey stage');
  const stage = positionals[0];
  const options = {
    stage, firstStart: values['first-start'] ?? (stage === 'open' ? '2026-11-28T14:30:00.000Z' : undefined),
    statePath: values.state ?? new URL('class-post-journey.local.json', fixtureRoot), format: 'in_person',
    port: Number(values.port), photoPath: values.photo, fixture: values.fixture, financialRequests: values['financial-request'] ?? [],
    runFinancialWorkers: values['run-financial-workers'], settleWhenDue: values['settle-when-due'],
    gps: values.latitude === undefined ? undefined : { latitude: Number(values.latitude), longitude: Number(values.longitude),
      accuracyM: Number(values['accuracy-m']) },
  };
  const record = outcome => console.log(JSON.stringify(outcome, null, 2));
  if (stage === 'advance') await advanceStagingJourney(options, record);
  else record(await runStagingJourney(options));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main().catch(error => {
    console.error(error?.message?.replace(/(?:postgres(?:ql)?|https?):\/\/\S+/gu, '[redacted URL]') ?? 'Journey failed');
    process.exitCode = 1;
  });
}
