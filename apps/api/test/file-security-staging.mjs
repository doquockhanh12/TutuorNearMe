// Real Auth + NestJS + restricted PostgreSQL + Storage. Synthetic existing fixtures only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import sharp from 'sharp';
import cookieParser from 'cookie-parser';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
if (process.env.TNM_MEDIA_STAGING_GO !== 'yes')
  throw Error('Explicit Staging approval required');
const project = 'gxplhjprdiomwdrmjwge',
  origin = `https://${project}.supabase.co`;
const env = dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).origin, origin);
const db = new URL(env.DATABASE_URL);
assert.equal(decodeURIComponent(db.username), `tnm_backend.${project}`);
assert.ok(db.hostname.endsWith('.pooler.supabase.com'));
assert.equal(db.pathname, '/postgres');
for (const key of db.searchParams.keys())
  assert.ok(
    !['host', 'hostaddr', 'user', 'password', 'options', 'service'].includes(
      key,
    ),
  );
const manifest = JSON.parse(
  fs.readFileSync(
    new URL(
      '../../../artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/credentials.local.json',
      import.meta.url,
    ),
  ),
);
assert.equal(manifest.project, project);
const run = `file-security-${Date.now()}`,
  out = new URL(
    `../../../artifacts/staging-test/${run}.local.json`,
    import.meta.url,
  );
const evidence = {
  project,
  run,
  checks: [],
  createdVideoIds: [],
  createdDocumentIds: [],
};
const videoOnly = true;
const save = () => fs.writeFileSync(out, JSON.stringify(evidence, null, 2));
const check = (name, actual, expected) => {
  evidence.checks.push({
    name,
    actual,
    expected,
    result: actual === expected ? 'PASS' : 'FAIL',
  });
  save();
  assert.equal(actual, expected, name);
};
const call = async (url, init = {}) => {
  const r = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  });
  let data;
  try {
    data = await r.json();
  } catch {}
  return { status: r.status, data };
};
let app;
let stage = 'startup';
try {
  const { AppModule } = await import('../dist/app.module.js');
  const decoder = videoOnly
    ? path.resolve(
        process.env.TNM_FFMPEG_BIN ||
          '../../artifacts/staging-test/tools/ffmpeg/bin',
      )
    : null;
  const cfg = new ConfigService({
    ...env,
    SCHEDULING_WORKER_ENABLED: 'false',
    VIDEO_PROCESSING_WORKER_ENABLED: 'true',
    ...(decoder
      ? {
          FFMPEG_PATH: path.join(decoder, 'ffmpeg.exe'),
          FFPROBE_PATH: path.join(decoder, 'ffprobe.exe'),
        }
      : {}),
  });
  cfg.skipProcessEnv = true;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(cfg)
    .compile();
  for (const [path, name] of [
    ['users/avatars.service', 'AvatarsService'],
    ['tutors/tutor-documents.service', 'TutorDocumentsService'],
    ['tutors/tutor-videos.service', 'TutorVideosService'],
    ['payments/payments.service', 'PaymentsService'],
    ['classes/classes.service', 'ClassesService'],
    ['identity/ekyc-evidence.service', 'EkycEvidenceService'],
    ['scheduling/scheduling.service', 'SchedulingService'],
  ])
    module.get((await import(`../dist/${path}.js`))[name]).onModuleInit =
      () => {};
  const { VideoProcessingService } =
    await import('../dist/tutors/video-processing.service.js');
  module.get(VideoProcessingService).cleanupObjects = async () => {}; // No unrelated historical Storage cleanup in this fixture run.
  app = module.createNestApplication({
    logger: videoOnly ? ['error', 'warn'] : false,
  });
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
    (await prisma.$queryRaw`SELECT current_user AS role`)[0].role,
    'tnm_backend',
  );
  const tokens = {};
  for (const role of videoOnly
    ? ['tutor', 'learner', 'outsider']
    : ['tutor', 'learner']) {
    stage = `${role}_auth`;
    const f = manifest.fixtures.find((f) => f.role === role);
    assert.equal(
      f.email,
      `tnm-credential-1793382295637-7c7d7bb9-${role}@example.test`,
    );
    const r = await call(`${origin}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: f.email, password: f.password }),
    });
    check(`${role} actual Auth login`, r.status, 200);
    tokens[role] = r.data.access_token;
  }
  const api = (role, method, path, body) =>
    call(base + path, {
      method,
      headers: {
        ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  stage = 'file_security_http';
  const { PDFDocument } = await import('pdf-lib');
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const binary = async (role, path, range) => {
    const r = await fetch(base + path, {
      headers: {
        ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}),
        ...(range ? { Range: range } : {}),
      },
      signal: AbortSignal.timeout(25000),
    });
    const bytes = Buffer.from(await r.arrayBuffer());
    return { status: r.status, bytes, headers: r.headers };
  };
  const upload = async (kind, bytes, mimeType) => {
    const r = await api('tutor', 'POST', `/tutors/me/${kind}/upload-intents`, {
      operationId: randomUUID(),
      fileName: `${run}.${mimeType === 'application/pdf' ? 'pdf' : mimeType === 'video/quicktime' ? 'mov' : mimeType.split('/')[1]}`,
      mimeType,
      sizeBytes: bytes.length,
    });
    check(`${kind} private upload intent`, r.status, 201);
    (kind === 'documents'
      ? evidence.createdDocumentIds
      : evidence.createdVideoIds
    ).push(r.data.id);
    save();
    const target = new URL(r.data.upload.url);
    assert.equal(target.origin, origin);
    check(
      `${kind} signed non-upsert upload`,
      (
        await fetch(target, {
          method: 'PUT',
          headers: { 'Content-Type': mimeType, 'x-upsert': 'false' },
          body: bytes,
          signal: AbortSignal.timeout(25000),
        })
      ).status,
      200,
    );
    return r.data.id;
  };
  try {
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 300]);
    const image = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#65795c' },
    })
      .png()
      .toBuffer();
    if (
      process.env.TNM_FILE_SECURITY_AVATAR_ONLY !== 'yes' &&
      process.env.TNM_FILE_SECURITY_QUOTA_ONLY !== 'yes'
    )
      for (const [mime, bytes] of [
        ['image/png', image],
        ['application/pdf', Buffer.from(await pdf.save())],
      ]) {
        const id = await upload('documents', bytes, mime);
        const op = randomUUID();
        const r = await api(
          'tutor',
          'POST',
          `/tutors/me/documents/${id}/confirm`,
          { operationId: op },
        );
        check(`${mime} isolated technical confirmation`, r.status, 200);
        check(
          `${mime} confirmation idempotent`,
          (
            await api('tutor', 'POST', `/tutors/me/documents/${id}/confirm`, {
              operationId: op,
            })
          ).status,
          200,
        );
        check('certificate stays unpublished', r.data.published, false);
        const access = await api(
          'tutor',
          'GET',
          `/tutors/me/documents/${id}/access`,
        );
        check(
          'owner URL uses authenticated Backend',
          access.data.url,
          `/api/tutors/me/documents/${id}/content`,
        );
        const file = await binary(
          'tutor',
          `/tutors/me/documents/${id}/content`,
        );
        check(`${mime} owner preview`, file.status, 200);
        check('owner bytes integrity', hash(file.bytes), hash(bytes));
        check('content type', file.headers.get('content-type'), mime);
        check('nosniff', file.headers.get('x-content-type-options'), 'nosniff');
        check(
          'content isolation CSP',
          file.headers.get('content-security-policy'),
          "default-src 'none'; sandbox",
        );
        check(
          'anonymous private file denied',
          (await binary(null, `/tutors/me/documents/${id}/content`)).status,
          401,
        );
        check(
          'cross Tutor private file denied',
          (await binary('outsider', `/tutors/me/documents/${id}/content`))
            .status,
          404,
        );
        check(
          'Learner owner file denied',
          (await binary('learner', `/tutors/me/documents/${id}/content`))
            .status,
          403,
        );
        check(
          'unapproved file cannot publish',
          (
            await api(
              'tutor',
              'POST',
              `/tutors/me/documents/${id}/publication`,
              { operationId: randomUUID(), published: true },
            )
          ).status,
          409,
        );
      }
    if (
      process.env.TNM_FILE_SECURITY_AVATAR_ONLY !== 'yes' &&
      process.env.TNM_FILE_SECURITY_QUOTA_ONLY !== 'yes'
    )
      for (const [name, mime] of [
        ['compatible.mp4', 'video/mp4'],
        ['compatible.webm', 'video/webm'],
        ['iphone-codec-synthetic.mov', 'video/quicktime'],
      ]) {
        const directory = path.resolve(
          '../../artifacts/staging-test/file-security-video',
        );
        const bytes = fs.readFileSync(path.join(directory, name, name));
        const id = await upload('videos', bytes, mime);
        const operationId = randomUUID();
        let result;
        for (let attempt = 0; attempt < 8; attempt++) {
          result = await api(
            'tutor',
            'POST',
            `/tutors/me/videos/${id}/confirm`,
            { operationId },
          );
          if (
            result.status !== 503 ||
            result.data?.code !== 'VIDEO_PROCESSING_PENDING'
          )
            break;
          evidence.pendingRetries = (evidence.pendingRetries || 0) + 1;
          save();
          await delay(2000);
        }
        check(`${mime} actual worker confirm`, result.status, 200);
        check('video remains unpublished', result.data.published, false);
        const expected = mime === 'video/quicktime' ? 'video/mp4' : mime;
        const full = await binary('tutor', `/tutors/me/videos/${id}/access`);
        check(`${mime} canonical playback`, full.status, 200);
        check(
          'canonical delivery MIME',
          full.headers.get('content-type'),
          expected,
        );
        check('canonical ETag exposed', !!full.headers.get('etag'), true);
        const authUserId = JSON.parse(
          Buffer.from(tokens.tutor.split('.')[1], 'base64url').toString('utf8'),
        ).sub;
        const actor = (
          await prisma.$queryRaw`SELECT id FROM public.users WHERE auth_user_id=${authUserId}::uuid`
        )[0].id;
        // Internal reads require actor context, identical to the service transaction.
        const stored = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor},true)`;
          return tx.$queryRaw`SELECT tnm_private.tutor_video_command('access',${id}::uuid,NULL,'{}'::jsonb) AS data`;
        });
        check(
          'canonical persisted hash matches delivered bytes',
          stored[0].data.sha256,
          hash(full.bytes),
        );
        if (mime !== 'video/quicktime')
          check(
            'compatible input bytes preserved',
            hash(full.bytes),
            hash(bytes),
          );
        else
          check(
            'MOV converted bytes differ',
            hash(full.bytes) !== hash(bytes),
            true,
          );
        const partial = await binary(
          'tutor',
          `/tutors/me/videos/${id}/access`,
          'bytes=0-31',
        );
        check('range status', partial.status, 206);
        check(
          'range exact canonical bytes',
          partial.bytes.equals(full.bytes.subarray(0, 32)),
          true,
        );
        check(
          'cross Tutor video denied',
          (await binary('outsider', `/tutors/me/videos/${id}/access`)).status,
          404,
        );
        check(
          'unreviewed video cannot publish',
          (
            await api('tutor', 'POST', `/tutors/me/videos/${id}/publication`, {
              operationId: randomUUID(),
              published: true,
            })
          ).status,
          409,
        );
      }

    if (process.env.TNM_FILE_SECURITY_QUOTA_ONLY === 'yes') {
      const list = await api('tutor', 'GET', '/tutors/me/videos?limit=50');
      check('quota fixture list readable', list.status, 200);
      check(
        'refuse to fill an already occupied fixture',
        list.data.data.filter(
          (x) =>
            !['deleted', 'deletion_requested', 'rejected'].includes(x.status),
        ).length,
        0,
      );
      const input = () => ({
        operationId: randomUUID(),
        fileName: `${run}.mov`,
        mimeType: 'video/quicktime',
        sizeBytes: 1024,
        title: run,
      });
      for (const mutation of [
        { mimeType: 'image/png' },
        { sizeBytes: 50000001 },
        { sizeBytes: 0 },
        { status: 'approved' },
        { ownerId: randomUUID() },
        { durationSeconds: 1 },
      ])
        check(
          'video mass assignment or invalid input rejected',
          (
            await api('tutor', 'POST', '/tutors/me/videos/upload-intents', {
              ...input(),
              ...mutation,
            })
          ).status,
          400,
        );
      const inputs = Array.from({ length: 11 }, input);
      const results = await Promise.all(
        inputs.map((body) =>
          api('tutor', 'POST', '/tutors/me/videos/upload-intents', body),
        ),
      );
      evidence.createdVideoIds.push(
        ...results.filter((r) => r.status === 201).map((r) => r.data.id),
      );
      save();
      check(
        'concurrent MOV quota permits exactly ten',
        results.filter((r) => r.status === 201).length,
        10,
      );
      check(
        'concurrent MOV quota rejects eleventh',
        results.filter((r) => r.status === 409).length,
        1,
      );
      const successful = results.findIndex((r) => r.status === 201);
      check(
        'MOV intent operation replay',
        (
          await api(
            'tutor',
            'POST',
            '/tutors/me/videos/upload-intents',
            inputs[successful],
          )
        ).data.id,
        results[successful].data.id,
      );
      check(
        'MOV operation payload conflict',
        (
          await api('tutor', 'POST', '/tutors/me/videos/upload-intents', {
            ...inputs[successful],
            title: 'different',
          })
        ).status,
        409,
      );
    }
    if (process.env.TNM_FILE_SECURITY_AVATAR_ONLY === 'yes') {
      const existing = await api('tutor', 'GET', '/users/me/avatar');
      check(
        'fixture avatar initially absent',
        existing.data.avatar === null,
        true,
      );
      let created = false;
      try {
        for (const format of ['png', 'jpeg']) {
          const bytes = await sharp({
            create: { width: 8, height: 8, channels: 3, background: '#678967' },
          })
            .toFormat(format)
            .toBuffer();
          const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
          const intent = await api(
            'tutor',
            'POST',
            '/users/me/avatar/upload-intents',
            {
              operationId: randomUUID(),
              fileName: `${run}.${format}`,
              mimeType,
              sizeBytes: bytes.length,
            },
          );
          check('avatar private upload intent', intent.status, 201);
          created = true;
          const target = new URL(intent.data.upload.url);
          assert.equal(target.origin, origin);
          check(
            'avatar signed private upload',
            (
              await fetch(target, {
                method: 'PUT',
                headers: { 'Content-Type': mimeType, 'x-upsert': 'false' },
                body: bytes,
                signal: AbortSignal.timeout(25000),
              })
            ).status,
            200,
          );
          const operationId = randomUUID();
          check(
            'avatar isolated validation',
            (
              await api(
                'tutor',
                'POST',
                `/users/me/avatar/${intent.data.id}/confirm`,
                { operationId },
              )
            ).status,
            200,
          );
          check(
            'avatar confirm replay',
            (
              await api(
                'tutor',
                'POST',
                `/users/me/avatar/${intent.data.id}/confirm`,
                { operationId },
              )
            ).status,
            200,
          );
          const record = await api('tutor', 'GET', '/users/me/avatar');
          check(
            'avatar URL has no Storage capability',
            record.data.avatar.url.startsWith('/api/users/'),
            true,
          );
          const contentPath = record.data.avatar.url.slice(4);
          for (const viewer of ['tutor', 'learner', 'outsider']) {
            const content = await binary(viewer, contentPath);
            check(`${viewer} authorized avatar`, content.status, 200);
            check(
              'avatar persisted integrity',
              hash(content.bytes),
              hash(bytes),
            );
            check('avatar MIME', content.headers.get('content-type'), mimeType);
          }
          check(
            'anonymous avatar denied',
            (await binary(null, contentPath)).status,
            401,
          );
        }
      } finally {
        if (created) {
          check(
            'remove only fixture avatar',
            (
              await api('tutor', 'DELETE', '/users/me/avatar', {
                operationId: randomUUID(),
              })
            ).status,
            200,
          );
          check(
            'removed avatar null',
            (await api('tutor', 'GET', '/users/me/avatar')).data.avatar,
            null,
          );
          check(
            'removed avatar bytes revoked',
            (await binary('tutor', '/users/me/avatar/content')).status,
            404,
          );
        }
      }
    }
  } finally {
    for (const id of evidence.createdDocumentIds) {
      check(
        'remove only this run document',
        (
          await api('tutor', 'DELETE', `/tutors/me/documents/${id}`, {
            operationId: randomUUID(),
          })
        ).status,
        200,
      );
      check(
        'removed document access denied',
        (await binary('tutor', `/tutors/me/documents/${id}/content`)).status,
        404,
      );
    }
    for (const id of evidence.createdVideoIds) {
      check(
        'remove only this run video',
        (
          await api('tutor', 'DELETE', `/tutors/me/videos/${id}`, {
            operationId: randomUUID(),
          })
        ).status,
        200,
      );
      check(
        'removed video access denied',
        (await binary('tutor', `/tutors/me/videos/${id}/access`)).status,
        404,
      );
    }
  }
  console.log(
    JSON.stringify({
      run,
      pass: evidence.checks.filter((c) => c.result === 'PASS').length,
      fail: evidence.checks.filter((c) => c.result === 'FAIL').length,
      evidence: out.pathname,
    }),
  );
} catch (error) {
  evidence.failure = {
    stage,
    name: error?.name,
    code: typeof error?.code === 'string' ? error.code : undefined,
  };
  console.error(JSON.stringify({ run, failure: evidence.failure }));
  process.exitCode = 1;
} finally {
  save();
  if (app) await app.close();
}
