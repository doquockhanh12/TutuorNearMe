// Opt-in real Auth/cookies/CSRF + NestJS + tnm_backend + private Storage.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import dotenv from 'dotenv';
import sharp from 'sharp';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
if (process.env.TNM_ATTENDANCE_STAGING_GO !== 'yes')
  throw Error('Explicit Staging approval required');
const project = 'gxplhjprdiomwdrmjwge';
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).hostname, `${project}.supabase.co`);
assert.equal(
  decodeURIComponent(new URL(env.DATABASE_URL).username),
  `tnm_backend.${project}`,
);
const dir = new URL(
  '../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/',
  import.meta.url,
);
const manifest = JSON.parse(
  fs.readFileSync(new URL('manifest.local.json', dir)),
);
assert.equal(manifest.project, project);
const stateFile = new URL('http-state.local.json', dir);
const state = fs.existsSync(stateFile)
  ? JSON.parse(fs.readFileSync(stateFile))
  : {};
const save = () =>
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });
const checks = [];
let app;
let stage = 'startup';
const check = (name, actual, expected) => {
  assert.deepEqual(actual, expected, name);
  checks.push({ name, result: 'PASS' });
  console.log(`PASS ${name}`);
};
try {
  const { AppModule } = await import('../dist/app.module.js');
  const cfg = new ConfigService({
    ...env,
    ATTENDANCE_CLEANUP_ENABLED: 'false',
    SCHEDULING_WORKER_ENABLED: 'false',
  });
  cfg.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(cfg)
    .compile();
  // Pause unrelated background mutations; guards, sessions, financial functions and Storage remain real.
  for (const [path, name] of [
    ['users/avatars.service', 'AvatarsService'],
    ['tutors/tutor-documents.service', 'TutorDocumentsService'],
    ['tutors/tutor-videos.service', 'TutorVideosService'],
    ['payments/payments.service', 'PaymentsService'],
    ['classes/classes.service', 'ClassesService'],
    ['identity/ekyc-evidence.service', 'EkycEvidenceService'],
    ['scheduling/scheduling.service', 'SchedulingService'],
    ['tutors/video-processing.service', 'VideoProcessingService'],
  ]) {
    const service = module.get((await import(`../dist/${path}.js`))[name]);
    service.onModuleInit = () => {};
  }
  app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const { PrismaService } = await import('../dist/prisma/prisma.service.js');
  const prisma = app.get(PrismaService);
  check(
    'runtime role',
    (await prisma.$queryRaw`SELECT current_user role`)[0].role,
    'tnm_backend',
  );
  const clients = Object.fromEntries(
    manifest.fixtures.map((f) => [
      f.role,
      { ...f, jar: new Map(), csrf: null },
    ]),
  );
  async function call(c, path, expected, body, extra = {}) {
    const form = body instanceof FormData;
    const r = await fetch(`${base}/${path}`, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
      headers: {
        Origin: 'http://127.0.0.1:5173',
        ...(c
          ? { Cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') }
          : {}),
        ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
        ...(c?.csrf && extra.csrf !== false ? { 'X-CSRF-Token': c.csrf } : {}),
        ...extra.headers,
      },
      ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
    });
    if (c)
      for (const cookie of r.headers.getSetCookie()) {
        const p = cookie.split(';')[0],
          i = p.indexOf('=');
        if (p.slice(i + 1)) c.jar.set(p.slice(0, i), p.slice(i + 1));
        else c.jar.delete(p.slice(0, i));
      }
    const data = await r.json().catch(() => null);
    const statuses = Array.isArray(expected) ? expected : [expected];
    checks.push({
      name: stage,
      method: body ? 'POST' : 'GET',
      route: path.replace(/[a-f0-9-]{36}/g, ':id'),
      expectedStatus: expected,
      actualStatus: r.status,
      code: data?.code,
      requestId: data?.requestId,
      result: statuses.includes(r.status) ? 'PASS' : 'FAIL',
    });
    assert.ok(
      statuses.includes(r.status),
      `${stage}: HTTP ${r.status} ${data?.code ?? ''}`,
    );
    return data;
  }
  for (const c of Object.values(clients)) {
    stage = `login ${c.role}`;
    c.csrf = (await call(c, 'auth/csrf', 200)).csrfToken;
    const login = await call(c, 'auth/login', 200, {
      email: c.email,
      password: c.password,
    });
    c.csrf = login.csrfToken;
    check(
      stage + ' role',
      login.user.role,
      c.role === 'outsider' ? 'tutor' : c.role,
    );
  }
  const { tutor, learner, admin, outsider } = clients;
  const lessons = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${tutor.userId},true)`;
    return tx.$queryRaw`SELECT l.id,l.starts_at,l.ends_at FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.goal=${manifest.run} ORDER BY l.starts_at,l.id`;
  });
  check('twelve funded synthetic lessons', lessons.length, 12);
  const root = (i) => `lessons/${lessons[i].id}`;
  const op = () => ({ operationId: randomUUID() });
  const photo = async (seed) =>
    sharp({
      create: {
        width: 320,
        height: 200,
        channels: 3,
        background: { r: seed, g: 90, b: 120 },
      },
    })
      .png()
      .toBuffer();
  const intent = async (i, eventType = 'check_in') =>
    call(tutor, `${root(i)}/attendance/evidence/upload-intent`, 201, {
      ...op(),
      eventType,
    });
  const upload = async (i, c, seed) => {
    const form = new FormData();
    form.append(
      'file',
      new Blob([await photo(seed)], { type: 'image/png' }),
      'synthetic-camera.png',
    );
    return call(
      tutor,
      `${root(i)}/evidence/${c.evidenceId}/content`,
      201,
      form,
      { headers: { 'X-Capture-Nonce': c.captureNonce } },
    );
  };
  const gps = async (
    i,
    c,
    body = {
      outcome: 'measured',
      latitude: 10.8,
      longitude: 106.7,
      accuracyM: 5,
    },
  ) =>
    call(tutor, `${root(i)}/attendance/gps-attempts`, 200, {
      ...op(),
      captureId: c.captureId,
      captureNonce: c.captureNonce,
      ...body,
    });
  const submit = async (i, c, operationId = randomUUID(), expected = 200) =>
    call(tutor, `${root(i)}/attendance`, expected, {
      operationId,
      captureId: c.captureId,
      captureNonce: c.captureNonce,
    });
  const access = async (c, i, evidence, variant = 'watermark') =>
    call(c, `${root(i)}/evidence/${evidence}?variant=${variant}`, 200);
  const bytes = async (url) => {
    const r = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(r.status, 200);
    return Buffer.from(await r.arrayBuffer());
  };
  if (!state.first) {
    stage = 'first check-in before lesson end';
    const c = await intent(0);
    await upload(0, c, 1);
    await gps(0, c);
    const operationId = randomUUID();
    const result = await submit(0, c, operationId);
    check('GPS attempt1 verified', result.verificationResult, 'verified');
    state.first = { capture: c, result, operationId };
    save();
  }
  if (process.argv.includes('--start-only')) {
    console.log('First real check-in committed. Other cases run separately.');
  } else if (process.argv.includes('--checkout')) {
    stage = 'checkout scheduled-end rule';
    if (Date.now() < new Date(lessons[0].ends_at).getTime()) {
      await call(tutor, `${root(0)}/attendance/evidence/upload-intent`, 409, {
        ...op(),
        eventType: 'check_out',
      });
      console.log('Check-out correctly blocked before ends_at.');
    } else if (!state.checkout) {
      const c = state.checkoutPending ?? (await intent(0, 'check_out'));
      state.checkoutPending = c;
      save();
      stage = 'check-out cannot reuse check-in pixels';
      const reused = new FormData();
      reused.append(
        'file',
        new Blob([await photo(1)], { type: 'image/png' }),
        'reused-check-in.png',
      );
      const rejected = await call(
        tutor,
        `${root(0)}/evidence/${c.evidenceId}/content`,
        409,
        reused,
        { headers: { 'X-Capture-Nonce': c.captureNonce } },
      );
      check(
        'duplicate original rejected',
        rejected.code,
        'ATTENDANCE_NEW_PHOTO_REQUIRED',
      );
      stage = 'full-duration check-out with a new photo';
      await upload(0, c, 240);
      await gps(0, c);
      const result = await submit(0, c);
      check(
        'checkout full duration verified',
        result.verificationResult,
        'verified',
      );
      state.checkout = { capture: c, result };
      save();
    }
  } else if (process.argv.includes('--completion')) {
    assert.ok(state.checkout);
    stage =
      'completion remains a separate Tutor report and Learner confirmation';
    let summary = await call(tutor, `${root(0)}/completion`, 200);
    if (summary.status === 'scheduled') {
      if (!state.completionEvidence) {
        state.completionEvidence = await call(
          tutor,
          `${root(0)}/evidence/upload-intent`,
          201,
          op(),
        );
        save();
      }
      const form = new FormData();
      form.append(
        'file',
        new Blob([await photo(250)], { type: 'image/png' }),
        'synthetic-final-work.png',
      );
      await call(
        tutor,
        `${root(0)}/evidence/${state.completionEvidence.evidenceId}/content`,
        201,
        form,
      );
      await call(tutor, `${root(0)}/completion-submit`, 200, {
        ...op(),
        report:
          'Synthetic Staging completion report, with distinct final learning evidence and verified attendance.',
        evidenceIds: [state.completionEvidence.evidenceId],
      });
      summary = await call(learner, `${root(0)}/completion`, 200);
    }
    if (summary.status === 'awaiting_learner_confirmation') {
      stage = 'Tutor cannot self-confirm completion';
      await call(tutor, `${root(0)}/completion-review`, 403, {
        ...op(),
        decision: 'approve',
        assessment: 'Synthetic end-of-lesson assessment.',
      });
      stage = 'Learner separately confirms completion';
      await call(learner, `${root(0)}/completion-review`, 200, {
        ...op(),
        decision: 'approve',
        assessment:
          'Synthetic assessment: final work and attendance evidence are consistent.',
        rating: 9,
      });
    }
    summary = await call(learner, `${root(0)}/completion`, 200);
    check(
      'completion confirmed by Learner',
      summary.status,
      'completion_confirmed',
    );
    check(
      'attendance does not bypass class financial window',
      summary.escrow.status,
      'held',
    );
  } else if (process.argv.includes('--expiry')) {
    assert.ok(state.extra);
    stage = 'natural five-minute capture expiry';
    assert.ok(
      Date.now() > Date.parse(state.extra.expiresAt),
      'Wait until the real capture expires',
    );
    const expired = await call(
      tutor,
      `${root(5)}/attendance/gps-attempts`,
      409,
      {
        ...op(),
        captureId: state.extra.captureId,
        captureNonce: state.extra.captureNonce,
        outcome: 'unavailable',
      },
    );
    check('expired capture error', expired.code, 'ATTENDANCE_CAPTURE_EXPIRED');
    const info = await call(
      tutor,
      `${root(5)}/attendance/captures/${state.extra.captureId}`,
      200,
      undefined,
      { headers: { 'X-Capture-Nonce': state.extra.captureNonce } },
    );
    check('expired capture has no attendance event', info.state, 'expired');
  } else if (process.argv.includes('--cleanup')) {
    stage = 'expired fixture cleanup via backend worker';
    const { AttendanceCaptureService } =
      await import('../dist/lessons/attendance-capture.service.js');
    const cleanup = await app.get(AttendanceCaptureService).cleanup();
    check('cleanup has no unconfirmed jobs', cleanup.retryRequired, 0);
    checks.push({ name: stage, result: 'PASS', ...cleanup });
  } else {
    stage = 'anonymous denied';
    await call(null, `${root(0)}/attendance/evidence/upload-intent`, 401, {
      ...op(),
      eventType: 'check_in',
    });
    stage = 'wrong role denied';
    await call(learner, `${root(1)}/attendance/evidence/upload-intent`, 403, {
      ...op(),
      eventType: 'check_in',
    });
    stage = 'missing CSRF denied';
    await call(
      tutor,
      `${root(1)}/attendance/evidence/upload-intent`,
      403,
      { ...op(), eventType: 'check_in' },
      { csrf: false },
    );
    stage = 'forged body denied';
    await call(tutor, `${root(1)}/attendance/evidence/upload-intent`, 400, {
      ...op(),
      eventType: 'check_in',
      verified: true,
      ownerId: tutor.userId,
    });
    stage = 'outsider lesson denied';
    await call(
      outsider,
      `${root(1)}/attendance/evidence/upload-intent`,
      [404, 409],
      { ...op(), eventType: 'check_in' },
    );
    for (const [index, passing] of [
      [1, 2],
      [2, 3],
      [3, 0],
      [4, -1],
    ]) {
      if (state[`case${index}`]) continue;
      stage = `GPS case ${index}`;
      const c = await intent(index);
      await upload(index, c, 20 + index);
      for (let n = 1; n <= 3; n++) {
        const good = n === passing;
        await gps(
          index,
          c,
          passing === -1
            ? { outcome: n === 1 ? 'timeout' : 'unavailable' }
            : {
                outcome: 'measured',
                latitude: good ? 10.8 : 10.81,
                longitude: 106.7,
                accuracyM: 5,
              },
        );
        if (good) break;
      }
      const operationId = randomUUID();
      const result = await submit(index, c, operationId);
      check(
        stage,
        result.verificationResult,
        passing > 0 ? 'verified' : 'review_required',
      );
      state[`case${index}`] = { capture: c, result, operationId };
      save();
    }
    stage = 'lost-response idempotent replay';
    check(
      stage,
      (await submit(0, state.first.capture, state.first.operationId))
        .attendanceId,
      state.first.result.attendanceId,
    );
    stage = 'early check-out denied despite early check-in';
    if (Date.now() < new Date(lessons[1].ends_at).getTime())
      await call(tutor, `${root(1)}/attendance/evidence/upload-intent`, 409, {
        ...op(),
        eventType: 'check_out',
      });
    else
      checks.push({
        name: stage,
        result: 'NOT RUN',
        reason:
          'The fixed lesson end has elapsed; earlier run records the live denial.',
      });
    stage = 'different operation after commit rejected';
    await submit(0, state.first.capture, randomUUID(), 409);
    stage = 'private original and watermark';
    const original = await bytes(
      (await access(learner, 0, state.first.capture.evidenceId, 'original'))
        .url,
    );
    const marked = await bytes(
      (await access(learner, 0, state.first.capture.evidenceId)).url,
    );
    check(
      'original bytes unchanged',
      createHash('sha256').update(original).digest('hex'),
      createHash('sha256')
        .update(await photo(1))
        .digest('hex'),
    );
    assert.notDeepEqual(original, marked);
    check(
      'watermark footer exists',
      (await sharp(marked).metadata()).height > 200,
      true,
    );
    stage = 'cross-account evidence denied';
    await call(
      outsider,
      `${root(0)}/evidence/${state.first.capture.evidenceId}`,
      404,
    );
    stage = 'Admin reads GPS history';
    const record = await call(
      admin,
      `admin/lessons/${lessons[3].id}/attendance`,
      200,
    );
    check(
      'three GPS attempts in Admin case',
      record.events[0].capture.gpsAttempts.length,
      3,
    );
    assert.ok(
      !JSON.stringify(record).includes(state.case3.capture.captureNonce),
    );
    const rejected = state.case3.result;
    const decisionPath = `admin/lessons/${lessons[3].id}/attendance/${rejected.attendanceId}/decisions`;
    if (!state.reviewed) {
      stage = 'Admin rejects review-required check-in';
      await call(admin, decisionPath, 200, {
        ...op(),
        evidenceId: rejected.evidenceId,
        expectedRevision: 0,
        decision: 'rejected',
        reason:
          'Synthetic review: GPS evidence requires a documented appeal before acceptance.',
      });
      stage = 'rejected event cannot be replaced';
      await call(tutor, `${root(3)}/attendance/evidence/upload-intent`, 409, {
        ...op(),
        eventType: 'check_in',
      });
      stage = 'Tutor appeals existing event';
      await call(
        tutor,
        `${root(3)}/attendance/${rejected.attendanceId}/appeals`,
        201,
        {
          ...op(),
          reason:
            'Synthetic appeal asking the reviewer to reassess the original immutable evidence.',
        },
      );
      stage = 'Admin verifies appealed event';
      await call(admin, decisionPath, 200, {
        ...op(),
        evidenceId: rejected.evidenceId,
        expectedRevision: 1,
        decision: 'verified',
        reason:
          'Synthetic appeal accepted after inspection of original image and GPS audit history.',
      });
      state.reviewed = true;
      save();
    }
    stage = 'adjudication leaves original evidence unchanged';
    const wm = await call(
      admin,
      `admin/lessons/${lessons[3].id}/attendance/${rejected.attendanceId}/evidence`,
      200,
    );
    check('Admin signed URL TTL', wm.expiresIn, 60);
    const reviewedBytes = await bytes(wm.url);
    check(
      'Admin adjudication preserves watermark hash',
      createHash('sha256').update(reviewedBytes).digest('hex'),
      record.events[0].capture.watermarkSha256,
    );
    stage = 'pending capture permission denied';
    if (!state.extra) {
      state.extra = await intent(5);
      save();
    }
    const extraExpired = Date.now() >= Date.parse(state.extra.expiresAt);
    if (!state.extraUploaded && !extraExpired) {
      await upload(5, state.extra, 205);
      state.extraUploaded = true;
      save();
    }
    if (extraExpired) stage = 'previous pending capture is now expired';
    await call(
      tutor,
      `${root(5)}/attendance/gps-attempts`,
      extraExpired ? 409 : 403,
      {
        ...op(),
        captureId: state.extra.captureId,
        captureNonce: state.extra.captureNonce,
        outcome: 'permission_denied',
      },
    );
    stage = 'nonce replay denied';
    await call(
      tutor,
      `${root(5)}/attendance/captures/${state.extra.captureId}`,
      403,
      undefined,
      { headers: { 'X-Capture-Nonce': randomUUID() } },
    );
    if (!state.concurrent) {
      stage = 'concurrent intent idempotency';
      const body = { ...op(), eventType: 'check_in' };
      const pair = await Promise.all([
        call(tutor, `${root(6)}/attendance/evidence/upload-intent`, 201, body),
        call(tutor, `${root(6)}/attendance/evidence/upload-intent`, 201, body),
      ]);
      check(stage, pair[0].captureId, pair[1].captureId);
      const c = pair[0];
      stage = 'fake PNG rejected';
      const form = new FormData();
      form.append(
        'file',
        new Blob(['not an image'], { type: 'image/png' }),
        'forged.png',
      );
      await call(
        tutor,
        `${root(6)}/evidence/${c.evidenceId}/content`,
        [400, 422],
        form,
        { headers: { 'X-Capture-Nonce': c.captureNonce } },
      );
      await upload(6, c, 206);
      stage = 'missing GPS cannot finalize';
      await submit(6, c, randomUUID(), 409);
      stage = 'concurrent GPS operation';
      const gpsBody = {
        ...op(),
        captureId: c.captureId,
        captureNonce: c.captureNonce,
        outcome: 'measured',
        latitude: 10.8,
        longitude: 106.7,
        accuracyM: 5,
      };
      const samples = await Promise.all([
        call(tutor, `${root(6)}/attendance/gps-attempts`, 200, gpsBody),
        call(tutor, `${root(6)}/attendance/gps-attempts`, 200, gpsBody),
      ]);
      check(
        stage,
        samples.map((s) => s.attemptCount),
        [1, 1],
      );
      stage = 'same operation altered GPS';
      await call(tutor, `${root(6)}/attendance/gps-attempts`, 409, {
        ...gpsBody,
        accuracyM: 6,
      });
      stage = 'concurrent finalization';
      const operationId = randomUUID();
      await Promise.all([
        submit(6, c, operationId, [200, 409]),
        submit(6, c, operationId, [200, 409]),
      ]);
      const result = await submit(6, c, operationId);
      check(
        'concurrent finalization result',
        result.verificationResult,
        'verified',
      );
      state.concurrent = { capture: c, result, operationId };
      save();
    }
  }
  for (const c of Object.values(clients)) {
    stage = `logout ${c.role}`;
    await call(c, 'auth/logout', 204, {});
  }
} catch (error) {
  checks.push({
    name: stage,
    result: 'FAIL',
    error: error instanceof Error ? error.message : 'Unknown failure',
  });
  console.error(
    `FAIL ${stage}: ${error instanceof Error ? error.message : 'Unknown failure'}`,
  );
  process.exitCode = 1;
} finally {
  if (app) await app.close();
  fs.writeFileSync(
    new URL(`http-${Date.now()}.json`, dir),
    JSON.stringify({ project, at: new Date().toISOString(), checks }, null, 2),
  );
  console.log(
    JSON.stringify({
      pass: checks.filter((c) => c.result === 'PASS').length,
      fail: checks.filter((c) => c.result === 'FAIL').length,
    }),
  );
}
