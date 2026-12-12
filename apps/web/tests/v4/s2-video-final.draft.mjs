import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startLiveBackend } from './s1-live/harness.mjs';
import { avatarStorageFixture, storageOrigin } from './s2-live/avatar-storage-fixture.mjs';
import { hash, seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const requireApi = createRequire(new URL('../../../api/package.json', import.meta.url));
const bucket = 'tutor-videos-private';
const objects = `/storage/v1/object/${bucket}/`;
const signedPath = `/storage/v1/object/upload/sign/${bucket}/`;
const videos = '/api/tutors/me/videos';
const intents = `${videos}/upload-intents`;
const reviews = '/api/admin/tutor-videos/reviews';
const etag = '"v4-3-canonical-media-fixture"';
const title = 'Giới thiệu bằng video tổng hợp';
const fileName = 'gioi-thieu-tong-hop.mov';
const originalFetch = globalThis.fetch;
const contexts = [];
let storage, live, browser, owner, learner, admin, worker, source, longSource, fixtureDir, publishedId;
let appliedCodecSettings, restoreWorker;

async function prepareFixtures() {
  const codecDir = resolve(repo, process.env.S2_VIDEO_FFMPEG_DIR || 'tmp/s2-video-codecs/ffmpeg-9.1-essentials_build/bin');
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const settings = {
    FFMPEG_PATH: join(codecDir, `ffmpeg${suffix}`), FFPROBE_PATH: join(codecDir, `ffprobe${suffix}`),
    VIDEO_PROCESSING_WORKER_ENABLED: 'false',
  };
  appliedCodecSettings = Object.keys(settings).map(key => [key, process.env[key]]);
  Object.assign(process.env, settings);
  const parent = resolve(repo, 'tmp/s2-video-final');
  await mkdir(parent, { recursive: true });
  fixtureDir = await mkdtemp(join(parent, 'fixtures-'));
  const encode = async (name, rate, duration) => {
    const path = join(fixtureDir, name);
    await promisify(execFile)(settings.FFMPEG_PATH, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
      `testsrc2=size=32x32:rate=${rate}:duration=${duration}`, '-c:v', 'mpeg4', '-threads', '1', path], { windowsHide: true, timeout: 20_000 });
    return readFile(path);
  };
  source = await encode(fileName, 4, 2);
  longSource = await encode('qua-nam-phut.mov', 1, 301);
  const build = resolve(repo, process.env.S1_API_DIST || 'apps/api/dist');
  const { VideoProcessingService } = await import(pathToFileURL(join(build, 'tutors/video-processing.service.js')).href);
  const init = VideoProcessingService.prototype.onModuleInit;
  VideoProcessingService.prototype.onModuleInit = function () { worker = this; };
  restoreWorker = () => { VideoProcessingService.prototype.onModuleInit = init; };
}

function usePrivateStorage() {
  const fixture = avatarStorageFixture(bucket);
  const fallback = globalThis.fetch;
  const credentialBucket = 'tutor-credentials-private';
  const credentials = avatarStorageFixture(credentialBucket);
  const credentialFetch = globalThis.fetch;
  const belongsToCredential = url => url.origin === storageOrigin && url.pathname.split('/').includes(credentialBucket);
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (belongsToCredential(url)) return credentialFetch(input, options);
    if (url.origin !== storageOrigin || !url.pathname.startsWith(objects)) return fallback(input, options);
    const key = url.pathname.slice(objects.length);
    const object = fixture.objects.get(key);
    const method = options?.method || 'GET';
    const headers = new Headers(options?.headers);
    if (method === 'POST') {
      const { rows } = await live.profile.operator.query(`SELECT 1 FROM tnm_private.tutor_video_processing_jobs
        WHERE canonical_key=$1 AND raw_key<>$1 AND state='running'`, [key]);
      if (rows.length !== 1 || object || headers.get('x-upsert') !== 'false') return new Response(null, { status: 409 });
      const bytes = Buffer.from(await new Response(options.body).arrayBuffer());
      if (String(bytes.length) !== headers.get('Content-Length')) return new Response(null, { status: 422 });
      fixture.objects.set(key, { mimeType: headers.get('Content-Type'), bytes });
      return new Response(null, { status: 200 });
    }
    if (!object) return new Response(null, { status: 404 });
    const responseHeaders = { ETag: etag, 'Content-Type': object.mimeType, 'Content-Length': String(object.bytes.length) };
    if (method === 'HEAD') return new Response(null, { headers: responseHeaders });
    if (method !== 'GET') return fallback(input, options);
    if (headers.has('If-Match') && headers.get('If-Match') !== etag) return new Response(null, { status: 412 });
    if (!headers.has('Range')) return new Response(object.bytes, { headers: responseHeaders });
    const match = /^bytes=(\d+)-(\d+)$/.exec(headers.get('Range'));
    expect(match, 'storage receives one normalized bounded range').toBeTruthy();
    const [, start, end] = match.map(Number);
    const bytes = object.bytes.subarray(start, end + 1);
    return new Response(bytes, { status: 206, headers: { ...responseHeaders,
      'Content-Range': `bytes ${start}-${end}/${object.bytes.length}`, 'Content-Length': String(bytes.length) } });
  };
  return { ...fixture, credentials, route(route, websiteOrigin) {
    const target = belongsToCredential(new URL(route.request().url())) ? credentials : fixture;
    return target.route(route, websiteOrigin);
  } };
}

async function desktop() {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => storage.route(route, live.origin));
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  return { context, page };
}

async function signInStaff(db) {
  const id = randomUUID(), uid = randomUUID();
  const email = `s2-video-${uid}@example.test`;
  const password = `S2-Fixture-${randomBytes(16).toString('hex')}`;
  const build = resolve(repo, process.env.S1_API_DIST || 'apps/api/dist');
  const { hashAccountPassword } = await import(pathToFileURL(join(build, 'auth/account-password.js')).href);
  await db.query(`INSERT INTO auth.users (id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES ($1,'authenticated','authenticated',$2,now(),'12025550679',now(),now(),now())`, [uid, email]);
  await db.query(`INSERT INTO public.users (id,auth_user_id,role,username,full_name,display_name)
    VALUES ($1,$2,'admin',$3,'Admin kiểm thử video','Admin kiểm thử video')`, [id, uid, `s2_${id.replaceAll('-', '').slice(0, 20)}`]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [id, await hashAccountPassword(password)]);
  await db.query(`INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint)
    VALUES($1,'email_password',$2)`, [id, hash(email)]);
  const actor = await desktop();
  const csrf = await actor.page.request.get('/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const login = await actor.page.request.post('/api/auth/login', { headers: { Origin: live.origin,
    'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role: 'admin' } });
  expect(login.status()).toBe(200);
  const session = await actor.page.request.get('/api/auth/me');
  expect(session.status()).toBe(200);
  const { context, user } = await session.json();
  expect(user).toMatchObject({ id, role: 'admin' });
  return { ...actor, headers: { 'X-Account-Id': context.accountId, 'X-Account-Context': context.context } };
}

before(async () => {
  await prepareFixtures();
  try {
    storage = usePrivateStorage();
    live = await startLiveBackend(storage.startProfile, undefined, undefined, undefined, { storageFixtureOrigin: storageOrigin });
    const db = live.profile.operator;
    await seedPolicies(db);
    browser = await browserFixture();
    const tutor = await seedAccount(db, 'tutor', 'Gia sư quy trình video tổng hợp', 671);
    const student = await seedAccount(db, 'learner', 'Học viên quy trình video tổng hợp', 672);
    owner = { ...tutor, ...await desktop() };
    learner = { ...student, ...await desktop() };
    owner.headers = await signIn(owner.page, tutor, 'tutor', '/tutor/profile');
    learner.headers = await signIn(learner.page, student, 'learner', '/learner/search');
    admin = await signInStaff(db);
  } finally { restoreWorker?.(); }
}, { timeout: 120_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally {
        storage?.restore();
        for (const [key, value] of appliedCodecSettings || []) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    }
  }
});

const responseFor = (path, method) => response => new URL(response.url()).pathname === path && response.request().method() === method;
const read = (actor, path, headers = {}) => actor.page.request.get(path, { headers: { ...actor.headers, ...headers }, maxRedirects: 0 });
async function write(actor, path, data) {
  const csrf = await read(actor, '/api/auth/csrf/session');
  expect(csrf.status()).toBe(200);
  return actor.page.request.post(path, { data, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken } });
}

const panelFor = page => page.locator('[aria-labelledby="tutor-videos-title"]');

async function playAndSeek(player) {
  await expect.poll(() => player.evaluate(video => video.videoWidth).catch(() => 0)).toBe(32);
  const result = await player.evaluate(async video => {
    video.muted = true;
    await video.play();
    video.pause();
    const seeked = new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }));
    video.currentTime = 1.25;
    await seeked;
    return { seconds: video.duration, currentTime: video.currentTime };
  });
  expect(result.seconds).toBeCloseTo(2);
  expect(result.currentTime).toBeCloseTo(1.25);
}

async function setPublication(page, card, path, published) {
  const requests = [];
  const capture = request => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST') requests.push(request.postDataJSON());
  };
  page.on('request', capture);
  try {
    const reply = page.waitForResponse(responseFor(path, 'POST'));
    await card.getByRole('button', { name: published ? 'Công khai' : 'Ẩn khỏi hồ sơ', exact: true }).evaluate(button => {
      button.click();
      button.click();
    });
    expect((await reply).status()).toBe(200);
    await expect(card.getByText(published ? 'Đang công khai' : 'Đang ẩn', { exact: true })).toBeVisible();
    expect(requests).toEqual([{ operationId: expect.any(String), published }]);
  } finally { page.off('request', capture); }
}

test('TUT-19 TF-MEDIA-01 TF-MEDIA-03 Desktop MOV upload, real transcode, blind review, Owner and Learner seek and withdrawal', { timeout: 110_000 }, async () => {
  const page = owner.page;
  const panel = panelFor(page);
  const student = learner.page;
  const db = live.profile.operator;
  const profile = `/tutors/${owner.tutorId}`;
  const publicVideos = `/api${profile}/videos`;
  await student.goto(profile);
  await expect(student.getByText('Chưa có video giới thiệu.', { exact: true })).toBeVisible();
  await expect(panel.getByText('0/10 video', { exact: true })).toBeVisible();
  await panel.getByLabel('Tiêu đề video (không bắt buộc)').fill(title);
  const input = panel.getByLabel('Tải video lên', { exact: true });
  const created = page.waitForResponse(responseFor(intents, 'POST'));
  await input.setInputFiles({ name: fileName, mimeType: 'video/quicktime', buffer: source });
  const receipt = await created;
  expect(receipt.status()).toBe(201);
  const { id } = await receipt.json();
  publishedId = id;
  const confirm = `${videos}/${id}/confirm`;
  const publish = `${videos}/${id}/publication`;
  const processing = () => db.query(`SELECT state,operation_id,raw_key,canonical_key,attempts FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1`, [id]);
  await expect.poll(async () => (await processing()).rows[0]?.state).toBe('queued');
  await page.reload();
  const card = panel.getByRole('listitem').filter({ hasText: title });
  const [queued] = (await processing()).rows;
  expect(worker).toBeTruthy();
  try {
    await expect(card.getByText('Đang chuyển mã sang MP4/WebM…', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Xem video', exact: true })).toHaveCount(0);
    const unavailable = await read(owner, `${videos}/${id}/access`);
    expect(unavailable.status()).toBe(503);
    expect(await unavailable.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect((await write(owner, publish, { operationId: randomUUID(), published: true })).status()).toBe(404);
  } finally {
    await worker.tick();
  }
  const [job] = (await processing()).rows;
  expect(job).toMatchObject({ state: 'succeeded', operation_id: queued.operation_id, attempts: 1 });
  expect(job.canonical_key).not.toBe(job.raw_key);
  const confirmed = await write(owner, confirm, { operationId: job.operation_id });
  expect(confirmed.status()).toBe(200);
  expect(await confirmed.json()).toMatchObject({ id, status: 'pending_review', mimeType: 'video/mp4', published: false, durationSeconds: 2 });
  const canonical = storage.objects.get(job.canonical_key);
  expect(canonical?.mimeType).toBe('video/mp4');
  expect(hash(canonical.bytes)).not.toBe(hash(source));
  expect(storage.objects.has(job.raw_key)).toBe(false);
  const { rows } = await db.query(`SELECT sha256,mime_type,size_bytes::int,source_sha256,source_mime_type,source_size_bytes::int,transcoded
    FROM tnm_private.tutor_videos WHERE id=$1`, [id]);
  expect(rows).toEqual([{ sha256: hash(canonical.bytes), mime_type: 'video/mp4', size_bytes: canonical.bytes.length,
    source_sha256: hash(source), source_mime_type: 'video/quicktime', source_size_bytes: source.length, transcoded: true }]);
  await page.reload();
  await expect(card.getByText('Chờ Admin xét duyệt', { exact: true })).toBeVisible();
  expect((await write(owner, publish, { operationId: randomUUID(), published: true })).status()).toBe(409);
  const access = `${publicVideos}/${id}/access`;
  expect((await read(learner, access, { Range: 'bytes=0-' })).status()).toBe(404);
  await card.getByRole('button', { name: 'Xem video', exact: true }).click();
  await playAndSeek(card.locator('video'));

  await admin.page.goto('/admin/tutors');
  await admin.page.getByRole('tab', { name: 'Hàng chờ video (Blind)' }).click();
  const queue = admin.page.getByRole('region', { name: 'Hàng chờ duyệt video ẩn danh' });
  const claimed = admin.page.waitForResponse(responseFor(`${reviews}/claim-next`, 'POST'));
  const reviewed = admin.page.waitForResponse(response => {
    const path = new URL(response.url()).pathname;
    return path.startsWith(`${reviews}/`) && path.endsWith('/access');
  });
  void reviewed.catch(() => {});
  await queue.getByRole('button', { name: 'Nhận hồ sơ tiếp theo' }).click();
  const claimedReceipt = await claimed;
  expect(claimedReceipt.status()).toBe(200);
  const { taskId, video, ...assignment } = await claimedReceipt.json();
  expect({ id: video?.id, type: video?.mimeType }).toEqual({ id, type: 'video/mp4' });
  expect(Object.keys(assignment)).not.toContain('tutorId');
  expect(Object.keys(video)).not.toContain('storageKey');
  expect((await reviewed).status(), 'Admin reads blind video through the same account-scoped session').toBe(206);
  await playAndSeek(queue.locator('video'));
  await queue.getByRole('textbox', { name: /Lý do quyết định/ }).fill('Video tổng hợp đạt yêu cầu hiển thị.');
  await queue.getByRole('checkbox', { name: /Tôi xác nhận đã xem toàn bộ/ }).check();
  const decision = admin.page.waitForResponse(responseFor(`${reviews}/${taskId}/decide`, 'POST'));
  await queue.getByRole('button', { name: 'Xác nhận chấp nhận nội dung' }).click();
  expect((await decision).status()).toBe(200);
  await page.reload();
  await expect(card.getByText('Đã duyệt nội dung', { exact: true })).toBeVisible();
  await expect(card.getByText('Đang ẩn', { exact: true })).toBeVisible();
  expect((await read(learner, access, { Range: 'bytes=0-' })).status()).toBe(404);
  await setPublication(page, card, publish, true);

  await student.reload();
  const visible = student.getByRole('listitem').filter({ hasText: title });
  await expect(visible).toBeVisible();
  await visible.getByRole('button', { name: 'Xem video', exact: true }).click();
  await playAndSeek(visible.locator('video'));
  const ranged = await read(learner, access, { Range: 'bytes=17-64' });
  expect(ranged.status()).toBe(206);
  expect(ranged.headers()).toMatchObject({ 'accept-ranges': 'bytes', 'content-range': `bytes 17-64/${canonical.bytes.length}`,
    'content-type': 'video/mp4', 'cache-control': 'private, no-store' });
  expect(await ranged.body()).toEqual(canonical.bytes.subarray(17, 65));
  expect((await originalFetch(new URL(access, live.origin), { headers: { Range: 'bytes=0-' } })).status).toBe(401);

  await setPublication(page, card, publish, false);
  await student.reload();
  await expect(student.getByText('Chưa có video giới thiệu.', { exact: true })).toBeVisible();
  await expect(student.locator('video')).toHaveCount(0);
  expect((await read(learner, access, { Range: 'bytes=17-64' })).status()).toBe(404);
  expect((await read(owner, `${videos}/${id}/access`, { Range: 'bytes=17-64' })).status()).toBe(206);
});

test('TUT-19 TF-MEDIA-02 TF-MEDIA-03 Desktop rejects oversized and invalid video and enforces the ten-video cap', { timeout: 75_000 }, async () => {
  const db = live.profile.operator;
  const valid = { operationId: randomUUID(), fileName, mimeType: 'video/quicktime', sizeBytes: source.length };
  expect((await write(owner, intents, { ...valid, sizeBytes: 50_000_001 })).status()).toBe(400);
  expect((await write(owner, intents, { ...valid, mimeType: 'text/plain' })).status()).toBe(400);
  const panel = panelFor(owner.page);
  await panel.getByLabel('Tải video lên', { exact: true }).setInputFiles({ name: 'van-ban.txt', mimeType: 'text/plain', buffer: Buffer.from('Tổng hợp') });
  await expect(panel.getByText(/Chỉ nhận MP4, WebM hoặc MOV/)).toBeVisible();
  const rejected = [['Sai định dạng tổng hợp', Buffer.from('Đây là văn bản tổng hợp, không phải video')], ['Video quá năm phút tổng hợp', longSource]];
  for (const [name, bytes] of rejected) {
    const intent = await write(owner, intents, { ...valid, operationId: randomUUID(), title: name, sizeBytes: bytes.length });
    expect(intent.status()).toBe(201);
    const { id, upload } = await intent.json();
    expect(storage.put(upload.url, valid.mimeType, bytes)).toBe(true);
    const confirmed = write(owner, `${videos}/${id}/confirm`, { operationId: randomUUID() });
    void confirmed.catch(() => {});
    await expect.poll(async () => (await db.query(`SELECT state FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1`, [id])).rows[0]?.state).toBe('queued');
    await expect.poll(async () => {
      await worker.tick();
      return (await db.query(`SELECT state,error_code FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1`, [id])).rows[0];
    }, { timeout: 12_000 }).toEqual({ state: 'dead', error_code: 'VIDEO_CONTENT_INVALID' });
    const response = await confirmed;
    expect(response.status()).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'VIDEO_CONTENT_INVALID' });
    expect((await db.query('SELECT state,sha256 FROM tnm_private.tutor_videos WHERE id=$1', [id])).rows).toEqual([{ state: 'pending_upload', sha256: null }]);
    expect((await db.query(`SELECT count(*)::int AS count FROM tnm_private.tutor_media_reviews WHERE asset_id=$1`, [id])).rows[0].count).toBe(0);
    expect((await read(owner, `${videos}/${id}/access`)).status()).toBe(404);
  }
  const seededCount = (await db.query('SELECT count(*)::int AS count FROM tnm_private.tutor_videos WHERE tutor_id=$1', [owner.tutorId])).rows[0].count;
  expect(seededCount).toBe(publishedId ? 3 : 2);
  for (let number = seededCount + 1; number < 10; number++) {
    const pending = await write(owner, intents, { ...valid, operationId: randomUUID(), title: `Tệp chưa tải số ${number}` });
    expect(pending.status()).toBe(201);
  }
  const interrupted = await owner.context.newPage();
  await interrupted.goto('/tutor/profile');
  const interruptedPanel = panelFor(interrupted);
  await interruptedPanel.getByLabel('Tiêu đề video (không bắt buộc)').fill('Tệp chưa tải số 10');
  let release;
  const closedTab = new Promise(resolve => { release = resolve; });
  let attemptedPut = false;
  await interrupted.route(`**${signedPath}**`, async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    attemptedPut = true;
    await closedTab;
  });
  const incomplete = interrupted.waitForResponse(responseFor(intents, 'POST'));
  let orphan;
  try {
    await interruptedPanel.getByLabel('Tải video lên', { exact: true }).setInputFiles({ name: fileName, mimeType: valid.mimeType, buffer: source });
    const pending = await incomplete;
    expect(pending.status()).toBe(201);
    orphan = (await pending.json()).id;
    await expect.poll(() => attemptedPut).toBe(true);
  } finally {
    await interrupted.close();
    release();
  }
  expect((await write(owner, intents, { ...valid, operationId: randomUUID() })).status()).toBe(409);
  await owner.page.reload();
  await expect(panel.getByText('10/10 video', { exact: true })).toBeVisible();
  const orphanCard = panel.getByRole('listitem').filter({ hasText: 'Tệp chưa tải số 10' });
  await expect(orphanCard.getByText('Chưa tải xong', { exact: true })).toBeVisible();
  await expect(orphanCard.getByRole('button', { name: 'Xem video', exact: true })).toHaveCount(0);
  await expect(orphanCard.getByRole('button', { name: 'Công khai', exact: true })).toHaveCount(0);
  const missing = await write(owner, `${videos}/${orphan}/confirm`, { operationId: randomUUID() });
  expect(missing.status()).toBe(409);
  expect(await missing.json()).toMatchObject({ code: 'VIDEO_OBJECT_MISSING' });
  expect((await db.query('SELECT count(*)::int AS count FROM tnm_private.tutor_video_processing_jobs WHERE video_id=$1', [orphan])).rows[0].count).toBe(0);
});

test('TF-MEDIA-04 Tutor, blind Admin and Learner view valid PNG/JPEG/PDF with distinct authenticity and content labels', { timeout: 100_000 }, async () => {
  const documents = '/api/tutors/me/documents';
  const reviewBase = '/api/admin/tutor-credentials/reviews';
  const profile = `/tutors/${owner.tutorId}`;
  const tutorPanel = owner.page.getByRole('region', { name: 'Bằng cấp & chứng chỉ' });
  const queue = admin.page.getByRole('region', { name: 'Hàng chờ duyệt chứng chỉ ẩn danh' });
  const sharp = requireApi('sharp');
  const { PDFDocument, rgb } = requireApi('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage([140, 90]).drawRectangle({ x: 10, y: 10, width: 40, height: 40, color: rgb(0.1, 0.3, 0.7) });
  const image = { create: { width: 4, height: 4, channels: 3, background: '#325783' } };
  const files = [
    ['pdf', 'application/pdf', Buffer.from(await pdf.save())],
    ['png', 'image/png', await sharp(image).png().toBuffer()],
    ['jpg', 'image/jpeg', await sharp(image).jpeg().toBuffer()],
  ];
  const preview = async (page, mimeType, name) => {
    const dialog = page.getByRole('dialog', { name });
    if (mimeType === 'application/pdf') {
      await expect(dialog.frameLocator('iframe').getByRole('status')).toHaveText('Trang 1 / 1');
    } else {
      await expect.poll(() => dialog.getByRole('img').evaluate(image => image.naturalWidth).catch(() => 0)).toBe(4);
    }
    await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  };
  await admin.page.goto('/admin/tutors');
  await learner.page.goto(profile);
  for (const [extension, mimeType, bytes] of files) {
    const fileName = `van-bang-tong-hop.${extension}`;
    const issuer = `Đơn vị tổng hợp ${extension.toUpperCase()}`;
    const intent = await write(owner, `${documents}/upload-intents`, { operationId: randomUUID(), documentType: 'certificate',
      fileName, mimeType, sizeBytes: bytes.length, issuer });
    expect(intent.status()).toBe(201);
    const { id, upload } = await intent.json();
    expect(storage.credentials.put(upload.url, mimeType, bytes)).toBe(true);
    const confirmed = await write(owner, `${documents}/${id}/confirm`, { operationId: randomUUID() });
    expect(confirmed.status()).toBe(200);
    await owner.page.reload();
    const card = tutorPanel.getByRole('listitem').filter({ hasText: fileName });
    await card.getByRole('button', { name: 'Xem', exact: true }).click();
    await preview(owner.page, mimeType, `Xem ${fileName}`);
    if (extension === 'pdf') {
      await admin.page.route(/\/api\/admin\/tutor-credentials\/reviews\/[^/]+\/evidence\?/, route => route.fulfill({
        status: 500, json: { code: 'CREDENTIAL_UNAVAILABLE', requestId: 's2-media-admin-fixture-unavailable' },
      }), { times: 1 });
    }
    const claim = admin.page.waitForResponse(responseFor(`${reviewBase}/claim-next`, 'POST'));
    await queue.getByRole('button', { name: 'Nhận hồ sơ tiếp theo' }).click();
    const claimed = await claim;
    expect(claimed.status()).toBe(200);
    const task = await claimed.json();
    expect(task.document?.id).toBe(id);
    if (extension === 'pdf') {
      await expect(queue.getByRole('alert')).toContainText('s2-media-admin-fixture-unavailable');
      await queue.getByRole('button', { name: 'Tải lại bằng chứng', exact: true }).click();
      await queue.getByRole('button', { name: 'Mở trình xem PDF cách ly', exact: true }).click();
      await preview(admin.page, mimeType, /^Xem chung-chi-/);
    } else {
      await expect.poll(() => queue.getByRole('img').evaluate(image => image.naturalWidth).catch(() => 0)).toBe(4);
    }
    await expect(queue.getByText(/Chưa xác thực/).first()).toBeVisible();
    await queue.getByRole('textbox', { name: /Lý do quyết định/ }).fill('Đã xem tài liệu tổng hợp và duyệt nội dung hiển thị.');
    await queue.getByRole('checkbox', { name: /Tôi xác nhận đã xem toàn bộ/ }).check();
    const decide = admin.page.waitForResponse(responseFor(`${reviewBase}/${task.taskId}/decide`, 'POST'));
    await queue.getByRole('button', { name: 'Xác nhận chấp nhận nội dung' }).click();
    expect((await decide).status()).toBe(200);
    await owner.page.reload();
    await expect(card.getByText('Đã duyệt hiển thị', { exact: true })).toBeVisible();
    await expect(card.getByText('Chưa xác thực đơn vị cấp', { exact: true })).toBeVisible();
    const publish = `${documents}/${id}/publication`;
    const published = owner.page.waitForResponse(responseFor(publish, 'POST'));
    await card.getByRole('button', { name: 'Công khai', exact: true }).click();
    expect((await published).status()).toBe(200);
    await learner.page.reload();
    const learnerCard = learner.page.getByRole('listitem').filter({ hasText: issuer });
    await expect(learnerCard.getByText('Nội dung đã duyệt', { exact: true })).toBeVisible();
    await expect(learnerCard.getByText('Chưa xác minh tính xác thực', { exact: true })).toBeVisible();
    await learnerCard.getByRole('button', { name: 'Xem chứng chỉ', exact: true }).click();
    await preview(learner.page, mimeType, 'Xem chứng chỉ');
  }
  await expect(queue.getByText(/authenticityStatus|contentModerationStatus|\bunverified\b/)).toHaveCount(0);
});
