import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const profilePath = '/api/tutors/me/profile';
const address = 'Địa chỉ riêng của gia sư tổng hợp';
const initialBio = 'Phương pháp dạy theo ví dụ tổng hợp';
const updatedBio = 'Tiểu sử đã lưu của gia sư tổng hợp';
const syntheticName = 'Gia sư hồ sơ tổng hợp';
const universityName = 'Đại học Tổng Hợp Hồ Sơ S2';
const schoolName = 'Trung học Tổng Hợp Hồ Sơ S2';
const archivedSchoolName = 'Đại học lưu trữ hồ sơ S2';
const nativeFetch = globalThis.fetch;
const previousHereKey = process.env.HERE_API_KEY;
const updatedAddress = '123 Đường Tổng Hợp, Thành phố Hồ Chí Minh';
const geocoded = [];
const contexts = [];
let live, browser, owner, otherTutor, learner, universityId, schoolId, archivedSchoolId;

async function openSession(account, role) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/profile' : '/learner/search');
  return { account, page, headers };
}

before(async () => {
  process.env.HERE_API_KEY = 's2-tutor-profile-geocode-fixture';
  globalThis.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === 'geocode.search.hereapi.com' && url.pathname === '/v1/geocode') {
      const query = url.searchParams.get('q');
      geocoded.push(query);
      assert.equal(query, updatedAddress);
      return Response.json({ items: [{ resultType: 'houseNumber', houseNumberType: 'PA', position: { lat: 10.7721, lng: 106.6884 },
        scoring: { queryScore: 0.99, fieldScore: { houseNumber: 1, streets: [0.98] } } }] });
    }
    if (url.hostname !== '127.0.0.1') throw new Error('Tutor profile fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  const tutor = await seedAccount(db, 'tutor', syntheticName, 686);
  const other = await seedAccount(db, 'tutor', 'Gia sư thứ hai kiểm phạm vi', 687);
  const student = await seedAccount(db, 'learner', 'Học viên kiểm phạm vi hồ sơ', 688);
  const { rows: [{ id: addressId }] } = await db.query('INSERT INTO public.user_addresses(user_id,address_line) VALUES ($1,$2) RETURNING id', [tutor.id, address]);
  await db.query('UPDATE public.tutor_profiles SET bio=$1, teaching_approach=$2, experience_months=36, base_address_id=$3 WHERE id=$4', [initialBio, 'Phương pháp không sửa', addressId, tutor.tutorId]);
  await db.query("INSERT INTO public.tutor_formats(tutor_id,format) VALUES ($1,'online')", [tutor.tutorId]);
  const { rows: schoolRows } = await db.query(`INSERT INTO tnm_private.school_catalog
    (school_name,school_levels,school_type,administrative_area,source_ref) VALUES
    ($1,ARRAY['UNIVERSITY'],'PRIVATE','Khu vực tổng hợp','https://example.test/school'),
    ($2,ARRAY['LOWER_SECONDARY'],'PUBLIC','Khu vực tổng hợp','https://example.test/school') RETURNING id`, [universityName, schoolName]);
  [universityId, schoolId] = schoolRows.map(row => row.id);
  ({ rows: [{ id: archivedSchoolId }] } = await db.query(`INSERT INTO tnm_private.school_catalog
    (school_name,school_levels,school_type,administrative_area,source_ref,status)
    VALUES ($1,ARRAY['UNIVERSITY'],'PUBLIC','Khu vực tổng hợp','https://example.test/archived','archived') RETURNING id`, [archivedSchoolName]));
  await db.query(`WITH schools AS (
    INSERT INTO tnm_private.school_catalog(school_name,school_levels,school_type,administrative_area,source_ref)
    SELECT name,ARRAY['UPPER_SECONDARY'],'PUBLIC','Khu vực tổng hợp','https://example.test/workplace' FROM unnest($1::text[]) AS names(name)
    RETURNING id,school_name,revision
  ) INSERT INTO tnm_private.tutor_school_workplace_declarations(tutor_id,school_id,school_name,school_revision)
    SELECT $2,id,school_name,revision FROM schools`, [['Trường công tác tổng hợp A', 'Trường công tác tổng hợp B'], tutor.tutorId]);
  browser = await browserFixture();
  [owner, otherTutor, learner] = await Promise.all([openSession(tutor, 'tutor'), openSession(other, 'tutor'), openSession(student, 'learner')]);
}, { timeout: 110000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally {
        globalThis.fetch = nativeFetch;
        if (previousHereKey === undefined) delete process.env.HERE_API_KEY;
        else process.env.HERE_API_KEY = previousHereKey;
      }
    }
  }
});

const read = (actor, headers = actor.headers) => actor.page.request.get(profilePath, { headers });
const canRead = async (actor) => {
  const response = await read(actor);
  expect(response.status()).toBe(200);
  expect(response.headers()).toMatchObject({ 'cache-control': 'private, no-store', 'content-type': expect.stringContaining('application/json') });
  return response.json();
};
async function writer(actor) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  return (data, headers) => actor.page.request.patch(profilePath, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken, ...headers }, data,
  });
}

test('T-API-135-CONTRACT AUTH-RBAC and T-API-167 mutation, CSRF, DTO, ownership and concurrent partial updates', { timeout: 35000 }, async () => {
  const initial = await canRead(owner);
  expect(initial).toMatchObject({ id: owner.account.tutorId, user_id: owner.account.id, bio: initialBio,
    users_tutor_profiles_user_idTousers: { display_name: syntheticName }, tutor_formats: [{ format: 'online' }],
    user_addresses: { address_line: address }, occupation: { kind: 'other', source: 'self_declared', occupationName: 'Synthetic occupation' },
  });
  expect(JSON.stringify(initial)).not.toMatch(/latitude|longitude|auth_user_id|document_number/);
  const other = await canRead(otherTutor);
  expect(other.id).toBe(otherTutor.account.tutorId);
  expect(JSON.stringify(other)).not.toContain(address);
  expect((await nativeFetch(new URL(profilePath, live.origin))).status).toBe(401);
  expect((await read(learner)).status()).toBe(403);
  const guestWrite = await nativeFetch(new URL(profilePath, live.origin), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bio: 'Đề nghị chưa đăng nhập' }) });
  expect(guestWrite.status).toBe(401);
  const noCsrf = await owner.page.request.patch(profilePath, { headers: { ...owner.headers, Origin: live.origin }, data: { bio: 'Thao tác thiếu CSRF' } });
  expect(noCsrf.status()).toBe(403);
  expect((await (await writer(learner))({ bio: 'Người học ngoài quyền' })).status()).toBe(403);
  const customerWrite = await writer(owner);
  for (const input of [{ bio: null }, { feePerSessionMinor: '200000' }, { formats: ['offline'] }, { occupation: { kind: 'other', schoolId: owner.account.tutorId } }]) {
    const response = await customerWrite(input);
    expect(response.status()).toBe(400);
    const error = await response.json();
    expect(error).toMatchObject({ statusCode: 400, code: expect.any(String), requestId: expect.any(String) });
    assert.ok(typeof error.message === 'string' || Array.isArray(error.message) && error.message.every(item => typeof item === 'string'));
  }
  const foreign = await (await writer(otherTutor))({ bio: 'Tài khoản sai ngữ cảnh' }, owner.headers);
  expect(foreign.status()).toBe(409);
  expect(await foreign.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  expect(await canRead(owner)).toEqual(initial);
  expect(await canRead(otherTutor)).toEqual(other);
  const changes = await Promise.all([customerWrite({ bio: 'Tiểu sử đổi qua API' }), customerWrite({ teachingApproach: 'Phương pháp đổi qua API' })]);
  expect(changes.map(response => response.status())).toEqual([200, 200]);
  expect(await changes[0].json()).toMatchObject({ bio: 'Tiểu sử đổi qua API' });
  expect(await changes[1].json()).toMatchObject({ teaching_approach: 'Phương pháp đổi qua API' });
  const current = await canRead(owner);
  expect(current).toMatchObject({ bio: 'Tiểu sử đổi qua API', teaching_approach: 'Phương pháp đổi qua API', experience_months: 36,
    base_address_id: initial.base_address_id, user_addresses: initial.user_addresses, tutor_formats: initial.tutor_formats, occupation: initial.occupation });
  expect(await canRead(otherTutor)).toEqual(other);
});

test('T-API-135-WEB-LIVE desktop shows the DB profile and an attributable 500 without demo values', { timeout: 30000 }, async () => {
  const { page } = owner;
  const stored = await canRead(owner);
  await page.goto('/tutor/profile');
  await expect(page.getByLabel('Giới thiệu cách dạy')).toHaveValue(stored.bio);
  await expect(page.getByLabel('Địa chỉ giảng dạy cụ thể')).toHaveValue(address);
  await expect(page.locator('#tutor-name-input')).toHaveValue(syntheticName);
  await expect(page.locator('#tutor-name-input')).toHaveAttribute('readonly', '');
  const outage = route => route.fulfill({ status: 500, json: { requestId: 's2-tutor-profile-source' } });
  await page.route(`**${profilePath}`, outage);
  try {
    await page.reload();
    const feedback = page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: 's2-tutor-profile-source' });
    await expect(feedback).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lưu hồ sơ', exact: true })).toHaveCount(0);
    await expect(page.getByText('Toán học & IELTS', { exact: true })).toHaveCount(0);
  } finally { await page.unroute(`**${profilePath}`, outage); }
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByLabel('Giới thiệu cách dạy')).toHaveValue(stored.bio);
});

test('T-API-167-WEB-SYNC desktop saves only the changed canonical field, reports validation and reloads the saved value', { timeout: 35000 }, async () => {
  const { page } = owner;
  const db = live.profile.operator;
  const before = await canRead(owner);
  await page.goto('/tutor/profile');
  const action = page.getByRole('button', { name: 'Lưu hồ sơ', exact: true });
  const bio = page.getByLabel('Giới thiệu cách dạy');
  await expect(action).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await bio.fill('x'.repeat(5001));
  const bad = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
  await action.click();
  expect((await bad).status()).toBe(400);
  await expect(page.getByRole('alert').filter({ hasText: /Vui lòng kiểm tra|Giới thiệu|vượt quá|quá dài/i })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /\bbio\b|displayName|educationLevelIds/ })).toHaveCount(0);
  await expect(page.getByText('✓ Đã lưu hồ sơ thành công.', { exact: true })).toHaveCount(0);
  await bio.fill(updatedBio);
  const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
  await action.click();
  const ack = await saved;
  expect(ack.status()).toBe(200);
  assert.deepEqual(ack.request().postDataJSON(), { bio: updatedBio });
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu hồ sơ thành công' })).toBeVisible();
  await page.reload();
  await expect(bio).toHaveValue(updatedBio);
  expect(await canRead(owner)).toMatchObject({ bio: updatedBio, tutor_levels: before.tutor_levels, tutor_formats: before.tutor_formats, user_addresses: before.user_addresses, occupation: before.occupation });
  const { rows } = await db.query('SELECT bio FROM public.tutor_profiles WHERE id=$1', [owner.account.tutorId]);
  expect(rows).toEqual([{ bio: updatedBio }]);
});

test('TUT-01 desktop occupation shows the canonical Other branch and acknowledges only a persisted owner PATCH', { timeout: 30000 }, async () => {
  const { page } = owner;
  await page.goto('/tutor/profile');
  const card = page.getByTestId('tutor-occupation-profile-card');
  const branch = card.getByRole('radio', { name: /Khác/ });
  const occupation = card.getByRole('textbox', { name: 'Nghề nghiệp', exact: true });
  await expect(branch).toHaveAttribute('aria-checked', 'true');
  await expect(occupation).toHaveValue('Synthetic occupation');
  await expect(card.getByLabel(/^Đơn vị đang công tác/)).toHaveValue('Synthetic workplace');
  await occupation.fill('Gia sư kiểm thử độc lập');
  const change = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
  await card.getByRole('button', { name: /Lưu chức vụ/ }).click();
  const ack = await change;
  expect(ack.status()).toBe(200);
  expect(ack.request().postDataJSON()).toEqual({ occupation: { kind: 'other', occupationName: 'Gia sư kiểm thử độc lập', workplaceName: 'Synthetic workplace' } });
  await expect(card.getByRole('status')).toContainText('Đã lưu');
  await page.reload();
  await expect(occupation).toHaveValue('Gia sư kiểm thử độc lập');
  expect((await canRead(owner)).occupation).toMatchObject({ kind: 'other', occupationName: 'Gia sư kiểm thử độc lập' });
});

test('TUT-01 desktop fixed occupation branches send catalog UUIDs and an incomplete branch stays in the form', { timeout: 45000 }, async () => {
  const { page } = owner;
  await page.goto('/tutor/profile');
  const card = page.getByTestId('tutor-occupation-profile-card');
  const save = card.getByRole('button', { name: /Lưu chức vụ/ });
  const changes = [];
  page.on('request', request => {
    if (request.method() === 'PATCH' && new URL(request.url()).pathname === profilePath) changes.push(request.postDataJSON());
  });
  await expect(card.getByRole('alert')).toHaveCount(0);
  await card.getByRole('radio', { name: /Sinh viên/ }).click();
  await card.getByLabel(/^Chuyên ngành/).fill('Toán học tổng hợp');
  await save.click();
  await expect(card.getByRole('alert')).toBeVisible();
  await expect(card.getByLabel(/^Chuyên ngành/)).toHaveValue('Toán học tổng hợp');
  assert.deepEqual(changes, []);
  const searchArchived = `${'/api/catalog/schools'}?group=UNIVERSITY&q=${encodeURIComponent(archivedSchoolName)}`;
  const catalog = await owner.page.request.get(searchArchived, { headers: owner.headers });
  expect(catalog.status()).toBe(200);
  expect(JSON.stringify(await catalog.json())).not.toContain(archivedSchoolId);
  const outsideCatalog = await (await writer(owner))({ occupation: { kind: 'student', schoolId: archivedSchoolId, major: 'Toán học tổng hợp' } });
  expect(outsideCatalog.status()).toBe(400);

  const fixed = [
    { branch: /Sinh viên/, category: null, search: universityName, name: /^Chuyên ngành/, value: 'Toán học tổng hợp', occupation: { kind: 'student', schoolId: universityId, major: 'Toán học tổng hợp' } },
    { branch: /Giảng viên đại học/, category: null, search: universityName, name: /^Chuyên môn/, value: 'Đại số tổng hợp', occupation: { kind: 'university_lecturer', schoolId: universityId, expertise: 'Đại số tổng hợp' } },
    { branch: /Giáo viên.*đang công tác/, category: 'LOWER_SECONDARY', search: schoolName, name: /^Môn.*phân công/, value: 'Toán, Vật lý', occupation: { kind: 'school_teacher', schoolId, assignedSubjects: ['Toán', 'Vật lý'] } },
  ];
  for (const fixture of fixed) {
    await card.getByRole('radio', { name: fixture.branch }).click();
    if (fixture.category) await card.getByRole('combobox', { name: 'Bậc trường' }).selectOption(fixture.category);
    await card.getByRole('searchbox', { name: 'Tìm trường' }).fill(fixture.search);
    await card.getByRole('combobox', { name: 'Chọn trường' }).selectOption(fixture.occupation.schoolId);
    await card.getByLabel(fixture.name).fill(fixture.value);
    await save.click();
    await expect(card.getByRole('status').filter({ hasText: 'Đã lưu' })).toBeVisible();
    expect(changes.at(-1)).toMatchObject({ occupation: fixture.occupation });
    expect((await canRead(owner)).occupation).toMatchObject({ ...fixture.occupation, source: 'catalog', schoolName: fixture.search });
    await page.reload();
    await expect(card.getByRole('radio', { name: fixture.branch })).toHaveAttribute('aria-checked', 'true');
  }
  expect(changes).toHaveLength(fixed.length);
});

const radiusField = 'maxTravelDistanceMeters';

test('TUT-02 radius API writes positive integer meters within the owner scope and preserves other fields', { timeout: 35000 }, async () => {
  const old = await canRead(owner);
  const independent = await canRead(otherTutor);
  const write = await writer(owner);
  const expectedRadius = 12500;
  const invalid = [0, -1, 2.5, '12500', 2147483648];
  for (const value of invalid) {
    expect((await write({ [radiusField]: value })).status()).toBe(400);
  }
  expect((await canRead(owner)).max_travel_distance_meters).toBe(old.max_travel_distance_meters);
  const wrongContext = await write({ [radiusField]: expectedRadius }, otherTutor.headers);
  expect(wrongContext.status()).toBe(409);
  expect(await wrongContext.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  const result = await write({ [radiusField]: expectedRadius });
  expect(result.status()).toBe(200);
  const updated = await canRead(owner);
  expect(updated).toMatchObject({
    max_travel_distance_meters: expectedRadius, occupation: old.occupation, user_addresses: old.user_addresses,
    tutor_formats: old.tutor_formats, teaching_approach: old.teaching_approach, bio: old.bio,
  });
  expect((await canRead(otherTutor)).max_travel_distance_meters).toBe(independent.max_travel_distance_meters);
  const db = live.profile.operator;
  expect((await db.query('SELECT max_travel_distance_meters FROM public.tutor_profiles WHERE id=$1', [owner.account.tutorId])).rows)
    .toEqual([{ max_travel_distance_meters: expectedRadius }]);
  expect((await write({ [radiusField]: null })).status()).toBe(200);
  expect((await canRead(owner)).max_travel_distance_meters).toBeNull();
});

test('TUT-02 radius desktop uses kilometers and saves only edited profile fields through the API', { timeout: 30000 }, async () => {
  const { page } = owner;
  const db = live.profile.operator;
  await db.query('UPDATE public.tutor_profiles SET max_travel_distance_meters=$1 WHERE id=$2', [7000, owner.account.tutorId]);
  await page.goto('/tutor/profile');
  const radius = page.getByLabel('Bán kính di chuyển (km)', { exact: true });
  const save = page.getByRole('button', { name: 'Lưu hồ sơ', exact: true });
  await expect(radius).toHaveValue('7');
  const legalName = page.getByRole('textbox', { name: /^Họ và tên(?: |$)/ });
  await expect(legalName).toHaveAttribute('id', 'tutor-name-input');
  await expect(legalName).toHaveJSProperty('readOnly', true);
  await expect(legalName).not.toBeEditable();
  await radius.fill('12.5');
  const updated = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
  await save.click();
  const ack = await updated;
  expect(ack.status()).toBe(200);
  assert.deepEqual(ack.request().postDataJSON(), { [radiusField]: 12500 });
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu hồ sơ thành công' })).toBeVisible();
  await page.reload();
  await expect(radius).toHaveValue('12.5');
  const beforeAddressChange = await canRead(owner);
  expect(beforeAddressChange.max_travel_distance_meters).toBe(12500);
  expect(beforeAddressChange.currentSchoolWorkplaces).toHaveLength(2);

  const form = radius.locator('xpath=ancestor::form');
  const addressField = form.getByLabel('Địa chỉ giảng dạy cụ thể', { exact: true });
  const inPerson = form.getByRole('checkbox', { name: 'Tại nhà', exact: true });
  await expect(addressField).toHaveValue(address);
  await addressField.fill(updatedAddress);
  await inPerson.check();
  const saved = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profilePath);
  await save.click();
  const profileAck = await saved;
  expect(profileAck.status()).toBe(200);
  const sent = profileAck.request().postDataJSON();
  expect(Object.keys(sent).sort()).toEqual(['addressLine', 'formats']);
  expect(sent).toMatchObject({ addressLine: updatedAddress, formats: expect.arrayContaining(['online', 'in_person']) });
  expect(geocoded).toEqual([updatedAddress]);
  await page.reload();
  await expect(addressField).toHaveValue(updatedAddress);
  await expect(inPerson).toBeChecked();
  await expect(radius).toHaveValue('12.5');
  expect(await canRead(owner)).toMatchObject({
    occupation: beforeAddressChange.occupation, max_travel_distance_meters: 12500,
    currentSchoolWorkplaces: beforeAddressChange.currentSchoolWorkplaces,
    tutor_formats: expect.arrayContaining([{ format: 'online' }, { format: 'in_person' }]),
    user_addresses: expect.objectContaining({ address_line: updatedAddress }),
  });
});
