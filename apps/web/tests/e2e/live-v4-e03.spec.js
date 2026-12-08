import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';
import { hash, seedAccount, seedPolicies, signIn } from '../v4/s2-live/marketplace-fixture.mjs';

const title = 'Đại số E03 đã công bố';
const subjectName = 'Toán E03 tổng hợp';
const levelName = 'Cấp học E03 tổng hợp';
const videoTitle = 'Video E03 đã công bố';
const issuer = 'Đơn vị E03 tổng hợp';
const privateAddress = 'Địa chỉ riêng trong fixture E03';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDYsAAAAASUVORK5CYII=', 'base64');
const webm = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZ0DgFUmpZpsq17GDD0JATYCHRml4dHVyZVdBh0ZpeHR1cmUWVK5rm66Z14EBc8WBAYOBAYaFVl9WUDjghrCBILqBIB9DtnVAmueBAKPDgQAAgBADAJ0BKiAAIAAABwiFhYiZhIgBJBAOwD+AP6AgurWm7AD++sQ///7XYuA3A/+12v//3+vzp453/v6eLjdjgKOagQBkANEBAAAQCSAAwADyv6BgAHzA/v+j3gCjtIEAyADxAQAAEAkgAMABUr+gYAWuYAD+/4Dln//9zoSzY0Wv/3Oh//+UpCpEFSTpQ2ZAXwA=', 'base64');
const objectEtag = '"s2-e03-video-sealed"';

async function seedAddress(db, account, latitude) {
  const { rows: [address] } = await db.query(`INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude)
    VALUES ($1,$2,$3,106.7) RETURNING id`, [account.id, privateAddress, latitude]);
  if (account.tutorId) await db.query('UPDATE public.tutor_profiles SET base_address_id=$1 WHERE id=$2', [address.id, account.tutorId]);
  else await db.query('UPDATE public.users SET default_address_id=$1 WHERE id=$2', [address.id, account.id]);
  return address.id;
}

async function seedOffering(db, tutorId, discipline, level, { name, fee = '180000', status = 'active' }) {
  const id = randomUUID();
  const slot = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES ($1,$2,$3,$4,'Mô tả gói học tổng hợp E03',45,$5)`, [id, tutorId, discipline, name, status]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,$2)', [id, fee]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [id, level]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'in_person')", [id]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,$2,1,'18:00','Asia/Ho_Chi_Minh',1)`, [slot, id]);
    await db.query('COMMIT');
    return { id, slot };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function seedMedia(db, tutorId) {
  const document = randomUUID(), video = randomUUID(), hidden = randomUUID();
  const key = id => `${tutorId}/${id}`;
  await db.query(`INSERT INTO tnm_private.tutor_credential_uploads
    (id,tutor_id,operation_id,document_type,file_name,claimed_mime,claimed_size,storage_key,state)
    VALUES ($1,$2,gen_random_uuid(),'certificate','e03.png','image/png',$3,$4,'confirmed')`, [document, tutorId, png.length, key(document)]);
  await db.query(`INSERT INTO public.tutor_verification_documents(id,tutor_id,document_type,storage_key,issuer,status,mime_type,size_bytes,sha256)
    VALUES ($1,$2,'certificate',$3,$4,'pending','image/png',$5,$6)`, [document, tutorId, key(document), issuer, png.length, hash(png)]);
  for (const [id, name] of [[video, videoTitle], [hidden, 'Video E03 chưa công bố']]) {
    await db.query(`INSERT INTO tnm_private.tutor_videos(id,tutor_id,file_name,title,mime_type,size_bytes,sha256,duration_seconds,storage_key,storage_etag,state)
      VALUES ($1,$2,'e03.webm',$3,'video/webm',$4,$5,0.3,$6,$7,'approved')`, [id, tutorId, name, webm.length, hash(webm), key(id), objectEtag]);
  }
  for (const [kind, id, published] of [['credential', document, true], ['video', video, true], ['video', hidden, false]]) {
    await db.query(`INSERT INTO tnm_private.tutor_media_reviews(kind,asset_id,tutor_id,automatic_status,content_status,published)
      VALUES ($1,$2,$3,'passed','approved',$4)`, [kind, id, tutorId, published]);
  }
  return { document, video, hidden, key };
}

function installProviderFixtures() {
  const nativeFetch = globalThis.fetch;
  const oldKey = process.env.HERE_API_KEY;
  process.env.HERE_API_KEY = 's2-here-fixture-only';
  const objects = new Map();
  const matrixCalls = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === 'matrix.router.hereapi.com' && url.pathname === '/v8/matrix') {
      assert.equal(url.searchParams.get('apiKey'), 's2-here-fixture-only');
      const { origins, destinations } = JSON.parse(options.body);
      matrixCalls.push({ origins: origins.length, destinations: destinations.length });
      assert.equal(destinations.length, 1);
      assert.equal(destinations[0].lat, 10.77);
      return Response.json({ matrix: {
        numOrigins: origins.length, numDestinations: destinations.length,
        distances: origins.map(point => point.lat === 10.78 ? 3500 : 6200),
        travelTimes: origins.map(point => point.lat === 10.78 ? 720 : 1320),
      } });
    }
    if (url.hostname !== '127.0.0.1') throw new Error('S2 live fixture denied outbound request');
    if (url.pathname.startsWith('/storage/v1/bucket/')) return Response.json({ id: url.pathname.split('/').at(-1), public: false });
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const object = objects.get(url.pathname);
      if (!object) return new Response(null, { status: 404 });
      const headers = { 'Content-Type': object.type, 'Content-Length': String(object.bytes.length) };
      if (object.type === 'video/webm') {
        assert.equal(new Headers(options.headers).get('Range'), `bytes=0-${object.bytes.length - 1}`);
        assert.equal(new Headers(options.headers).get('If-Match'), objectEtag);
        return new Response(object.bytes, { status: 206, headers: {
          ...headers, 'Content-Range': `bytes 0-${object.bytes.length - 1}/${object.bytes.length}`, ETag: objectEtag,
        } });
      }
      return new Response(object.bytes, { headers });
    }
    return nativeFetch(input, options);
  };
  return { objects, matrixCalls, restore() {
    globalThis.fetch = nativeFetch;
    if (oldKey === undefined) delete process.env.HERE_API_KEY;
    else process.env.HERE_API_KEY = oldKey;
  } };
}

test('TE-E03-02 desktop filters by discipline, price and HERE radius, displays published media and uses creator tuition', async ({ browser }) => {
  const fixtures = installProviderFixtures();
  let live, context;
  try {
    live = await startLiveBackend(startPortableAuthProfile);
    const db = live.profile.operator;
    await seedPolicies(db);
    const learner = await seedAccount(db, 'learner', 'Người học E03 tổng hợp', 311);
    const near = await seedAccount(db, 'tutor', 'Gia sư gần E03', 312);
    const far = await seedAccount(db, 'tutor', 'Gia sư xa E03', 313);
    const addressId = await seedAddress(db, learner, 10.77);
    await seedAddress(db, near, 10.78);
    await seedAddress(db, far, 10.79);
    const { rows: [{ id: discipline }] } = await db.query("INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-e03-math','academic') RETURNING id", [subjectName]);
    const { rows: [{ id: level }] } = await db.query("INSERT INTO public.education_levels(name,code) VALUES ($1,'S2_E03_LEVEL') RETURNING id", [levelName]);
    const selected = await seedOffering(db, near.tutorId, discipline, level, { name: title });
    const draft = await seedOffering(db, near.tutorId, discipline, level, { name: 'Đại số E03 bản nháp', status: 'draft' });
    await seedOffering(db, near.tutorId, discipline, level, { name: 'Đại số E03 giá cao', fee: '310000' });
    await seedOffering(db, far.tutorId, discipline, level, { name: 'Đại số E03 vượt bán kính' });
    const media = await seedMedia(db, near.tutorId);
    fixtures.objects.set('/storage/v1/object/tutor-credentials-private/' + media.key(media.document), { type: 'image/png', bytes: png });
    fixtures.objects.set('/storage/v1/object/tutor-videos-private/' + media.key(media.video), { type: 'video/webm', bytes: webm });

    context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const pageErrors = [], apiCalls = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', request => apiCalls.push(new URL(request.url()).pathname));
    await page.goto('/learner');
    await expect(page.getByRole('option', { name: subjectName })).toHaveCount(1);
    const profilePath = `/api/tutors/${near.tutorId}`;
    expect((await page.request.get(profilePath)).status()).toBe(401);
    const headers = await signIn(page, learner, 'learner');
    const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
    await search.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('Tại nhà');
    await search.getByRole('combobox', { name: 'Bán kính', exact: true }).selectOption('5');
    await search.getByLabel(/Học phí/).fill('200000');
    await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
    await filters.getByRole('checkbox', { name: subjectName }).check();
    await filters.getByRole('checkbox', { name: levelName }).check();
    await filters.getByRole('button', { name: 'Đóng bộ lọc' }).last().click();
    const searchReply = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/tutors');
    await search.getByRole('button', { name: 'Tìm gia sư' }).click();
    const result = await searchReply;
    expect(result.status()).toBe(200);
    const searchData = await result.json();
    expect(searchData.data).toHaveLength(1);
    expect(searchData.data[0]).toMatchObject({ offeringId: selected.id, distanceKm: 3.5, travelMinutes: 12, distanceStatus: 'available' });
    expect(JSON.stringify(searchData)).not.toMatch(/latitude|longitude|address_line|base_address_id|school_id/);
    expect(JSON.stringify(searchData)).not.toContain(privateAddress);
    expect(fixtures.matrixCalls).toEqual([{ origins: 2, destinations: 1 }]);
    const card = page.locator('.tutor-card').filter({ hasText: title });
    await expect(card.getByText('3,5 km · khoảng 12 phút')).toBeVisible();
    const savedPath = `/api/users/me/saved-offerings/${selected.id}`;
    const saveAck = page.waitForResponse(reply => new URL(reply.url()).pathname === savedPath && reply.request().method() === 'PUT');
    await card.getByRole('button', { name: `Lưu ${title}` }).click();
    expect((await saveAck).status()).toBe(204);
    await expect(card.getByRole('button', { name: `Bỏ lưu ${title}` })).toHaveAttribute('aria-pressed', 'true');
    await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    await expect(page).toHaveURL(url => url.pathname === `/tutors/${near.tutorId}` && url.searchParams.get('offering') === selected.id);
    await expect(page.getByRole('button', { name: 'Đã lưu lớp học' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(issuer)).toBeVisible();
    await expect(page.getByText('Chưa xác minh tính xác thực')).toBeVisible();
    await expect(page.getByText(videoTitle)).toBeVisible();
    await expect(page.getByText('Video E03 chưa công bố')).toHaveCount(0);
    const documentReply = page.waitForResponse(reply => new URL(reply.url()).pathname.endsWith(`/documents/${media.document}/content`));
    await page.getByRole('button', { name: 'Xem chứng chỉ' }).click();
    expect((await documentReply).status()).toBe(200);
    const preview = page.getByRole('dialog', { name: /Xem chứng chỉ/i });
    await expect(preview.getByRole('img')).toBeVisible();
    await preview.getByRole('button', { name: 'Đóng' }).click();
    const videoReply = page.waitForResponse(reply => new URL(reply.url()).pathname.endsWith(`/videos/${media.video}/access`));
    await page.getByRole('button', { name: 'Xem video', exact: true }).click();
    expect((await videoReply).status()).toBe(206);
    await expect.poll(() => page.locator('video[controls]').evaluate(video => video.videoWidth)).toBe(32);
    expect((await page.request.get(`${profilePath}/videos/${media.hidden}/access`, { headers })).status()).toBe(404);
    expect((await page.request.get(`${profilePath}/offerings/${draft.id}`, { headers })).status()).toBe(404);

    const csrf = await page.request.get('/api/auth/csrf/session', { headers });
    expect(csrf.status()).toBe(200);
    const mutationHeaders = { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
    const body = { operationId: randomUUID(), offeringId: selected.id, scheduleSlotIds: [selected.slot], format: 'in_person', addressId };
    const invalid = await page.request.post('/api/requests', { headers: mutationHeaders, data: { ...body, feePerSessionMinor: '1' } });
    expect(invalid.status()).toBe(400);
    const { rows: rejected } = await db.query('SELECT id FROM public.tutoring_requests WHERE learner_id=$1', [learner.id]);
    expect(rejected).toEqual([]);
    const valid = await page.request.post('/api/requests', { headers: mutationHeaders, data: body });
    expect(valid.status()).toBe(201);
    const { id } = await valid.json();
    const { rows: [stored] } = await db.query(`SELECT fee_per_session_minor::text AS fee,status,currency FROM public.tutoring_requests WHERE id=$1`, [id]);
    expect(stored).toEqual({ fee: '180000', status: 'pending', currency: 'VND' });

    await page.reload();
    const saved = page.getByRole('button', { name: 'Đã lưu lớp học' });
    await expect(saved).toHaveAttribute('aria-pressed', 'true');
    const deleteAck = page.waitForResponse(reply => new URL(reply.url()).pathname === savedPath && reply.request().method() === 'DELETE');
    await saved.click();
    expect((await deleteAck).status()).toBe(204);
    await expect(page.getByRole('button', { name: 'Lưu lớp học', exact: true })).toHaveAttribute('aria-pressed', 'false');

    const profileReply = page.waitForResponse(reply => new URL(reply.url()).pathname === profilePath);
    await page.goto(`/tutors/${near.tutorId}`);
    expect((await profileReply).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Gia sư gần E03', exact: true })).toBeVisible();
    const retired = await page.request.get(`${profilePath}/availability`, { headers, params: {
      from: '2026-12-08T00:00:00.000Z', to: '2026-12-09T00:00:00.000Z',
    } });
    expect(retired.status()).toBe(410);
    expect((await retired.json()).code).toBe('SHARED_AVAILABILITY_RETIRED');
    expect(pageErrors).toEqual([]);
    expect(apiCalls.filter(path => /\/availability$|^\/api\/(?:conversations|commercial-offers)(?:\/|$)/.test(path))).toEqual([]);
  } finally {
    try { await context?.close(); await live?.stop(); }
    finally { fixtures.restore(); }
  }
});
