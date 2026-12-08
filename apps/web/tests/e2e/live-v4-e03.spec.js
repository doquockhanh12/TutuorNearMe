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

async function selectFindFilters(page, maxFee) {
  const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
  await search.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('Tại nhà');
  await search.getByRole('combobox', { name: 'Bán kính', exact: true }).selectOption('5');
  await search.getByLabel(/Học phí/).fill(maxFee);
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
  const filters = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
  await filters.getByRole('checkbox', { name: subjectName }).check();
  await filters.getByRole('checkbox', { name: levelName }).check();
  await filters.getByRole('button', { name: 'Đóng bộ lọc' }).last().click();
  return search;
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
    const alternate = await seedOffering(db, near.tutorId, discipline, level, { name: 'Đại số E03 giá cao', fee: '310000' });
    await seedOffering(db, far.tutorId, discipline, level, { name: 'Đại số E03 vượt bán kính' });
    const media = await seedMedia(db, near.tutorId);
    fixtures.objects.set('/storage/v1/object/tutor-credentials-private/' + media.key(media.document), { type: 'image/png', bytes: png });
    fixtures.objects.set('/storage/v1/object/tutor-videos-private/' + media.key(media.video), { type: 'video/webm', bytes: webm });

    context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage();
    const pageErrors = [], apiCalls = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', request => apiCalls.push({ path: new URL(request.url()).pathname, method: request.method() }));
    await page.goto('/learner');
    await expect(page.getByRole('option', { name: subjectName })).toHaveCount(1);
    const profilePath = `/api/tutors/${near.tutorId}`;
    expect((await page.request.get(profilePath)).status()).toBe(401);
    const headers = await signIn(page, learner, 'learner');
    const search = await selectFindFilters(page, '200000');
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

    await page.goto('/learner/dashboard');
    const dashboard = page.locator('#saved-tutors');
    const savedLink = dashboard.getByRole('link', { name: title, exact: true });
    await expect(savedLink).toHaveAttribute('href', `/tutors/${near.tutorId}?offering=${selected.id}`);
    await expect(dashboard.getByRole('link', { name: 'Đại số E03 giá cao', exact: true })).toHaveCount(0);
    await page.goto(`/tutors/${near.tutorId}?offering=${alternate.id}`);
    await expect(page.getByRole('button', { name: 'Lưu lớp học', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.goto('/learner/dashboard');
    await savedLink.click();
    await page.reload();
    const saved = page.getByRole('button', { name: 'Đã lưu lớp học' });
    await expect(saved).toHaveAttribute('aria-pressed', 'true');
    const deleteAck = page.waitForResponse(reply => new URL(reply.url()).pathname === savedPath && reply.request().method() === 'DELETE');
    await saved.click();
    expect((await deleteAck).status()).toBe(204);
    await expect(page.getByRole('button', { name: 'Lưu lớp học', exact: true })).toHaveAttribute('aria-pressed', 'false');

    await page.goto('/learner/dashboard');
    await expect(dashboard.getByRole('heading', { level: 2 })).toContainText('0');
    await expect(savedLink).toHaveCount(0);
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
    expect(apiCalls.filter(({ path }) => /\/availability$|^\/api\/(?:conversations|commercial-offers)(?:\/|$)/.test(path))).toEqual([]);
    expect(apiCalls.filter(({ path }) => /^\/api\/users\/me\/saved-tutors(?:\/|$)/.test(path))).toEqual([]);
    expect(apiCalls.filter(({ path, method }) => path.startsWith('/api/users/me/saved-offerings/') && method !== 'GET'))
      .toEqual([{ path: savedPath, method: 'PUT' }, { path: savedPath, method: 'DELETE' }]);
    expect(apiCalls.some(({ path, method }) => path === '/api/users/me/saved-offerings' && method === 'GET')).toBe(true);

    await test.step('TF-FIND-01 filter and paginate real published Offerings on the desktop map', async () => {
      await page.goto('/learner/map');
      await expect(page.getByRole('heading', { name: 'Bản đồ đang chờ dữ liệu khu vực công khai' })).toBeVisible();
      const mapSearch = await selectFindFilters(page, '1000000');
      const mapReply = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/tutors');
      await mapSearch.getByRole('button', { name: 'Tìm gia sư' }).click();
      const reply = await mapReply;
      expect(reply.status()).toBe(200);
      const { data } = await reply.json();
      expect(data.map(row => row.offeringId).sort()).toEqual([selected.id, alternate.id].sort());
      expect(JSON.stringify(data)).not.toMatch(/latitude|longitude|address_line|base_address_id|school_id/);
      await expect(page.locator('.tutor-card').filter({ hasText: title })).toContainText('3,5 km · khoảng 12 phút');
      const query = new URL(reply.url()).searchParams;
      query.set('limit', '1');
      query.set('page', '1');
      const pageOne = await page.request.get('/api/tutors?' + query, { headers });
      query.set('page', '2');
      const pageTwo = await page.request.get('/api/tutors?' + query, { headers });
      expect([pageOne.status(), pageTwo.status()]).toEqual([200, 200]);
      const first = await pageOne.json();
      const second = await pageTwo.json();
      expect(first.meta).toMatchObject({ page: 1, limit: 1, hasMore: true });
      expect(second.meta).toMatchObject({ page: 2, limit: 1, hasMore: false });
      expect([...first.data, ...second.data].map(row => row.offeringId).sort()).toEqual([selected.id, alternate.id].sort());
    });

    const alternateTitle = 'Đại số E03 giá cao';
    const alternateUrl = '/tutors/' + near.tutorId + '?offering=' + alternate.id;
    const profileTab = await context.newPage();
    const searchTab = await context.newPage();
    const dashboardTab = await context.newPage();
    const alternateCard = page.locator('.tutor-card').filter({ hasText: alternateTitle });
    const alternateSavedPath = '/api/users/me/saved-offerings/' + alternate.id;
    await test.step('TF-FIND-03 TF-FIND-04 replay bookmark in the Website and check the three tabs plus HTTP 500', async () => {
      const writes = [];
      page.on('response', reply => {
        if (new URL(reply.url()).pathname === alternateSavedPath) writes.push([reply.request().method(), reply.status()]);
      });
      await alternateCard.getByRole('button', { name: 'Lưu ' + alternateTitle }).dblclick();
      await expect.poll(() => writes).toEqual([['PUT', 204], ['PUT', 204]]);
      await Promise.all([profileTab.goto(alternateUrl), searchTab.goto('/learner/search'), dashboardTab.goto('/learner/dashboard')]);
      const searchAgain = await selectFindFilters(searchTab, '1000000');
      await searchAgain.getByRole('button', { name: 'Tìm gia sư' }).click();
      const result = searchTab.locator('.tutor-card').filter({ hasText: alternateTitle });
      await expect(result.getByRole('button', { name: 'Bỏ lưu ' + alternateTitle })).toHaveAttribute('aria-pressed', 'true');
      await expect(profileTab.getByRole('button', { name: 'Đã lưu lớp học' })).toHaveAttribute('aria-pressed', 'true');
      const savedPanel = dashboardTab.locator('#saved-tutors');
      await expect(savedPanel.getByRole('heading', { level: 2 })).toContainText('1');
      await expect(savedPanel.getByRole('link', { name: alternateTitle })).toHaveAttribute('href', alternateUrl);
      await dashboardTab.route('**/api/users/me/saved-offerings?*', route => route.fulfill({
        status: 500, json: { requestId: 'e03-bookmark-list-source' },
      }), { times: 1 });
      await dashboardTab.reload();
      await expect(savedPanel.getByRole('status')).toContainText('e03-bookmark-list-source');
      await expect(savedPanel.getByRole('link', { name: alternateTitle })).toHaveCount(0);
      await alternateCard.getByRole('button', { name: 'Bỏ lưu ' + alternateTitle }).dblclick();
      await expect.poll(() => writes).toEqual([['PUT', 204], ['PUT', 204], ['DELETE', 204], ['DELETE', 204]]);
      await profileTab.reload();
      await expect(profileTab.getByRole('button', { name: 'Lưu lớp học', exact: true })).toHaveAttribute('aria-pressed', 'false');
      const unbound = await searchTab.goto('/tutors/' + near.tutorId);
      expect(unbound?.status()).toBe(200);
      await expect(searchTab.getByRole('heading', { name: 'Gia sư gần E03', exact: true })).toBeVisible();
      await expect(searchTab.locator('.profile-identity__action strong')).not.toContainText(/180\.000|310\.000/);
      await expect(searchTab.locator('#profile-request')).toHaveCount(0);
    });
    await test.step('LRN-07 keep exact Offering context and recover cleanly after the owner archives it', async () => {
      const reply = await profileTab.request.get(profilePath + '/offerings/' + alternate.id, { headers });
      expect(reply.status()).toBe(200);
      expect(await reply.json()).toMatchObject({
        id: alternate.id, title: alternateTitle, feePerSessionMinor: '310000', sessionMinutes: 45,
        discipline: { id: discipline, name: subjectName }, educationLevels: [{ id: level, name: levelName }],
        schedule: { weeklySlots: [{ id: alternate.slot, startsAt: '18:00' }] },
      });
      await expect(profileTab.getByRole('combobox', { name: 'Lớp học gia sư công bố' })).toHaveValue(alternate.id);
      await expect(profileTab.locator('#profile-request')).toContainText('310.000');
      await expect(profileTab.locator('#profile-calendar').getByRole('checkbox', { name: /18:00/ })).toBeVisible();
      const ownerContext = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      try {
        await ownerContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
        const tutorPage = await ownerContext.newPage();
        const scoped = await signIn(tutorPage, near, 'tutor', '/tutor/profile');
        const csrf = await tutorPage.request.get('/api/auth/csrf/session', { headers: scoped });
        expect(csrf.status()).toBe(200);
        const archived = await tutorPage.request.post('/api/tutors/me/offerings/' + alternate.id + '/archive', {
          headers: { ...scoped, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: {},
        });
        expect(archived.status()).toBe(200);
      } finally { await ownerContext.close(); }
      const stale = profileTab.waitForResponse(response => new URL(response.url()).pathname === profilePath + '/offerings/' + alternate.id);
      await profileTab.reload();
      expect((await stale).status()).toBe(404);
      await expect(profileTab.getByRole('heading', { name: 'Chưa thể xem hồ sơ' })).toBeVisible();
      await expect(profileTab.getByRole('link', { name: 'Trở về tìm kiếm' })).toHaveAttribute('href', '/learner/search');
      await expect(profileTab.locator('#profile-request')).toHaveCount(0);
    });

  } finally {
    try { await context?.close(); await live?.stop(); }
    finally { fixtures.restore(); }
  }
});

test('S2 bookmark API-010, API-011, API-145, API-300 and API-301 preserve session scopes, DTOs and replay semantics', async ({ browser, request }) => {
  const fixtures = installProviderFixtures();
  const contexts = [];
  let live;
  try {
    live = await startLiveBackend(startPortableAuthProfile);
    const db = live.profile.operator;
    await seedPolicies(db);
    const learnerA = await seedAccount(db, 'learner', 'Học viên A kiểm bookmark', 341);
    const learnerB = await seedAccount(db, 'learner', 'Học viên B kiểm bookmark', 342);
    const tutor = await seedAccount(db, 'tutor', 'Gia sư chính kiểm bookmark', 343);
    const otherTutor = await seedAccount(db, 'tutor', 'Gia sư khác kiểm bookmark', 344);
    const { rows: [{ id: discipline }] } = await db.query(
      "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Toán bookmark','s2-bookmark','academic') RETURNING id",
    );
    const { rows: [{ id: level }] } = await db.query(
      "INSERT INTO public.education_levels(name,code) VALUES ('Cấp bookmark','S2_BOOKMARK_LEVEL') RETURNING id",
    );
    const first = await seedOffering(db, tutor.tutorId, discipline, level, { name: 'Offering bookmark A1' });
    const second = await seedOffering(db, tutor.tutorId, discipline, level, { name: 'Offering bookmark A2' });
    const draft = await seedOffering(db, tutor.tutorId, discipline, level, { name: 'Offering bookmark nháp', status: 'draft' });
    const { rows: [{ now }] } = await db.query('SELECT clock_timestamp() AS now');
    const from = new Date(now.getTime() - 86400_000).toISOString();
    const to = new Date(now.getTime() + 86400_000).toISOString();
    const ledger = async () => (await db.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows;
    const openingLedger = await ledger();

    async function session(account, role) {
      const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      contexts.push(context);
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      const scoped = await signIn(page, account, role, role === 'tutor' ? '/tutor/find-students' : '/learner/search');
      return { page, scoped };
    }

    async function mutationHeaders(actor) {
      const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.scoped });
      expect(csrf.status()).toBe(200);
      return { ...actor.scoped, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
    }

    const a = await session(learnerA, 'learner');
    const b = await session(learnerB, 'learner');
    const teaching = await session(tutor, 'tutor');
    const endpoints = [
      { name: 'saved-offerings', key: 'offeringId', filter: 'offeringIds', id: first.id, other: second.id, unavailable: draft.id,
        table: 'tnm_private.saved_offerings', resource: 'offering_id', owner: 'user_id', read: 'API-144', put: 'API-300', remove: 'API-010' },
      { name: 'saved-tutors', key: 'tutor_id', filter: 'tutorIds', id: tutor.tutorId, other: otherTutor.tutorId, unavailable: randomUUID(),
        table: 'public.saved_tutors', resource: 'tutor_id', owner: 'learner_id', read: 'API-145', put: 'API-301', remove: 'API-011' },
    ];
    for (const endpoint of endpoints) {
      const list = '/api/users/me/' + endpoint.name;
      const path = list + '/' + endpoint.id;
      const get = (actor, query = '') => actor.page.request.get(list + query, { headers: actor.scoped });
      const stepHeaders = new Map();
      const headersFor = async actor => {
        if (!stepHeaders.has(actor)) stepHeaders.set(actor, await mutationHeaders(actor));
        return stepHeaders.get(actor);
      };
      const change = async (actor, method, url = path, data = {}, headers) =>
        actor.page.request.fetch(url, { method, data, headers: headers ?? await headersFor(actor) });
      const owners = async () => (await db.query(
        'SELECT ' + endpoint.owner + ' AS id FROM ' + endpoint.table + ' WHERE ' + endpoint.resource + '=$1 ORDER BY 1', [endpoint.id],
      )).rows.map(row => row.id);

      await test.step(endpoint.read + ' authenticated list and exact query boundaries', async () => {
        expect((await request.get(new URL(list, live.origin).href)).status()).toBe(401);
        expect((await get(teaching)).status()).toBe(403);
        for (const query of ['page=0', 'limit=51', 'order=invalid', 'from=2035-02-30T00:00:00Z',
          'to=invalid', 'from=2000-01-01T00:00:00Z&to=2099-01-01T00:00:00Z',
          endpoint.filter + '=invalid', endpoint.filter + '=' + endpoint.id + ',' + endpoint.id]) {
          expect((await get(a, '?' + query)).status()).toBe(400);
        }
      });

      await test.step(endpoint.put + ' and ' + endpoint.remove + ' authenticate, validate and reject stale scope before writing', async () => {
        for (const method of ['PUT', 'DELETE']) {
          expect((await request.fetch(new URL(path, live.origin).href, { method, data: {} })).status()).toBe(401);
          expect((await change(teaching, method)).status()).toBe(403);
          expect((await change(a, method, path, {}, { ...a.scoped, Origin: live.origin })).status()).toBe(403);
          const invalid = await change(a, method, list + '/invalid');
          expect({ status: invalid.status(), code: (await invalid.json()).code }).toEqual({ status: 400, code: expect.any(String) });
          expect((await change(a, method, path, { unexpected: true })).status()).toBe(400);
          expect((await change(a, method, path + '?unexpected=true')).status()).toBe(400);
          const conflict = await change(b, method, path, {}, { ...await headersFor(b), 'X-Account-Id': learnerA.id });
          expect(conflict.status()).toBe(409);
          expect(await conflict.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
        }
        expect(await owners()).toEqual([]);
        expect((await change(a, 'PUT', list + '/' + endpoint.unavailable)).status()).toBe(404);
      });

      await test.step(endpoint.put + ' and ' + endpoint.read + ' persist, paginate and isolate bookmarks', async () => {
        stepHeaders.clear();
        const headers = await headersFor(a);
        const raced = await Promise.all([change(a, 'PUT', path, {}, headers), change(a, 'PUT', path, {}, headers)]);
        expect(raced.map(response => response.status())).toEqual([204, 204]);
        expect((await change(a, 'PUT')).status()).toBe(204);
        expect(await owners()).toEqual([learnerA.id]);
        const query = new URLSearchParams({ [endpoint.filter]: endpoint.id, page: '1', limit: '1', order: 'asc', from, to });
        const filtered = await get(a, '?' + query);
        expect(filtered.status()).toBe(200);
        expect(filtered.headers()['cache-control']).toBe('private, no-store');
        const value = await filtered.json();
        expect(value).toMatchObject({ data: [{ [endpoint.key]: endpoint.id }], meta: { page: 1, limit: 1, hasMore: false } });
        expect(JSON.stringify(value)).not.toMatch(/email|phone|latitude|longitude|address_line|auth_user_id/);
        expect((await (await get(a, '?to=2000-01-01T00:00:00Z')).json()).data).toEqual([]);
        expect((await change(a, 'PUT', list + '/' + endpoint.other)).status()).toBe(204);
        const pageOne = await (await get(a, '?page=1&limit=1&order=desc')).json();
        const pageTwo = await (await get(a, '?page=2&limit=1&order=desc')).json();
        expect(pageOne.meta).toMatchObject({ page: 1, limit: 1, hasMore: true });
        expect(pageTwo.meta).toMatchObject({ page: 2, limit: 1, hasMore: false });
        expect([pageOne.data[0][endpoint.key], pageTwo.data[0][endpoint.key]].sort()).toEqual([endpoint.id, endpoint.other].sort());
        expect((await (await get(b)).json()).data).toEqual([]);
      });

      await test.step(endpoint.remove + ' keeps independent accounts isolated across a concurrent delete and replay', async () => {
        stepHeaders.clear();
        expect((await change(b, 'PUT')).status()).toBe(204);
        expect(await owners()).toEqual([learnerA.id, learnerB.id].sort());
        const headers = await headersFor(a);
        const raced = await Promise.all([change(a, 'DELETE', path, {}, headers), change(a, 'DELETE', path, {}, headers)]);
        expect(raced.map(response => response.status())).toEqual([204, 204]);
        expect((await change(a, 'DELETE')).status()).toBe(204);
        expect(await owners()).toEqual([learnerB.id]);
        expect((await (await get(a, '?' + endpoint.filter + '=' + endpoint.id)).json()).data).toEqual([]);
        expect((await (await get(b, '?' + endpoint.filter + '=' + endpoint.id)).json()).data).toMatchObject([{ [endpoint.key]: endpoint.id }]);
        expect((await change(b, 'DELETE')).status()).toBe(204);
        expect(await owners()).toEqual([]);
      });
    }
    expect(await ledger()).toEqual(openingLedger);
  } finally {
    try { await Promise.all(contexts.map(context => context.close())); }
    finally {
      try { await live?.stop(); }
      finally { fixtures.restore(); }
    }
  }
});
