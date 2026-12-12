import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const classes = '/api/classes';
const profile = '/api/learners/me/profile';
const registrant = 'Người đăng ký kiểm thử tổng hợp';
const displayName = 'Tên hiển thị kiểm thử tổng hợp';
const subject = 'Đại số kiểm thử khai báo học viên';
const savedStudent = 'Học viên mặc định tổng hợp';
const source = 'https://schools.example.test/s2-post-student';
const fee = '180000';
const nativeFetch = globalThis.fetch;
const contexts = [];
let live, browser, learner, tutor, outsider, disciplineId, levels, schools, defaultDeclaration;

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Student declaration fixture denied an outbound request');
    }
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  const { rows: [discipline] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-post-student','academic') RETURNING id",
    [subject],
  );
  disciplineId = discipline.id;
  await db.query(`INSERT INTO tnm_private.education_content_classifications(discipline_id,classification,source_ref,revision)
    VALUES($1,'general_curriculum',$2,1)`, [disciplineId, source]);
  const { rows } = await db.query(
    "SELECT id,code,name FROM public.education_levels WHERE is_active AND is_selectable AND code=ANY($1::text[])",
    [['GRADE_3', 'GRADE_7', 'GRADE_8', 'WORKING_ADULT']],
  );
  levels = Object.fromEntries(rows.map(row => [row.code, row]));
  assert.deepEqual(Object.keys(levels).sort(), ['GRADE_3', 'GRADE_7', 'GRADE_8', 'WORKING_ADULT']);
  const school = async (schoolName, group, status = 'active') => (await db.query(`
    INSERT INTO tnm_private.school_catalog(school_name,school_levels,school_type,administrative_area,status,source_ref)
    VALUES ($1,ARRAY[$2]::text[],'PUBLIC','Khu vực tổng hợp',$3,$4)
    RETURNING id, school_name AS "schoolName", revision`, [schoolName, group, status, source])).rows[0];
  schools = {
    saved: await school('Trường mặc định THCS tổng hợp', 'LOWER_SECONDARY'),
    selected: await school('Trường đổi THCS tổng hợp', 'LOWER_SECONDARY'),
    primary: await school('Trường Tiểu học tổng hợp', 'PRIMARY'),
    archived: await school('Trường THCS lưu trữ tổng hợp', 'LOWER_SECONDARY', 'archived'),
    mismatched: await school('Trường THPT khác cấp tổng hợp', 'UPPER_SECONDARY'),
  };
  const account = await seedAccount(db, 'learner', registrant, 571);
  const { rows: [identity] } = await db.query(
    'UPDATE public.users SET display_name=$2 WHERE id=$1 RETURNING legal_name, identity_verification_status',
    [account.id, displayName],
  );
  expect(identity).toEqual({ legal_name: registrant, identity_verification_status: 'verified' });
  learner = await open(account, 'learner');
  tutor = await open(await seedAccount(db, 'tutor', 'Gia sư xem tin tổng hợp', 572), 'tutor');
  outsider = await open(await seedAccount(db, 'learner', 'Người học khác tổng hợp', 573), 'learner');
  defaultDeclaration = enrolled(savedStudent, levels.GRADE_7.id, schools.saved.id);
  const profileSaved = await learner.page.request.patch(profile, {
    data: { studentProfile: defaultDeclaration }, headers: await mutationHeaders(learner),
  });
  expect(profileSaved.status()).toBe(200);
});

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

async function open(account, role) {
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/find-students' : '/learner/my-classes');
  return { account, page, headers };
}

async function mutationHeaders(actor) {
  const response = await get(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken };
}

const get = (actor, url, params) => actor.page.request.get(url, { params, headers: actor.headers });
const enrolled = (fullName, educationLevelId, schoolId) => ({
  fullName, ageCategory: 'minor', schoolAttendance: 'enrolled', educationLevelId, schoolId,
  authorizedToEnroll: true, voluntaryParticipation: true, guardianConsent: true,
});
const notEnrolled = (fullName, educationLevelId) => ({
  fullName, ageCategory: 'adult', schoolAttendance: 'not_enrolled', educationLevelId,
  authorizedToEnroll: true, voluntaryParticipation: true,
});
const input = (title, level, studentDeclaration) => ({
  operationId: randomUUID(), title, disciplineId, educationLevelIds: [level], format: 'online',
  learningGoal: 'Luyện tập đại số và trình bày lời giải với tình huống tổng hợp.',
  sessionMinutes: 45, feePerSessionMinor: fee,
  schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '16:00' }] },
  studentDeclaration,
});

async function persistedDeclaration(id) {
  const { rows: [row] } = await live.profile.operator.query(`
    SELECT d.declaration, p.learner_id::text AS "learnerId"
    FROM tnm_private.class_post_student_declarations d JOIN public.class_posts p ON p.id=d.class_post_id
    WHERE d.class_post_id=$1`, [id]);
  return row;
}

function excludesPrivateDeclaration(data, declaration) {
  expect(data).not.toHaveProperty('studentDeclaration');
  const visible = JSON.stringify(data);
  expect(visible).not.toContain(declaration.fullName);
  if (declaration.schoolId) expect(visible).not.toContain(declaration.schoolId);
  expect(visible).not.toContain(registrant);
}

test('LRN-11 persists separate declarations, preserves defaults, validates school and primary restrictions, and keeps public reads private', { timeout: 110000 }, async () => {
  const headers = await mutationHeaders(learner);
  const publish = data => learner.page.request.post(classes, { data, headers });
  const minors = enrolled('Học viên theo học tổng hợp', levels.GRADE_8.id, schools.selected.id);
  const adult = notEnrolled('Học viên đã đi làm tổng hợp', levels.WORKING_ADULT.id);
  const first = input('Luyện đại số cho học sinh THCS', levels.GRADE_8.id, minors);
  const next = input('Ôn tập đại số cho công việc', levels.WORKING_ADULT.id, adult);
  for (const payload of [first, next]) {
    const posted = await publish(payload);
    const receipt = await posted.json();
    expect(posted.status(), String(receipt.message || receipt.code || 'class creation')).toBe(201);
    expect(receipt).toMatchObject({ id: expect.any(String), status: 'open', moderation_status: 'approved' });
    excludesPrivateDeclaration(receipt, payload.studentDeclaration);
    const id = receipt.id;
    const repeat = await publish(payload);
    expect(repeat.status()).toBe(201);
    expect(await repeat.json()).toEqual(receipt);
    expect((await publish({ ...payload, studentDeclaration: { ...payload.studentDeclaration, fullName: 'Học viên khác tổng hợp' } })).status()).toBe(409);
    const row = await persistedDeclaration(id);
    expect(row.learnerId).toBe(learner.account.id);
    expect(row.declaration).toMatchObject(payload.studentDeclaration);
    if (!payload.studentDeclaration.schoolId) {
      expect(row.declaration).not.toHaveProperty('schoolId');
      expect(row.declaration).not.toHaveProperty('guardianConsent');
    }
    const owner = await get(learner, `${classes}/${id}`);
    expect(owner.status()).toBe(200);
    expect(owner.headers()['cache-control']).toBe('private, no-store');
    expect(await owner.json()).toMatchObject({
      id, studentDeclaration: payload.studentDeclaration, registrantName: registrant,
    });
    expect((await get(outsider, `${classes}/${id}`)).status()).toBe(404);
    const publicDetail = await get(tutor, `${classes}/${id}`);
    expect(publicDetail.status()).toBe(200);
    excludesPrivateDeclaration(await publicDetail.json(), payload.studentDeclaration);
    const search = await get(tutor, classes, { q: payload.title });
    expect(search.status()).toBe(200);
    const result = await search.json();
    expect(result.data.map(item => item.id)).toEqual([id]);
    excludesPrivateDeclaration(result.data[0], payload.studentDeclaration);
  }

  for (const invalid of [
    { ...minors, schoolId: undefined }, { ...minors, schoolId: schools.archived.id },
    { ...minors, schoolId: schools.mismatched.id }, { ...minors, guardianConsent: undefined },
    { ...adult, schoolId: schools.selected.id },
  ]) {
    const denied = await publish(input('Khai báo học viên không hợp lệ', invalid.educationLevelId, invalid));
    expect(denied.status()).toBe(400);
    expect(await denied.json()).toMatchObject({ requestId: expect.any(String) });
  }
  const primary = enrolled('Học viên tiểu học tổng hợp', levels.GRADE_3.id, schools.primary.id);
  const prohibited = await publish(input('Môn phổ thông ở cấp tiểu học', levels.GRADE_3.id, primary));
  expect(prohibited.status()).toBe(409);
  expect(await prohibited.json()).toMatchObject({ code: 'PRIMARY_CURRICULUM_NOT_ALLOWED' });

  const storedDefault = await get(learner, profile);
  expect(storedDefault.status()).toBe(200);
  expect((await storedDefault.json()).studentProfile).toMatchObject(defaultDeclaration);
  const { rows: [counts] } = await live.profile.operator.query(`
    SELECT count(*)::int AS posts, count(d.class_post_id)::int AS declarations FROM public.class_posts c
    LEFT JOIN tnm_private.class_post_student_declarations d ON d.class_post_id=c.id WHERE c.learner_id=$1`, [learner.account.id]);
  expect(counts).toEqual({ posts: 2, declarations: 2 });
});

test('LRN-11 desktop autofills saved details, uses a school from the active API catalog, and writes edited details', { timeout: 60000 }, async () => {
  const page = learner.page;
  const title = 'Kiểm tra trường học viên qua Website';
  await page.goto('/learner/post-class');
  await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
  await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
  await expect(page.getByText(registrant, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Điền từ hồ sơ học viên' }).click();
  const fullName = page.getByLabel(/Họ tên học viên thực tế/);
  const grade = page.getByRole('combobox', { name: /Khối lớp học viên/ });
  await expect(fullName).toHaveValue(savedStudent);
  await expect(grade).toHaveValue(levels.GRADE_7.name);
  await fullName.fill('Học viên sửa tên qua Website');
  await grade.selectOption({ label: levels.GRADE_8.name });
  await page.getByRole('searchbox', { name: 'Tìm trường', exact: true }).fill('tổng hợp');
  const school = page.getByRole('combobox', { name: /Chọn trường học viên đang theo học/ });
  await expect(school.locator('option').filter({ hasText: schools.selected.schoolName })).toHaveCount(1);
  await expect(school.locator('option').filter({ hasText: schools.archived.schoolName })).toHaveCount(0);
  await expect(school.locator('option').filter({ hasText: schools.mismatched.schoolName })).toHaveCount(0);
  await school.selectOption(schools.selected.id);
  await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
  await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  await page.getByLabel(/Học phí cố định/).fill(fee);
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Luyện giải bài tập với dữ liệu mẫu trên trình duyệt.');
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: title });
  await dialog.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
  const mutation = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === classes);
  await dialog.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
  const response = await mutation;
  expect(response.status()).toBe(201);
  const expected = enrolled('Học viên sửa tên qua Website', levels.GRADE_8.id, schools.selected.id);
  expect(response.request().postDataJSON()).toMatchObject({ studentDeclaration: expected });
  const { id } = await response.json();
  await expect(page).toHaveURL(url => url.pathname === `/learner/classes/${id}`);
  const persisted = await persistedDeclaration(id);
  expect(persisted.declaration).toMatchObject(expected);
});
