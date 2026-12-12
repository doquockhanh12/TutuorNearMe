import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startLiveBackend } from './s1-live/harness.mjs';
import { avatarStorageFixture, storageOrigin } from './s2-live/avatar-storage-fixture.mjs';
import { hash, seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const videos = '/api/tutors/me/videos';
const intents = `${videos}/upload-intents`;
const bucket = 'tutor-videos-private';
const objectPath = `/storage/v1/object/${bucket}/`;
const signedPath = `/storage/v1/object/upload/sign/${bucket}/`;
const contentType = 'video/webm';
const etag = '"s2-video-worker-fixture"';
const fileName = 'video-s2-tong-hop.webm';
const title = 'Video tải và xóa tổng hợp';
// The 32 × 32 VP8 fixture already used for the private media playback test.
const webm = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZ0DgFUmpZpsq17GDD0JATYCHRml4dHVyZVdBh0ZpeHR1cmUWVK5rm66Z14EBc8WBAYOBAYaFVl9WUDjghrCBILqBIB9DtnVAmueBAKPDgQAAgBADAJ0BKiAAIAAABwiFhYiZhIgBJBAOwD+AP6AgurWm7AD++sQ///7XYuA3A/+12v//3+vzp453/v6eLjdjgKOagQBkANEBAAAQCSAAwADyv6BgAHzA/v+j3gCjtIEAyADxAQAAEAkgAMABUr+gYAWuYAD+/4Dln//9zoSzY0Wv/3Oh//+UpCpEFSTpQ2ZAXwA=', 'base64');
const nativeFetch = globalThis.fetch;
const realCodec = process.env.S2_VIDEO_REAL_CODEC === '1';
const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const contexts = [];
const originalCodecSettings = new Map();
let fixture, live, browser, owner, otherTutor, learner, worker, restoreWorker, expectedJob;
let allowUpload = () => {};

function setCodecEnvironment(key, value) {
  originalCodecSettings.set(key, process.env[key]);
  process.env[key] = value;
}

async function setupControlledCodecWorker() {
  const bin = resolve(repo, process.env.S2_VIDEO_FFMPEG_DIR || 'tmp/s2-video-codecs/ffmpeg-9.1-essentials_build/bin');
  const suffix = process.platform === 'win32' ? '.exe' : '';
  for (const [key, tool] of [['FFMPEG_PATH', 'ffmpeg'], ['FFPROBE_PATH', 'ffprobe']]) {
    const executable = join(bin, tool + suffix);
    expect(existsSync(executable), `${tool} binary required in S2_VIDEO_FFMPEG_DIR`).toBe(true);
    setCodecEnvironment(key, executable);
  }
  const apiBuild = resolve(repo, process.env.S1_API_DIST || 'apps/api/dist');
  const { VideoProcessingService } = await import(pathToFileURL(join(apiBuild, 'tutors/video-processing.service.js')).href);
  const original = VideoProcessingService.prototype.onModuleInit;
  VideoProcessingService.prototype.onModuleInit = function () { worker = this; };
  restoreWorker = () => { VideoProcessingService.prototype.onModuleInit = original; };
}

function useVideoStorage() {
  const storage = avatarStorageFixture(bucket);
  const fallback = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== storageOrigin || !url.pathname.startsWith(objectPath)) return fallback(input, options);
    const key = url.pathname.slice(objectPath.length);
    const object = storage.objects.get(key);
    const method = options?.method || 'GET';
    const request = new Headers(options?.headers);
    if (method === 'POST') {
      expect(realCodec && expectedJob && !object && !url.search).toBeTruthy();
      const { rows } = await live.profile.operator.query(`SELECT canonical_key, raw_key
        FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1 AND actor_id=$2 AND operation_id=$3 AND state='running'`,
      [expectedJob.id, owner.id, expectedJob.operationId]);
      expect(rows).toHaveLength(1);
      const [{ canonical_key: canonicalKey, raw_key: rawKey }] = rows;
      expect(key).toBe(canonicalKey);
      expect(key).not.toBe(rawKey);
      expect(request.get('x-upsert')).toBe('false');
      expect(request.get('Content-Type')).toBe(contentType);
      expect(request.get('Content-Length')).toBe(String(webm.length));
      const parts = [];
      let size = 0;
      for await (const chunk of options.body) {
        size += chunk.length;
        if (size > webm.length) throw new Error('Worker fixture received more bytes than the exact VP8 source');
        parts.push(chunk);
      }
      const bytes = Buffer.concat(parts);
      expect(bytes).toEqual(webm);
      storage.objects.set(key, { mimeType: contentType, bytes });
      return new Response(null, { status: 200 });
    }
    if (method !== 'HEAD' && method !== 'GET') return fallback(input, options);
    if (!object) return new Response(null, { status: 404 });
    const headers = { 'Content-Type': object.mimeType, 'Content-Length': String(object.bytes.length), ETag: etag };
    if (method === 'HEAD') return new Response(null, { headers });
    if (!request.has('Range')) return new Response(object.bytes, { headers });
    if (request.get('Range') !== `bytes=0-${object.bytes.length - 1}` || request.get('If-Match') !== etag) {
      return new Response(null, { status: 412 });
    }
    return new Response(object.bytes, { status: 206, headers: {
      ...headers, 'Content-Range': `bytes 0-${object.bytes.length - 1}/${object.bytes.length}`,
    } });
  };
  return storage;
}

async function desktop(db, role, name, phone) {
  const actor = await seedAccount(db, role, name, phone);
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => fixture.route(route, live.origin));
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'tutor' ? '/tutor/profile' : '/learner/search');
  return { ...actor, context, page, headers, async write(method, path, data, overrides = {}) {
    const csrf = await page.request.get('/api/auth/csrf/session', { headers });
    expect(csrf.status()).toBe(200);
    const { csrfToken } = await csrf.json();
    return page.request.fetch(path, { method, data, headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': csrfToken, ...overrides } });
  } };
}

before(async () => {
  setCodecEnvironment('VIDEO_PROCESSING_WORKER_ENABLED', 'false');
  if (realCodec) await setupControlledCodecWorker();
  try {
    fixture = useVideoStorage();
    live = await startLiveBackend(fixture.startProfile, undefined, undefined, undefined, { storageFixtureOrigin: storageOrigin });
    const db = live.profile.operator;
    await seedPolicies(db);
    browser = await browserFixture();
    owner = await desktop(db, 'tutor', 'Gia sư tải video tổng hợp', 661);
    otherTutor = await desktop(db, 'tutor', 'Gia sư khác kiểm video tổng hợp', 662);
    learner = await desktop(db, 'learner', 'Học viên kiểm video tổng hợp', 663);
  } finally {
    restoreWorker?.();
  }
}, { timeout: 120_000 });

after(async () => {
  allowUpload();
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally {
        fixture?.restore();
        for (const [key, value] of originalCodecSettings) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    }
  }
});

async function completeFixtureJob(db, id, confirmOperation) {
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL ROLE tnm_backend');
    const { rows: [{ job }] } = await db.query('SELECT tnm_private.tutor_video_processing_claim() AS job');
    expect(job).toMatchObject({ videoId: id, userId: owner.id, operationId: confirmOperation, mimeType: contentType, sizeBytes: webm.length });
    expect(job.canonicalKey).not.toBe(job.rawKey);
    const raw = fixture.objects.get(job.rawKey);
    expect(raw).toEqual({ mimeType: contentType, bytes: webm });
    // Substitute only the codec. Complete through the same leased RPC as the real worker.
    fixture.objects.set(job.canonicalKey, raw);
    const digest = hash(webm);
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [owner.id]);
    const { rows: [{ result }] } = await db.query('SELECT tnm_private.tutor_video_processing_complete($1::uuid,$2::uuid,$3::jsonb) AS result', [job.id, job.lease, JSON.stringify({
      mimeType: contentType, sizeBytes: webm.length, sha256: digest, durationSeconds: 0.3, storageEtag: etag,
      sourceMimeType: contentType, sourceSizeBytes: webm.length, sourceSha256: digest, sourceDurationSeconds: 0.3,
      transcoded: false,
    })]);
    expect(result).toMatchObject({ id, status: 'pending_review', published: false });
    await db.query('COMMIT');
    fixture.objects.delete(job.rawKey);
    return job.canonicalKey;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function completeRealWorkerJob(db, id, operationId) {
  expect(worker, 'Controlled real worker instance must come from the pinned Nest app').toBeTruthy();
  expectedJob = { id, operationId };
  try { await worker.tick(); }
  finally { expectedJob = undefined; }
  const { rows } = await db.query(`SELECT state, attempts, error_code, raw_key, canonical_key
    FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1 AND actor_id=$2 AND operation_id=$3`, [id, owner.id, operationId]);
  expect(rows, 'The real bounded codec worker must complete the queued job without an oracle override').toHaveLength(1);
  const [job] = rows;
  expect(job).toMatchObject({ state: 'succeeded', attempts: 1, error_code: null });
  expect(job.canonical_key).not.toBe(job.raw_key);
  expect(fixture.objects.get(job.canonical_key)).toEqual({ mimeType: contentType, bytes: webm });
  expect(fixture.objects.has(job.raw_key)).toBe(false);
  return job.canonical_key;
}

const responseFor = (path, method, status) => response => new URL(response.url()).pathname === path
  && response.request().method() === method && (status === undefined || response.status() === status);
const get = (actor, path, headers = {}) => actor.page.request.get(path, { headers: { ...actor.headers, ...headers } });

test(`T-API-294-WEB-SYNC T-API-292-WEB-SYNC T-API-008-WEB-SYNC Desktop upload, durable confirmation retry and deletion (${realCodec ? 'real codec worker' : 'codec output fixture'})`, { timeout: 90_000 }, async () => {
  const { page } = owner;
  const db = live.profile.operator;
  const panel = page.locator('[aria-labelledby="tutor-videos-title"]');
  await expect(panel.getByText('0/10 video', { exact: true })).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await panel.getByLabel('Tiêu đề video (không bắt buộc)').fill(title);
  const upload = panel.getByLabel('Tải video lên', { exact: true });
  const allowPut = new Promise(resolve => { allowUpload = resolve; });
  await owner.context.route(`**${signedPath}**`, async route => {
    if (route.request().method() === 'PUT') await allowPut;
    await route.fallback();
  });

  const intentReceipt = page.waitForResponse(responseFor(intents, 'POST'));
  await upload.setInputFiles({ name: fileName, mimeType: contentType, buffer: webm });
  const intent = await intentReceipt;
  expect(intent.status()).toBe(201);
  const intentBody = intent.request().postDataJSON();
  expect(intentBody).toEqual({ operationId: expect.any(String), fileName, mimeType: contentType, sizeBytes: webm.length, title });
  const { id, status, upload: grant } = await intent.json();
  expect(status).toBe('pending_upload');
  expect(new URL(grant.url).origin).toBe(storageOrigin);
  const detail = `${videos}/${id}`;
  const confirm = `${detail}/confirm`;
  const operation = { operationId: randomUUID() };
  const row = async () => (await db.query('SELECT state, tutor_id, sha256, storage_etag FROM tnm_private.tutor_videos WHERE id=$1', [id])).rows[0];
  const outside = (method, path) => nativeFetch(new URL(path, live.origin), { method });
  const noCsrf = (method, path, data) => owner.page.request.fetch(path, { method, data, headers: { ...owner.headers, Origin: live.origin } });
  for (const [method, path, payload] of [['POST', intents, intentBody], ['POST', confirm, operation], ['DELETE', detail, operation]]) {
    expect((await outside(method, path)).status).toBe(401);
    expect((await noCsrf(method, path, payload)).status()).toBe(403);
    expect((await learner.write(method, path, payload)).status()).toBe(403);
    for (const invalid of [{ ...payload, operationId: 'invalid' }, { ...payload, ownerId: otherTutor.id }]) {
      const rejected = await owner.write(method, path, invalid);
      expect(rejected.status()).toBe(400);
      expect(await rejected.json()).toMatchObject({ statusCode: 400, requestId: expect.any(String) });
    }
  }
  expect((await owner.write('POST', intents, { ...intentBody, sizeBytes: 0 })).status()).toBe(400);
  const intentsReplay = await Promise.all([owner.write('POST', intents, intentBody), owner.write('POST', intents, intentBody)]);
  for (const replay of intentsReplay) {
    expect(replay.status()).toBe(201);
    expect(await replay.json()).toMatchObject({ id, status: 'pending_upload' });
  }
  expect((await owner.write('POST', intents, { ...intentBody, title: 'Tiêu đề khác' })).status()).toBe(409);
  expect((await otherTutor.write('POST', confirm, operation)).status()).toBe(404);
  expect((await otherTutor.write('DELETE', detail, operation)).status()).toBe(404);
  const missing = await owner.write('POST', confirm, operation);
  expect(missing.status()).toBe(409);
  expect(await missing.json()).toMatchObject({ code: 'VIDEO_OBJECT_MISSING' });
  expect(await row()).toMatchObject({ state: 'pending_upload', tutor_id: owner.tutorId, sha256: null });
  expect((await db.query('SELECT count(*)::int AS count FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1', [id])).rows[0].count).toBe(0);

  const firstConfirm = page.waitForResponse(responseFor(confirm, 'POST'));
  allowUpload();
  const pending = await firstConfirm;
  expect(pending.status()).toBe(503);
  expect(await pending.json()).toMatchObject({ code: 'VIDEO_PROCESSING_PENDING' });
  const confirmBody = pending.request().postDataJSON();
  expect(confirmBody).toEqual({ operationId: expect.any(String) });
  expect(await row()).toMatchObject({ state: 'processing', sha256: null });
  expect((await owner.write('POST', confirm, operation)).status()).toBe(409);
  const success = page.waitForResponse(responseFor(confirm, 'POST', 200));
  void success.catch(() => {});
  const canonicalKey = realCodec ? await completeRealWorkerJob(db, id, confirmBody.operationId)
    : await completeFixtureJob(db, id, confirmBody.operationId);
  const confirmed = await success;
  expect(confirmed.request().postDataJSON()).toEqual(confirmBody);
  expect(await confirmed.json()).toMatchObject({ id, status: 'pending_review', published: false });
  const replays = await Promise.all([owner.write('POST', confirm, confirmBody), owner.write('POST', confirm, confirmBody)]);
  for (const replay of replays) {
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id, status: 'pending_review' });
  }
  expect(fixture.uploads).toHaveLength(1);
  expect(await row()).toMatchObject({ state: 'pending_review', sha256: hash(webm), storage_etag: etag });
  expect((await db.query('SELECT state, attempts FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1', [id])).rows).toEqual([{ state: 'succeeded', attempts: 1 }]);
  expect((await otherTutor.write('POST', intents, { ...intentBody, operationId: randomUUID(), replacesVideoId: id })).status()).toBe(404);
  expect((await otherTutor.write('DELETE', detail, operation, owner.headers)).status()).toBe(409);

  await page.reload();
  const card = panel.getByRole('listitem').filter({ hasText: title });
  await expect(panel.getByText('1/10 video', { exact: true })).toBeVisible();
  await expect(card.getByText('Chờ Admin xét duyệt', { exact: true })).toBeVisible();
  await expect(card.getByText('Đang ẩn', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Xem video', exact: true }).click();
  await expect.poll(() => card.locator('video').evaluate(video => video.videoWidth).catch(() => 0)).toBe(32);

  const deletion = page.waitForResponse(responseFor(detail, 'DELETE'));
  page.once('dialog', dialog => dialog.accept());
  await card.getByRole('button', { name: 'Xóa', exact: true }).click();
  const deleted = await deletion;
  expect(deleted.status()).toBe(200);
  const deleteBody = deleted.request().postDataJSON();
  expect(deleteBody).toEqual({ operationId: expect.any(String) });
  expect(await deleted.json()).toMatchObject({ id, status: 'deletion_requested', canRemove: false });
  expect((await get(owner, `${detail}/access`, { Range: 'bytes=0-' })).status()).toBe(404);
  expect((await owner.write('POST', confirm, confirmBody)).status()).toBe(404);
  const removeReplay = await Promise.all([owner.write('DELETE', detail, deleteBody), owner.write('DELETE', detail, deleteBody)]);
  for (const replay of removeReplay) {
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id, status: 'deletion_requested', canRemove: false });
  }
  expect(await row()).toMatchObject({ state: 'deletion_requested' });
  expect(fixture.objects.has(canonicalKey)).toBe(false);
  const writes = await db.query('SELECT action FROM tnm_private.tutor_media_operations WHERE asset_id=$1 ORDER BY action', [id]);
  expect(writes.rows.map(write => write.action)).toEqual(['confirm', 'intent', 'remove']);
  expect((await db.query("SELECT content_status, published FROM tnm_private.tutor_media_reviews WHERE kind='video' AND asset_id=$1", [id])).rows).toEqual([{ content_status: 'removed', published: false }]);

  await page.reload();
  await expect(panel.getByText('0/10 video', { exact: true })).toBeVisible();
  await expect(card.getByText('Đang chờ xóa', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Xem video', exact: true })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Xóa', exact: true })).toHaveCount(0);
  expect((await (await get(owner, `${videos}?page=1&limit=20`)).json()).data).toEqual([
    expect.objectContaining({ id, status: 'deletion_requested', canRemove: false }),
  ]);
});
