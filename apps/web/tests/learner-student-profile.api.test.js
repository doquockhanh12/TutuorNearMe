import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './v4/s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const school = {
  schoolId: '10100000-0000-4000-8000-000000000002',
  schoolName: 'Trường THCS kiểm thử', administrativeArea: 'Hà Nội', isSelectable: true,
};
const levels = [
  { id: 'middle', code: 'MIDDLE', name: 'THCS', is_selectable: false },
  { id: '10200000-0000-4000-8000-000000000008', parent_id: 'middle', name: 'Lớp 8', is_selectable: true },
  { id: 'high', code: 'HIGH', name: 'THPT', is_selectable: false },
  { id: '10200000-0000-4000-8000-000000000010', parent_id: 'high', name: 'Lớp 10', is_selectable: true },
];

async function openProfile(initial = null) {
  const session = await scenario(browser, { role: 'learner' });
  const { context, page } = session;
  const writes = [];
  let studentProfile = initial;
  await context.route('**/api/catalog/**', route => {
    const url = new URL(route.request().url());
    const group = url.searchParams.get('group');
    const values = {
      'education-levels': levels,
      disciplines: [{ name: 'Toán học', level_scheme: 'academic' }],
      'skill-levels': [],
      schools: { data: group === 'LOWER_SECONDARY' ? [school] : [], meta: { hasMore: false } },
    };
    return route.fulfill({ json: values[url.pathname.split('/').at(-1)] });
  });
  await context.route('**/api/learners/me/profile', route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (body.studentProfile?.fullName === 'Bị từ chối') {
        return route.fulfill({ status: 400, json: { code: 'INVALID_LEARNER_STUDENT_PROFILE' } });
      }
      studentProfile = { ...body.studentProfile, schoolStatus: 'active', schoolName: school.schoolName };
    }
    return route.fulfill({ json: { registrantName: 'Chủ tài khoản', studentProfile } });
  });
  await page.goto('/learner/profile');
  const card = page.getByTestId('learner-student-profile-card');
  return { ...session, card, writes };
}

test('student profile persists the API school, restores on reload and fills a separate class declaration', async () => {
  const { page, card, context, writes } = await openProfile();
  try {
    const name = card.getByRole('textbox', { name: 'Họ tên học viên thực tế' });
    await expect(name).toHaveValue('');
    await name.fill('Học sinh kiểm thử');
    await card.getByRole('combobox', { name: 'Khối lớp thực tế' }).selectOption({ label: 'Lớp 8' });
    await card.getByRole('checkbox', { name: /chưa đủ 18 tuổi/ }).check();
    const select = card.getByRole('combobox', { name: /Chọn trường học viên/ });
    await select.selectOption(school.schoolId);
    await card.getByRole('checkbox', { name: /Tôi có quyền/ }).check();
    await card.getByRole('button', { name: 'Lưu hồ sơ học viên' }).click();
    await expect(card.getByRole('status')).toContainText('Đã lưu');
    assert.deepEqual(writes, [{ studentProfile: {
      fullName: 'Học sinh kiểm thử', ageCategory: 'minor', schoolAttendance: 'enrolled',
      educationLevelId: levels[1].id, schoolId: school.schoolId,
      authorizedToEnroll: true, voluntaryParticipation: true, guardianConsent: true,
    } }]);
    await page.reload();
    await expect(name).toHaveValue('Học sinh kiểm thử');
    await expect(select).toHaveValue(school.schoolId);
    await page.goto('/learner/post-class');
    await page.locator('#learner-student-name').fill('Giá trị tạm');
    await page.getByTestId('autofill-student-profile-btn').click();
    await expect(page.locator('#learner-student-name')).toHaveValue('Học sinh kiểm thử');
    await expect(page.locator('#class-grade')).toHaveValue('Lớp 8');
    await expect(page.getByRole('combobox', { name: /Chọn trường học viên/ })).toHaveValue(school.schoolId);
    await expect(page.getByTestId('learner-guardian-consent-checkbox')).not.toBeChecked();
  } finally { await context.close(); }
});

test('student profile drops incompatible schools and reports rejected saves without success', async () => {
  const { card, context, writes } = await openProfile({
    fullName: 'Học sinh', schoolAttendance: 'enrolled', educationLevelId: levels[1].id,
    schoolId: school.schoolId, schoolName: school.schoolName, schoolStatus: 'active',
  });
  try {
    const grade = card.getByRole('combobox', { name: 'Khối lớp thực tế' });
    await grade.selectOption({ label: 'Lớp 10' });
    await expect(card.getByRole('combobox', { name: /Chọn trường học viên/ })).toHaveValue('');
    await grade.selectOption({ label: 'Không áp dụng' });
    await card.getByRole('textbox', { name: 'Họ tên học viên thực tế' }).fill('Bị từ chối');
    await card.getByRole('checkbox', { name: /Tôi có quyền/ }).check();
    await card.getByRole('button', { name: 'Lưu hồ sơ học viên' }).click();
    await expect(card.getByRole('alert')).toContainText('Vui lòng kiểm tra');
    await expect(card.getByRole('status')).toHaveCount(0);
    assert.deepEqual(writes, [{ studentProfile: {
      fullName: 'Bị từ chối', ageCategory: 'adult', schoolAttendance: 'not_enrolled',
      authorizedToEnroll: true, voluntaryParticipation: true,
    } }]);
  } finally { await context.close(); }
});
