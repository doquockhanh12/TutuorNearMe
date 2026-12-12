import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { hash, seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const documents = '/api/tutors/me/documents';
const videos = '/api/tutors/me/videos';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');
// A locally encoded 32×32 VP8 video, matching the E03 fixture.
const webm = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZ0DgFUmpZpsq17GDD0JATYCHRml4dHVyZVdBh0ZpeHR1cmUWVK5rm66Z14EBc8WBAYOBAYaFVl9WUDjghrCBILqBIB9DtnVAmueBAKPDgQAAgBADAJ0BKiAAIAAABwiFhYiZhIgBJBAOwD+AP6AgurWm7AD++sQ///7XYuA3A/+12v//3+vzp453/v6eLjdjgKOagQBkANEBAAAQCSAAwADyv6BgAHzA/v+j3gCjtIEAyADxAQAAEAkgAMABUr+gYAWuYAD+/4Dln//9zoSzY0Wv/3Oh//+UpCpEFSTpQ2ZAXwA=', 'base64');
const etag = '"s2-private-video-fixture"';
const title = 'Video tổng hợp riêng tư';
const fileName = 'chung-chi-tong-hop.png';
const nativeFetch = globalThis.fetch;
const objects = new Map();
const contexts = [];
let browser, live, owner, guestTutor, learner, documentId, videoId;

async function session(account, role) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/profile' : '/learner/search');
  return { page, headers };
}

before(async () => {
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Private S2 media fixture denied outbound request');
    if (url.pathname.startsWith('/storage/v1/bucket/')) return Response.json({ id: url.pathname.split('/').at(-1), public: false });
    if (!url.pathname.startsWith('/storage/v1/object/')) return nativeFetch(input, options);
    const object = objects.get(url.pathname);
    if (!object) return new Response(null, { status: 404 });
    const headers = { 'Content-Type': object.type, 'Content-Length': String(object.bytes.length) };
    if (object.type === 'image/png') return new Response(object.bytes, { headers });
    expect(new Headers(options.headers).get('Range')).toBe(`bytes=0-${object.bytes.length - 1}`);
    expect(new Headers(options.headers).get('If-Match')).toBe(etag);
    return new Response(object.bytes, { status: 206, headers: {
      ...headers, 'Content-Range': `bytes 0-${object.bytes.length - 1}/${object.bytes.length}`, ETag: etag,
    } });
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  const tutor = await seedAccount(db, 'tutor', 'Gia sư sở hữu tài liệu tổng hợp', 561);
  const other = await seedAccount(db, 'tutor', 'Gia sư thứ hai tổng hợp', 562);
  const student = await seedAccount(db, 'learner', 'Học viên kiểm tra quyền tổng hợp', 563);
  documentId = randomUUID();
  videoId = randomUUID();
  const documentKey = `${tutor.tutorId}/${documentId}`;
  const videoKey = `${tutor.tutorId}/${videoId}`;
  objects.set(`/storage/v1/object/tutor-credentials-private/${documentKey}`, { bytes: png, type: 'image/png' });
  objects.set(`/storage/v1/object/tutor-videos-private/${videoKey}`, { bytes: webm, type: 'video/webm' });
  await db.query(`INSERT INTO tnm_private.tutor_credential_uploads
    (id,tutor_id,operation_id,document_type,file_name,claimed_mime,claimed_size,storage_key,state)
    VALUES ($1,$2,gen_random_uuid(),'certificate',$3,'image/png',$4,$5,'confirmed')`, [documentId, tutor.tutorId, fileName, png.length, documentKey]);
  await db.query(`INSERT INTO public.tutor_verification_documents(id,tutor_id,document_type,storage_key,issuer,status,mime_type,size_bytes,sha256)
    VALUES ($1,$2,'certificate',$3,'Đơn vị tổng hợp','pending','image/png',$4,$5)`, [documentId, tutor.tutorId, documentKey, png.length, hash(png)]);
  await db.query(`INSERT INTO tnm_private.tutor_videos(id,tutor_id,file_name,title,mime_type,size_bytes,sha256,duration_seconds,storage_key,storage_etag,state)
    VALUES ($1,$2,'video-tong-hop.webm',$3,'video/webm',$4,$5,0.3,$6,$7,'approved')`, [videoId, tutor.tutorId, title, webm.length, hash(webm), videoKey, etag]);
  await db.query(`INSERT INTO tnm_private.tutor_media_reviews(kind,asset_id,tutor_id,automatic_status,content_status,published)
    VALUES ('credential',$1,$3,'passed','approved',false),('video',$2,$3,'passed','approved',false)`, [documentId, videoId, tutor.tutorId]);
  browser = await browserFixture();
  [owner, guestTutor, learner] = await Promise.all([session(tutor, 'tutor'), session(other, 'tutor'), session(student, 'learner')]);
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});

const read = (actor, path, headers = {}) => actor.page.request.get(path, { headers: { ...actor.headers, ...headers }, maxRedirects: 0 });
const pathOf = response => new URL(response.url()).pathname;

test('API-130/131/132/137/138 real API lists only owned media and denies access across accounts', { timeout: 35000 }, async () => {
  for (const [base, id] of [[documents, documentId], [videos, videoId]]) {
    const list = await read(owner, `${base}?page=1&limit=20`);
    expect(list.status()).toBe(200);
    const result = await list.json();
    expect(result.data.map(row => row.id)).toEqual([id]);
    expect(result.meta).toMatchObject({ page: 1, limit: 20, hasMore: false });
    expect(JSON.stringify(result)).not.toMatch(/storageKey|storage_key/);
    expect((await (await read(guestTutor, base)).json()).data).toEqual([]);
    expect((await read(owner, `${base}?page=0&limit=20`)).status()).toBe(400);
    expect((await read(owner, `${base}?page=1&limit=51`)).status()).toBe(400);
    expect((await read(learner, base)).status()).toBe(403);
    expect((await nativeFetch(new URL(base, live.origin))).status).toBe(401);
  }
  for (const [base, id, suffix] of [[documents, documentId, 'access'], [documents, documentId, 'content'], [videos, videoId, 'access']]) {
    const path = `${base}/${id}/${suffix}`;
    expect((await read(guestTutor, path)).status()).toBe(404);
    expect((await read(owner, `${base}/${randomUUID()}/${suffix}`)).status()).toBe(404);
    expect((await read(learner, path)).status()).toBe(403);
    expect((await nativeFetch(new URL(path, live.origin))).status).toBe(401);
  }
  const docPath = `${documents}/${documentId}`;
  const grant = await read(owner, `${docPath}/access`);
  expect(grant.status()).toBe(200);
  expect(await grant.json()).toEqual({ id: documentId, url: `${docPath}/content`, expiresIn: 60 });
  const content = await read(owner, `${docPath}/content`);
  expect(content.status()).toBe(200);
  expect(content.headers()).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  expect(hash(await content.body())).toBe(hash(png));
  const video = await read(owner, `${videos}/${videoId}/access`, { Range: 'bytes=0-' });
  expect(video.status()).toBe(206);
  expect(video.headers()).toMatchObject({ 'content-type': 'video/webm', 'content-range': `bytes 0-${webm.length - 1}/${webm.length}`, 'cache-control': 'private, no-store' });
  expect(video.headers().location).toBeUndefined();
  expect(hash(await video.body())).toBe(hash(webm));
});

test('API-131/132/138 Tutor desktop opens the private credential and decodes the private video', { timeout: 25000 }, async () => {
  const { page } = owner;
  const docPath = `${documents}/${documentId}`;
  const document = page.getByRole('listitem').filter({ hasText: fileName });
  const grantResponse = page.waitForResponse(response => pathOf(response) === `${docPath}/access`);
  const previewResponse = page.waitForResponse(response => pathOf(response) === `${docPath}/content`);
  await document.getByRole('button', { name: 'Xem', exact: true }).click();
  expect((await grantResponse).status()).toBe(200);
  expect((await previewResponse).status()).toBe(200);
  const dialog = page.getByRole('dialog', { name: `Xem ${fileName}` });
  await expect(dialog.getByRole('img')).toBeVisible();
  await dialog.getByRole('button', { name: 'Đóng' }).click();
  const card = page.getByRole('listitem').filter({ hasText: title });
  const rangeResponse = page.waitForResponse(response => pathOf(response) === `${videos}/${videoId}/access`);
  await card.getByRole('button', { name: 'Xem video', exact: true }).click();
  expect((await rangeResponse).status()).toBe(206);
  await expect.poll(() => card.locator('video[controls]').evaluate(video => video.videoWidth)).toBe(32);
});

test('API-130/137 Tutor desktop distinguishes a list error from an empty list and retries', { timeout: 25000 }, async () => {
  const { page } = owner;
  const documentError = 's2-tutor-document-list';
  const videoError = 's2-tutor-video-list';
  for (const [base, requestId] of [[documents, documentError], [videos, videoError]]) {
    await page.route(`**${base}?*`, route => route.fulfill({ status: 503, json: { requestId } }), { times: 1 });
  }
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: documentError })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: videoError })).toBeVisible();
  await expect(page.getByText('Chưa có tài liệu hiện hành trên trang này.', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Chưa có video giới thiệu nào/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await page.getByRole('button', { name: 'Làm mới video', exact: true }).click();
  await expect(page.getByText(fileName, { exact: true })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /^.*s2-tutor-/ })).toHaveCount(0);
});

async function writer(actor) {
  const response = await read(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  const headers = { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken };
  return (path, data) => actor.page.request.post(path, { headers, data });
}

test('API-286/293 publication guards, same-role ownership, state and retries persist one effect', { timeout: 45000 }, async () => {
  const db = live.profile.operator;
  const post = await writer(owner);
  const otherPost = await writer(guestTutor);
  const learnerPost = await writer(learner);
  for (const [base, id] of [[documents, documentId], [videos, videoId]]) {
    const path = `${base}/${id}/publication`;
    const state = async () => (await db.query('SELECT published FROM tnm_private.tutor_media_reviews WHERE asset_id=$1', [id])).rows[0].published;
    const valid = { operationId: randomUUID(), published: true };
    expect((await nativeFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
    expect((await owner.page.request.post(path, { headers: { ...owner.headers, Origin: live.origin }, data: valid })).status()).toBe(403);
    expect((await learnerPost(path, valid)).status()).toBe(403);
    expect((await otherPost(path, valid)).status()).toBe(404);
    for (const bad of [{ operationId: 'invalid' }, { published: 'true' }, { ownerId: randomUUID() }]) {
      const response = await post(path, { ...valid, ...bad });
      expect(response.status(), `${base} ${Object.keys(bad)} ${(await response.json()).code}`).toBe(400);
    }
    expect(await state()).toBe(false);
    await db.query("UPDATE tnm_private.tutor_media_reviews SET content_status='pending_review' WHERE asset_id=$1", [id]);
    try {
      expect((await post(path, valid)).status()).toBe(409);
      await owner.page.reload();
      const card = owner.page.getByRole('listitem').filter({ hasText: id === documentId ? fileName : title });
      await expect(card.getByText('Đang ẩn', { exact: true })).toBeVisible();
      await expect(card.getByRole('button', { name: 'Công khai', exact: true })).toHaveCount(0);
    } finally {
      await db.query("UPDATE tnm_private.tutor_media_reviews SET content_status='approved' WHERE asset_id=$1", [id]);
    }
    expect(await state()).toBe(false);
    const race = (await Promise.all([post(path, valid), post(path, valid)])).map(response => response.status());
    expect(race).toContain(200);
    expect(race.every(status => status === 200 || status === 409)).toBe(true);
    const replay = await post(path, valid);
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id, published: true });
    expect((await post(path, { ...valid, published: false })).status()).toBe(409);
    expect(await state()).toBe(true);
    expect((await db.query('SELECT count(*)::int AS count FROM tnm_private.tutor_media_operations WHERE operation_id=$1', [valid.operationId])).rows[0].count).toBe(1);
    expect((await post(path, { operationId: randomUUID(), published: false })).status()).toBe(200);
    expect(await state()).toBe(false);
  }
});

test('API-286/293 TUT-16 LRN-08 Tutor desktop retries publishing and Learner loses access after withdrawal', { timeout: 45000 }, async () => {
  const ownerId = owner.headers['X-Account-Id'];
  const { rows: [{ id: tutorId }] } = await live.profile.operator.query('SELECT id FROM public.tutor_profiles WHERE user_id=$1', [ownerId]);
  const publicProfile = `/tutors/${tutorId}`;
  const publicApi = `/api/tutors/${tutorId}`;
  const teacher = owner.page;
  const student = learner.page;
  await teacher.reload();
  await student.goto(publicProfile);
  await expect(student.getByText('Chưa có chứng chỉ đã công bố.', { exact: true })).toBeVisible();
  await expect(student.getByText('Chưa có video giới thiệu.', { exact: true })).toBeVisible();
  const slots = [[documents, documentId, fileName, 's2-credential-publication'], [videos, videoId, title, 's2-video-publication']];
  for (const [base, id, text, requestId] of slots) {
    const path = `${base}/${id}/publication`;
    const card = teacher.getByRole('listitem').filter({ hasText: text });
    const publish = card.getByRole('button', { name: 'Công khai', exact: true });
    const attempts = [];
    const watch = request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === path) attempts.push(request.postDataJSON());
    };
    teacher.on('request', watch);
    try {
      await teacher.route(`**${path}`, route => route.fulfill({ status: 503, json: { requestId } }), { times: 1 });
      await publish.click();
      await expect(teacher.getByRole('alert').filter({ hasText: requestId })).toBeVisible();
      await expect(card.getByText('Đang ẩn', { exact: true })).toBeVisible();
      const success = teacher.waitForResponse(response => pathOf(response) === path && response.status() === 200);
      await publish.click();
      await success;
      expect(attempts).toHaveLength(2);
      expect(attempts[0]).toEqual(attempts[1]);
      expect(attempts[1]).toMatchObject({ published: true, operationId: expect.any(String) });
      await expect(card.getByText('Đang công khai', { exact: true })).toBeVisible();
    } finally { teacher.off('request', watch); }
  }
  await teacher.reload();
  await student.reload();
  await expect(student.getByText('Đơn vị tổng hợp', { exact: true })).toBeVisible();
  await expect(student.getByText('Nội dung đã duyệt', { exact: true })).toBeVisible();
  await expect(student.getByText('Chưa xác minh tính xác thực', { exact: true })).toBeVisible();
  await expect(student.getByText(title, { exact: true })).toBeVisible();
  const publishedDocument = `${publicApi}/documents/${documentId}/content`;
  const publishedVideo = `${publicApi}/videos/${videoId}/access`;
  expect((await read(learner, publishedDocument)).status()).toBe(200);
  expect((await read(learner, publishedVideo, { Range: 'bytes=0-' })).status()).toBe(206);
  for (const [base, id, text] of slots) {
    const withdrawal = teacher.waitForResponse(response => pathOf(response) === `${base}/${id}/publication` && response.status() === 200);
    await teacher.getByRole('listitem').filter({ hasText: text }).getByRole('button', { name: 'Ẩn khỏi hồ sơ', exact: true }).click();
    await withdrawal;
  }
  await student.reload();
  await expect(student.getByText('Chưa có chứng chỉ đã công bố.', { exact: true })).toBeVisible();
  await expect(student.getByText('Chưa có video giới thiệu.', { exact: true })).toBeVisible();
  expect((await read(learner, publishedDocument)).status()).toBe(404);
  expect((await read(learner, publishedVideo, { Range: 'bytes=0-' })).status()).toBe(404);
});
