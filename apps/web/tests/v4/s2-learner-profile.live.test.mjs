import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const profile = '/api/learners/me/profile';
const generalProfile = '/api/users/me/profile';
const firstAddress = '25 Đường dữ liệu tổng hợp, Quận kiểm thử';
const secondAddress = '26 Đường dữ liệu tổng hợp, Quận kiểm thử';
const missingAddress = 'Địa chỉ tổng hợp không tìm thấy';
const addressError = 'Không xác định được địa chỉ. Vui lòng kiểm tra số nhà, tên đường và khu vực.';
const providerKey = 's2-address-fixture-only';
const subject = 'Đại số địa chỉ S2';
const level = 'Bậc học tổng hợp địa chỉ S2';
const offeringTitle = 'Luyện đại số tại nhà qua Website';
const fee = '180000';
const observed = [];
const contexts = [];
const nativeFetch = globalThis.fetch;
const previousKey = process.env.HERE_API_KEY;
let live, browser, owner, other, tutor;
let offering;

before(async () => {
  process.env.HERE_API_KEY = providerKey;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === 'geocode.search.hereapi.com' && url.pathname === '/v1/geocode') {
      assert.equal(url.searchParams.get('apiKey') === providerKey, true);
      const address = url.searchParams.get('q');
      observed.push(address);
      const lat = new Map([[firstAddress, 10.7721], [secondAddress, 10.7722]]).get(address);
      return Promise.resolve(Response.json({ items: lat === undefined ? [] : [{
        resultType: 'houseNumber', houseNumberType: 'PA', position: { lat, lng: 106.6884 },
        scoring: { queryScore: 0.99, fieldScore: { houseNumber: 1, streets: [0.98] } },
      }] }));
    }
    if (url.hostname !== '127.0.0.1') throw new Error('Learner profile fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  owner = await open(await seedAccount(db, 'learner', 'Người học tổng hợp hồ sơ', 481), 'learner');
  other = await open(await seedAccount(db, 'learner', 'Người học độc lập hồ sơ', 482), 'learner');
  const teacher = await seedAccount(db, 'tutor', 'Gia sư độc lập hồ sơ', 483);
  tutor = await open(teacher, 'tutor');
  const { rows: [discipline] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-address-math','academic') RETURNING id", [subject],
  );
  const { rows: [education] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ($1,'S2_ADDRESS_LEVEL') RETURNING id", [level],
  );
  offering = { id: randomUUID(), slot: randomUUID(), tutorId: teacher.tutorId };
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES ($1,$2,$3,$4,'Mô tả lớp tổng hợp địa chỉ S2',45,'active')`, [offering.id, offering.tutorId, discipline.id, offeringTitle]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,$2)', [offering.id, fee]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offering.id, education.id]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'in_person')", [offering.id]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,$2,1,'18:00','Asia/Ho_Chi_Minh',1)`, [offering.slot, offering.id]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
});

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally {
        globalThis.fetch = nativeFetch;
        if (previousKey === undefined) delete process.env.HERE_API_KEY;
        else process.env.HERE_API_KEY = previousKey;
      }
    }
  }
});

async function open(account, role) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/profile' : '/learner/profile');
  await expect(page.getByRole('main')).toBeVisible();
  return { id: account.id, context, page, headers };
}

function read(actor, path = profile) {
  return actor.page.request.get(path, { headers: actor.headers });
}

async function patchHeaders(actor) {
  const csrf = await read(actor, '/api/auth/csrf/session');
  assert.equal(csrf.status(), 200);
  return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
}

async function saveAddress(page, address) {
  const section = page.getByRole('region', { name: 'Địa chỉ sinh sống & học tại nhà' });
  await section.getByRole('button', { name: 'Sửa địa chỉ' }).click();
  const field = section.getByLabel(/Địa chỉ học mặc định/);
  await field.fill(address);
  const reply = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === profile);
  await section.getByRole('button', { name: 'Lưu địa chỉ' }).click();
  return { section, field, receipt: await reply };
}

test('T-API-086 and T-API-143 return the signed-in account and keep profile data scoped', { timeout: 45_000 }, async () => {
  for (const path of [profile, generalProfile]) {
    expect((await nativeFetch(new URL(path, live.origin))).status).toBe(401);
    expect((await read(owner, path + '?unexpected=1')).status()).toBe(400);
    for (const actor of [owner, other]) {
      const response = await read(actor, path);
      expect(response.status()).toBe(200);
      expect(response.headers()['cache-control']).toBe('private, no-store');
      expect(response.headers()['content-type']).toMatch(/^application\/json/);
      const row = await response.json();
      expect(row).toMatchObject({ id: actor.id, role: 'learner', default_address_id: null });
      expect(row).not.toHaveProperty('auth_user_id');
    }
  }
  expect((await read(tutor)).status()).toBe(403);
  expect(await (await read(tutor, generalProfile)).json()).toMatchObject({ id: tutor.id, role: 'tutor' });
});

test('T-API-158 checks write scope and an exact address update through the desktop form', { timeout: 60_000 }, async () => {
  const save = (actor, headers, data) => actor.page.request.patch(profile, { headers, data });
  expect((await nativeFetch(new URL(profile, live.origin), { method: 'PATCH' })).status).toBe(401);
  expect((await save(tutor, await patchHeaders(tutor), { addressLine: firstAddress })).status()).toBe(403);
  expect((await save(owner, { ...owner.headers, Origin: live.origin }, { addressLine: firstAddress })).status()).toBe(403);
  const cross = await save(other, { ...await patchHeaders(other), 'X-Account-Id': owner.id }, { addressLine: firstAddress });
  expect(cross.status()).toBe(409);
  expect(await cross.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  const csrf = await patchHeaders(owner);
  for (const data of [{}, { addressLine: '1' }, { addressLine: 56 }, { addressLine: 'x'.repeat(501) }, { addressLine: firstAddress, latitude: 10 }]) {
    expect((await save(owner, csrf, data)).status()).toBe(400);
  }
  assert.deepEqual(observed, []);
  await owner.page.reload();
  const { receipt, section } = await saveAddress(owner.page, firstAddress);
  expect(receipt.status()).toBe(200);
  expect(receipt.request().postDataJSON()).toEqual({ addressLine: firstAddress });
  const stored = await receipt.json();
  expect(stored).toMatchObject({ id: owner.id, geocodingStatus: 'resolved' });
  await expect(section.getByText(firstAddress, { exact: true })).toBeVisible();
  const before = await read(other);
  expect(await before.json()).toMatchObject({ default_address_id: null, user_addresses: [] });
  const { rows } = await live.profile.operator.query(
    'SELECT user_id,address_line,latitude::text AS latitude,longitude::text AS longitude FROM public.user_addresses WHERE id=$1', [stored.default_address_id],
  );
  expect(rows).toHaveLength(1);
  expect({ ...rows[0], latitude: Number(rows[0].latitude), longitude: Number(rows[0].longitude) })
    .toEqual({ user_id: owner.id, address_line: firstAddress, latitude: 10.7721, longitude: 106.6884 });
  const latest = await read(owner, generalProfile);
  expect(await latest.json()).toMatchObject({ default_address_id: stored.default_address_id });
  const parallel = await Promise.all(Array.from({ length: 2 }, () => save(owner, csrf, { addressLine: secondAddress })));
  expect(parallel.map(response => response.status())).toEqual([200, 200]);
  const [a, b] = await Promise.all(parallel.map(response => response.json()));
  expect(a.default_address_id).toBe(b.default_address_id);
  expect((await live.profile.operator.query(
    'SELECT id FROM public.user_addresses WHERE user_id=$1 AND address_line=$2', [owner.id, secondAddress],
  )).rows).toEqual([{ id: a.default_address_id }]);
});

test('TF-LEARNER-02 rejects an unresolved address, keeps the input in the form and preserves the stored address', { timeout: 60_000 }, async () => {
  const db = live.profile.operator;
  const initial = await owner.page.request.patch(profile, { headers: await patchHeaders(owner), data: { addressLine: secondAddress } });
  expect(initial.status()).toBe(200);
  const before = await initial.json();
  const scopedRows = () => db.query('SELECT id,address_line FROM public.user_addresses WHERE user_id=$1 ORDER BY id', [owner.id]).then(result => result.rows);
  const previousRows = await scopedRows();
  await owner.page.reload();
  const { section, field, receipt } = await saveAddress(owner.page, missingAddress);
  const body = await receipt.json();
  expect({ status: receipt.status(), code: body.code, geocodingStatus: body.geocodingStatus })
    .toEqual({ status: 400, code: 'LEARNER_ADDRESS_UNRESOLVED', geocodingStatus: undefined });
  await expect(section.getByRole('alert')).toContainText(addressError);
  await expect(field).toHaveValue(missingAddress);
  const combined = await owner.page.request.patch(profile, { headers: await patchHeaders(owner), data: { addressLine: missingAddress, displayName: 'Tên đi kèm phải giữ nguyên' } });
  expect(combined.status()).toBe(400);
  expect(await (await read(owner)).json()).toMatchObject({ default_address_id: before.default_address_id, display_name: before.display_name });
  expect(await scopedRows()).toEqual(previousRows);
  await section.getByRole('button', { name: 'Hủy', exact: true }).click();
  await expect(section.getByText(secondAddress, { exact: true })).toBeVisible();
});

for (const [id, endpoint, route, title] of [
  ['086', profile, '/learner/post-class', 'Đăng tin tìm gia sư & Tạo lớp học mới'],
  ['143', generalProfile, '/learner/profile', /Hồ sơ cá nhân/],
]) {
  test(`T-API-${id}-WEB-LIVE reports a 500 without substituting a local profile`, { timeout: 45_000 }, async () => {
    const { page } = other;
    const requestId = randomUUID();
    const pattern = url => url.pathname === endpoint;
    const failed = intercepted => intercepted.fulfill({ status: 500,
      json: { statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Không tải được hồ sơ.', requestId },
    });
    await page.route(pattern, failed);
    try {
      await page.goto(route);
      await expect(page.getByRole('alert').filter({ hasText: requestId }).first()).toBeVisible();
      await expect(page.getByRole('heading', { name: title, level: 1 })).toHaveCount(0);
    } finally { await page.unroute(pattern, failed); }
    await page.goto(route);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  });
}

const studentDeclaration = fullName => ({
  fullName, ageCategory: 'adult', schoolAttendance: 'not_enrolled', authorizedToEnroll: true, voluntaryParticipation: true,
});

test('TF-LEARNER-02 accepts a school from the catalog and rejects missing, archived or wrong-level schools', { timeout: 45_000 }, async () => {
  const db = live.profile.operator;
  const { rows: [education] } = await db.query("SELECT id FROM public.education_levels WHERE code='GRADE_8'");
  const schoolName = 'Trường THCS địa chỉ tổng hợp';
  const school = async (name, group, status) => (await db.query(`INSERT INTO tnm_private.school_catalog
    (school_name,school_levels,school_type,administrative_area,status,source_ref)
    VALUES ($1,ARRAY[$2]::text[],'PUBLIC','Khu vực tổng hợp',$3,'https://schools.example.test/s2') RETURNING id`,
  [name, group, status])).rows[0].id;
  const schoolId = await school(schoolName, 'LOWER_SECONDARY', 'active');
  const archived = await school('Trường THCS ngừng sử dụng', 'LOWER_SECONDARY', 'archived');
  const differentLevel = await school('Trường THPT khác cấp', 'UPPER_SECONDARY', 'active');
  const student = {
    ...studentDeclaration('Học viên có trường tổng hợp'), schoolAttendance: 'enrolled', educationLevelId: education.id, schoolId,
  };
  const headers = await patchHeaders(other);
  const save = studentProfile => other.page.request.patch(profile, { data: { studentProfile }, headers });
  const accepted = await save(student);
  expect(accepted.status()).toBe(200);
  expect((await accepted.json()).studentProfile).toMatchObject({ schoolId, schoolName, educationLevelId: education.id });
  for (const id of [undefined, randomUUID(), archived, differentLevel]) {
    expect((await save({ ...student, schoolId: id })).status()).toBe(400);
  }
  const stored = await (await read(other)).json();
  expect(stored.studentProfile).toMatchObject({ schoolId, schoolName, educationLevelId: education.id });
  expect(await (await read(owner)).json()).not.toHaveProperty('studentProfile.schoolId', schoolId);
  expect((await save(studentDeclaration('Học viên học trực tuyến'))).status()).toBe(200);
});

async function submitClass(page, title, { online = false, failed = false } = {}) {
  await page.getByRole('link', { name: 'Đăng tin tìm lớp', exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(url => url.pathname === '/learner/post-class');
  await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
  await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
  await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: level });
  await page.getByLabel(/Họ tên học viên thực tế/).fill('Học viên dữ liệu tổng hợp');
  await page.getByRole('button', { name: online ? /Trực tuyến \(Online\)/ : /Tại nhà \(Trực tiếp\)/ }).click();
  await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
  await page.getByLabel(/Học phí cố định/).fill(fee);
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện tập đại số với lịch học và địa chỉ tổng hợp.');
  return confirmClass(page, title, failed);
}

async function confirmClass(page, title, failed = false) {
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const confirm = page.getByRole('dialog').filter({ hasText: title });
  await confirm.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
  const reply = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/classes', { timeout: 12_000 });
  await confirm.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
  const result = await reply;
  expect(result.status()).toBe(failed ? 500 : 201);
  if (!failed) {
    const { id } = await result.json();
    await expect(page).toHaveURL(url => url.pathname === '/learner/classes/' + id);
  }
  return result;
}

test('TF-LEARNER-03 and TF-LEARNER-04 read the current learner and address after two desktop tabs save', { timeout: 70_000 }, async () => {
  const second = await owner.context.newPage();
  try {
    await owner.page.goto('/learner/profile');
    await second.goto('/learner/profile');
    for (const page of [owner.page, second]) {
      await expect(page.getByRole('region', { name: 'Địa chỉ sinh sống & học tại nhà' })).toBeVisible();
    }
    const studentName = 'Học viên mới giữa hai tab';
    const update = await owner.page.request.patch(profile, {
      headers: await patchHeaders(owner), data: { studentProfile: studentDeclaration(studentName) },
    });
    expect(update.status()).toBe(200);
    const saved = await Promise.all([saveAddress(owner.page, firstAddress), saveAddress(second, secondAddress)]);
    expect(saved.map(result => result.receipt.status())).toEqual([200, 200]);
    const returned = await Promise.all(saved.map(result => result.receipt.json()));
    const current = await (await read(owner)).json();
    expect(returned.map(result => result.default_address_id)).toContain(current.default_address_id);
    const currentAddress = current.user_addresses.find(row => row.id === current.default_address_id);
    const { rows } = await live.profile.operator.query(
      'SELECT user_id,latitude::float8 AS latitude FROM public.user_addresses WHERE id=$1', [currentAddress.id],
    );
    expect(rows).toEqual([{ user_id: owner.id, latitude: currentAddress.address_line === firstAddress ? 10.7721 : 10.7722 }]);
    expect(await (await read(other)).json()).toMatchObject({ default_address_id: null, user_addresses: [] });
    const documentBefore = await second.evaluate(() => performance.timeOrigin);
    await second.getByRole('link', { name: 'Đăng tin tìm lớp', exact: true }).filter({ visible: true }).first().click();
    await expect(second).toHaveURL(url => url.pathname === '/learner/post-class');
    expect(await second.evaluate(() => performance.timeOrigin)).toBe(documentBefore);
    await expect(second.getByText(currentAddress.address_line, { exact: true })).toBeVisible({ timeout: 4_000 });
    await expect(second.getByLabel(/Họ tên học viên thực tế/)).toHaveValue(studentName, { timeout: 4_000 });
  } finally { await second.close(); }
});

test('TF-LEARNER-01 uses the resolved default when posting an in-person class through the desktop Website', { timeout: 60_000 }, async () => {
  await owner.page.goto('/learner/profile');
  const saved = await saveAddress(owner.page, firstAddress);
  expect(saved.receipt.status()).toBe(200);
  const { default_address_id: addressId } = await saved.receipt.json();
  const result = await submitClass(owner.page, 'Lớp tại địa chỉ mới của học viên');
  expect(result.request().postDataJSON()).toMatchObject({ addressId, format: 'in_person', feePerSessionMinor: fee });
  const { id } = await result.json();
  const { rows } = await live.profile.operator.query(`SELECT p.learner_id,p.address_id,a.latitude::float8 AS latitude,a.longitude::float8 AS longitude
    FROM public.class_posts p JOIN public.user_addresses a ON a.id=p.address_id WHERE p.id=$1`, [id]);
  expect(rows).toEqual([{ learner_id: owner.id, address_id: addressId, latitude: 10.7721, longitude: 106.6884 }]);
});

test('TF-LEARNER-04 opens an exact direct request and sends the same server-owned address', { timeout: 55_000 }, async () => {
  const { page } = owner;
  const expected = await (await read(owner)).json();
  const address = expected.user_addresses.find(row => row.id === expected.default_address_id);
  await page.goto('/requests/new?' + new URLSearchParams({ tutor: offering.tutorId, offering: offering.id }));
  await expect(page).toHaveURL(url => url.pathname === '/tutors/' + offering.tutorId && url.searchParams.get('offering') === offering.id, { timeout: 5_000 });
  const requestForm = page.locator('#profile-request');
  await expect(requestForm.getByText(offeringTitle, { exact: true })).toBeVisible();
  await expect(requestForm.getByText(address.address_line, { exact: true })).toBeVisible({ timeout: 4_000 });
  await page.locator('#profile-calendar').getByRole('checkbox', { name: /18:00/ }).check();
  await page.getByLabel(/Mong muốn học tập/).fill('Luyện đại số tại địa chỉ vừa cập nhật trong hồ sơ.');
  const sent = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/requests');
  await page.getByRole('button', { name: 'Gửi yêu cầu học', exact: true }).click();
  const reply = await sent;
  expect(reply.status()).toBe(201);
  expect(reply.request().postDataJSON()).toMatchObject({
    addressId: address.id, offeringId: offering.id, scheduleSlotIds: [offering.slot], format: 'in_person',
  });
  const { id, status, feePerSessionMinor } = await reply.json();
  expect({ status, feePerSessionMinor }).toEqual({ status: 'pending', feePerSessionMinor: fee });
  await expect(page).toHaveURL(url => url.pathname === '/requests/' + id);
  const { rows } = await live.profile.operator.query(
    'SELECT learner_id,address_id,offering_id FROM public.tutoring_requests WHERE id=$1', [id],
  );
  expect(rows).toEqual([{ learner_id: owner.id, address_id: address.id, offering_id: offering.id }]);
});

test('LRN-10 posts online without any address and shows the error when the source rejects the save', { timeout: 65_000 }, async () => {
  const { page } = other;
  const title = 'Lớp trực tuyến không cần địa chỉ';
  await page.goto('/learner/profile');
  const classes = url => url.pathname === '/api/classes';
  const unavailable = route => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, json: { statusCode: 500, message: 'Không lưu được lớp học.', requestId: randomUUID() } })
    : route.continue();
  await page.route(classes, unavailable);
  try {
    const failed = await submitClass(page, title, { online: true, failed: true });
    expect(failed.request().postDataJSON()).not.toHaveProperty('addressId');
    await expect(page.getByRole('alert').filter({ hasText: /Không lưu được lớp học/ })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === '/learner/post-class');
    const row = await live.profile.operator.query('SELECT id FROM public.class_posts WHERE title=$1', [title]);
    expect(row.rows).toEqual([]);
  } finally { await page.unroute(classes, unavailable); }
  const result = await confirmClass(page, title);
  expect(result.request().postDataJSON()).toMatchObject({ format: 'online' });
  expect(result.request().postDataJSON()).not.toHaveProperty('addressId');
  expect(result.status()).toBe(201);
  const { id } = await result.json();
  await expect(page).toHaveURL(url => url.pathname === '/learner/classes/' + id);
  const { rows } = await live.profile.operator.query('SELECT learner_id,address_id FROM public.class_posts WHERE id=$1', [id]);
  expect(rows).toEqual([{ learner_id: other.id, address_id: null }]);
});
