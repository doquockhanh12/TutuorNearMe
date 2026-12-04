import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRewardPoolSummary,
  detectSameSubjectOrUidConflict,
  detectSchoolConflict,
  evaluatePasswordStrength,
  evaluatePrimaryCurriculumGuard,
  isAdultAtVietnamDate,
  localDateKey,
  summarizeCharityFundPool,
  validateTutorOccupationProfile,
  weekDates,
} from '../src/shared/webSsotBridge.js';

test('Legal 18+ age check rejects minors and accepts adults at Vietnam UTC+7 date', () => {
  assert.equal(isAdultAtVietnamDate('2004-05-12', new Date('2026-11-29T00:00:00Z')), true);
  assert.equal(isAdultAtVietnamDate('2012-01-01', new Date('2026-11-29T00:00:00Z')), false);
});

test('4-branch tutor occupation profile enforces school tree ID for teachers & free-text for other', () => {
  const badTeacher = validateTutorOccupationProfile({ occupationType: 'active_school_teacher', schoolIds: [] });
  assert.equal(badTeacher.ok, false);

  const okOther = validateTutorOccupationProfile({
    occupationType: 'other',
    customOccupation: 'Kỹ sư AI',
    customWorkplace: 'Trung tâm Đổi mới Sáng tạo',
  });
  assert.equal(okOther.ok, true);
});

test('Primary curriculum guard blocks Grade 1-5 general subjects but allows arts/sports/skills', () => {
  const blockedMath = evaluatePrimaryCurriculumGuard({ subjectName: 'Toán', grades: ['Lớp 4'] });
  assert.equal(blockedMath.blocked, true);

  const allowedPiano = evaluatePrimaryCurriculumGuard({ subjectName: 'Piano', grades: ['Lớp 4'] });
  assert.equal(allowedPiano.blocked, false);
});

test('Same school conflict and same auth UID / eKYC subject conflict fail closed', () => {
  assert.equal(
    detectSchoolConflict({ tutorSchoolIds: ['sch-hcm-thpt-nguyenthiminhkhai'], studentSchoolId: 'sch-hcm-thpt-nguyenthiminhkhai' }).conflict,
    true,
  );
  assert.equal(
    detectSameSubjectOrUidConflict({ learnerAuthUid: 'u1', tutorAuthUid: 'u1' }).conflict,
    true,
  );
});

test('Single-week schedule filtering converts weekDates Date objects cleanly via localDateKey', () => {
  const keys = weekDates(0, new Date('2026-11-25T12:00:00+07:00')).map(localDateKey);
  assert.equal(keys.length, 7);
  assert.equal(keys[0], '2026-11-23');
  assert.equal(keys[6], '2026-11-29');
});

test('Charity fund pool & Rewards V2.0 summaries aggregate valid positive VND amounts', () => {
  const charity = summarizeCharityFundPool(null);
  assert.ok(charity.totalAllocatedMinor > 0);
  const poolSummary = computeRewardPoolSummary({ rankCode: 'standard', cycles: [] });
  assert.equal(typeof poolSummary.totalQualifiedWeeks, 'number');
  assert.equal(typeof poolSummary.unconsumedQualifiedWeeks, 'number');
  assert.equal(evaluatePasswordStrength('StrongPass123', 8).ok, true);
  assert.equal(evaluatePasswordStrength('weak', 8).ok, false);
});
