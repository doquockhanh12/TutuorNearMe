import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLIANCE_BLOCK_MESSAGES,
  DATA_COLLECTION_NOTICE,
  EDUCATION_LAW_REFS,
  OFFICIAL_LEGAL_DOCUMENTS,
  PLATFORM_POLICY_SECTIONS,
  REWARDS_V2_ARTICLES,
  TERMS_OF_SERVICE_ARTICLES,
  buildLearnerCommitmentDocument,
  buildTutorCommitmentDocument,
} from '../src/data/legalPolicyDocuments.js';
import {
  SCHOOL_CATALOG_NODES,
  SCHOOL_TREE_GROUPS,
  TUTOR_OCCUPATION_TYPES,
  detectSameSubjectOrUidConflict,
  detectSchoolConflict,
  evaluatePrimaryCurriculumGuard,
  getSchoolTreeByGroups,
  isAdultAtVietnamDate,
  isK12GeneralStudentGrade,
  validateTutorOccupationProfile,
} from '../src/data/schoolCatalog.js';

test('LGC-01: SSOT contains all 10 Terms, Parts B-G, 15 Rewards V2.0 articles, 14 official laws, and verbatim block copy', () => {
  assert.equal(TERMS_OF_SERVICE_ARTICLES.length, 10);
  assert.deepEqual(
    PLATFORM_POLICY_SECTIONS.map((s) => s.code),
    ['B', 'C', 'D', 'E', 'F', 'G'],
  );
  assert.equal(REWARDS_V2_ARTICLES.length, 15);
  assert.equal(OFFICIAL_LEGAL_DOCUMENTS.length, 14);
  assert.equal(EDUCATION_LAW_REFS.length, 3);
  assert.ok(OFFICIAL_LEGAL_DOCUMENTS.every((d) => d.url.startsWith('https://vanban.chinhphu.vn/')));

  // Verbatim compliance block messages (API 4.19.2)
  assert.equal(
    COMPLIANCE_BLOCK_MESSAGES.PRIMARY_CURRICULUM_NOT_ALLOWED.message,
    'TutorNearMe không cho phép dạy thêm nội dung chương trình phổ thông cho học sinh tiểu học theo phạm vi Điều 4',
  );
  assert.equal(
    COMPLIANCE_BLOCK_MESSAGES.SCHOOL_CONFLICT.message,
    'Không thể ghép giáo viên với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích của TutorNearMe, tham chiếu khoản 2 Điều 4',
  );
  assert.ok(DATA_COLLECTION_NOTICE.lawRef.includes('91/2025/QH15'));

  // Verbatim commitments include Mẫu 03 disclaimer for Tutor and eKYC readonly note for Learner
  const tutorCommit = buildTutorCommitmentDocument({
    legalFullName: 'Phạm Hoàng Nam',
    occupationDisplay: 'Kỹ sư phần mềm',
    workplaceDisplay: 'Công ty Giải pháp Số ABC',
  });
  assert.equal(tutorCommit.clauses.length, 7);
  assert.ok(tutorCommit.disclaimer.includes('không phải Mẫu số 03'));
  assert.equal(tutorCommit.fields.find((f) => f.label === 'Chức vụ / Nghề nghiệp').value, 'Kỹ sư phần mềm');

  const learnerCommit = buildLearnerCommitmentDocument({
    legalFullName: 'Nguyễn Thị Lan Anh',
    accountId: 'ACC-L1',
  });
  assert.ok(learnerCommit.body.includes('từ đủ 18 tuổi'));
  assert.ok(learnerCommit.body.includes('trẻ từ đủ 7 tuổi'));
});

test('LGC-02: Tutor 4-branch occupation model — 3 fixed branches enforce catalog tree, Khác accepts free-text without schoolId', () => {
  assert.equal(TUTOR_OCCUPATION_TYPES.length, 4);
  assert.equal(SCHOOL_TREE_GROUPS.length, 6);

  // 1. Sinh viên: valid university schoolId
  const studentOk = validateTutorOccupationProfile({
    occupationType: 'student',
    schoolId: 'sch-uni-hcm-uit',
    specialty: 'Công nghệ thông tin',
  });
  assert.equal(studentOk.ok, true);
  assert.equal(studentOk.normalized.workplaceSource, 'catalog_tree');
  assert.equal(studentOk.normalized.occupationLabel, 'Sinh viên');

  // Reject category group node selected directly
  const groupRejected = validateTutorOccupationProfile({
    occupationType: 'student',
    schoolId: 'university',
    specialty: 'CNTT',
  });
  assert.equal(groupRejected.ok, false);

  // Reject wrong group (high school for university_lecturer)
  const wrongGroup = validateTutorOccupationProfile({
    occupationType: 'university_lecturer',
    schoolId: 'sch-hs-hcm-le-hong-phong',
    specialty: 'Toán',
  });
  assert.equal(wrongGroup.ok, false);

  // Reject archived schoolId
  const archivedRejected = validateTutorOccupationProfile({
    occupationType: 'active_school_teacher',
    schoolIds: ['sch-sec-hcm-le-quy-don-legacy'],
    specialty: 'Toán THCS',
  });
  assert.equal(archivedRejected.ok, false);

  // 4. Nhánh Khác: accepts university or home business free-text WITHOUT schoolId and NEVER displays just "Khác"
  const otherUniOk = validateTutorOccupationProfile({
    occupationType: 'other',
    customOccupation: 'Chuyên gia luyện thi IELTS',
    customWorkplace: 'Đại học RMIT Việt Nam & Tự kinh doanh tại nhà',
  });
  assert.equal(otherUniOk.ok, true);
  assert.equal(otherUniOk.normalized.schoolId, null);
  assert.equal(otherUniOk.normalized.workplaceSource, 'free_text');
  assert.equal(otherUniOk.normalized.occupationLabel, 'Chuyên gia luyện thi IELTS');
  assert.notEqual(otherUniOk.normalized.occupationLabel, 'Khác');

  // Whitespace-only rejected for Khác
  const otherWhitespace = validateTutorOccupationProfile({
    occupationType: 'other',
    customOccupation: '   ',
    customWorkplace: 'Công ty ABC',
  });
  assert.equal(otherWhitespace.ok, false);
});

test('LGC-03: Bidirectional branch switch preserves declaredGeneralSchoolIds & blocks missing fields on new branch', () => {
  const teacher = validateTutorOccupationProfile({
    occupationType: 'active_school_teacher',
    schoolIds: ['sch-sec-hcm-le-quy-don', 'sch-hs-hcm-gia-dinh'],
    specialty: 'Toán THCS',
    schoolType: 'Công lập',
  });
  assert.equal(teacher.ok, true);
  assert.equal(teacher.normalized.declaredGeneralSchoolIds.length, 2);

  // Switching Teacher -> Khác without filling new fields MUST fail (old data must NOT fill new branch)
  const switchIncomplete = validateTutorOccupationProfile(
    { occupationType: 'other' },
    teacher.normalized,
  );
  assert.equal(switchIncomplete.ok, false);

  // Switching Teacher -> Khác with valid free-text MUST preserve declaredGeneralSchoolIds
  const switchValid = validateTutorOccupationProfile(
    {
      occupationType: 'other',
      customOccupation: 'Kỹ sư dữ liệu',
      customWorkplace: 'Công ty Phần mềm Việt',
    },
    teacher.normalized,
  );
  assert.equal(switchValid.ok, true);
  assert.deepEqual(switchValid.normalized.declaredGeneralSchoolIds, [
    'sch-sec-hcm-le-quy-don',
    'sch-hs-hcm-gia-dinh',
  ]);
});

test('LGC-04: Primary curriculum guard blocks general subjects for Lớp 1-5 and allows arts/sports/life-skills', () => {
  const blockedMath = evaluatePrimaryCurriculumGuard({
    subjectName: 'Toán học',
    grades: ['Lớp 3', 'Lớp 6'],
  });
  assert.equal(blockedMath.blocked, true);
  assert.equal(blockedMath.code, 'PRIMARY_CURRICULUM_NOT_ALLOWED');
  assert.deepEqual(blockedMath.blockedGrades, ['Lớp 3']);

  const allowedMiddle = evaluatePrimaryCurriculumGuard({
    subjectName: 'Toán học',
    grades: ['Lớp 6', 'Lớp 7'],
  });
  assert.equal(allowedMiddle.blocked, false);

  const allowedPiano = evaluatePrimaryCurriculumGuard({
    subjectName: 'Piano (Năng khiếu)',
    grades: ['Lớp 2'],
  });
  assert.equal(allowedPiano.blocked, false);
  assert.equal(allowedPiano.curriculumType, 'arts_sports_skills');
});

test('LGC-05: SCHOOL_CONFLICT handles multi-school + archived alias/successor, SAME_AUTH_UID, and >= 18 VN age check', () => {
  // Direct conflict
  const directConflict = detectSchoolConflict({
    tutorSchoolIds: ['sch-sec-hcm-le-quy-don', 'sch-hs-hcm-gia-dinh'],
    studentSchoolId: 'sch-sec-hcm-le-quy-don',
  });
  assert.equal(directConflict.conflict, true);
  assert.equal(directConflict.code, 'SCHOOL_CONFLICT');

  // Legacy archived school -> successor alias conflict
  const aliasConflict = detectSchoolConflict({
    tutorSchoolIds: ['sch-sec-hcm-le-quy-don-legacy'],
    studentSchoolId: 'sch-sec-hcm-le-quy-don',
    catalog: SCHOOL_CATALOG_NODES,
  });
  assert.equal(aliasConflict.conflict, true);
  assert.equal(aliasConflict.matchedSchoolId, 'sch-sec-hcm-le-quy-don');

  // Non-conflicting schools
  const noConflict = detectSchoolConflict({
    tutorSchoolIds: ['sch-hs-hcm-gia-dinh'],
    studentSchoolId: 'sch-sec-hcm-le-quy-don',
  });
  assert.equal(noConflict.conflict, false);

  // SAME_AUTH_UID & same eKYC subject
  assert.equal(
    detectSameSubjectOrUidConflict({ learnerAuthUid: 'uid-1', tutorAuthUid: 'uid-1' }).code,
    'SAME_AUTH_UID',
  );
  assert.equal(
    detectSameSubjectOrUidConflict({
      learnerAuthUid: 'uid-1',
      tutorAuthUid: 'uid-2',
      learnerEkycSubjectHash: 'ekyc-abc',
      tutorEkycSubjectHash: 'ekyc-abc',
    }).code,
    'SAME_AUTH_UID',
  );

  // Vietnam UTC+7 adult check (>= 18)
  const refNow = new Date('2026-11-27T12:00:00+07:00');
  assert.equal(isAdultAtVietnamDate('2008-11-27', refNow), true);
  assert.equal(isAdultAtVietnamDate('2008-11-28', refNow), false);
  assert.equal(isK12GeneralStudentGrade('Lớp 8'), true);
  assert.equal(isK12GeneralStudentGrade('Người đi làm'), false);

  // School tree excludes archived records from active selection
  const secTree = getSchoolTreeByGroups(['secondary'], 'Lê Quý Đôn');
  assert.equal(secTree.length, 1);
  assert.ok(secTree[0].items.every((item) => item.status === 'active'));
});

test('LGC-06: UI components strip internal draft caveats, spec/API codes, and pre-triggered primary alerts', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const webSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
  const auditedUiFiles = [
    'components/ComplianceBlockBanner.jsx',
    'components/SequentialConsentModal.jsx',
    'components/TutorOccupationFieldset.jsx',
    'features/auth/RegistrationPage.jsx',
    'features/auth/OnboardingPage.jsx',
    'features/charity/CharityFundPage.jsx',
    'features/learner/LearnerPostClass.jsx',
    'features/learner/LearnerStudentProfileCard.jsx',
    'features/public/LegalPoliciesPage.jsx',
    'features/tutor/TutorOccupationProfileCard.jsx',
    'features/tutor/TutorPostClass.jsx',
    'features/tutor/TutorRewardsPage.jsx',
  ];

  const forbiddenVisibleLeaks = [
    'INTERNAL_DRAFT_NOTICE',
    'LEGAL_BASELINE_DATE',
    'API 4.19',
    'CHUẨN AUTH V5',
    'AUTH V5.0',
    'LC-AUD-07',
    'eKYC VERIFIED',
    '<code>schoolId</code>',
    'NGOẠI LỆ ĐIỀU 4',
    'Cập nhật hồ sơ 4 nhánh',
    'SANDBOX DEMO',
    'Thông tin minh bạch',
  ];

  for (const rel of auditedUiFiles) {
    const raw = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    // Strip code comments and JSX block comments so only rendered UI / runtime strings are checked
    const uiMarkup = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    for (const token of forbiddenVisibleLeaks) {
      assert.equal(
        uiMarkup.toLowerCase().includes(token.toLowerCase()),
        false,
        `${rel} must not expose internal spec/draft token "${token}" in UI`,
      );
    }
  }

  const tutorPostSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorPostClass.jsx'), 'utf8');
  assert.doesNotMatch(
    tutorPostSrc,
    /primaryGuard\.blocked\s*\|\|\s*primaryLockNotice\s*\|\|\s*isPrimaryLockedOnUi/,
    'TutorPostClass must not pre-trigger PRIMARY_CURRICULUM_NOT_ALLOWED banner on load',
  );

  const learnerPostSrc = fs.readFileSync(path.join(webSrc, 'features/learner/LearnerPostClass.jsx'), 'utf8');
  assert.doesNotMatch(
    learnerPostSrc,
    /code="SCHOOL_CONFLICT & SAME_AUTH_UID"/,
    'LearnerPostClass must not show permanent SCHOOL_CONFLICT banner',
  );

  const tutorWalletSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorWallet.jsx'), 'utf8');
  assert.doesNotMatch(tutorWalletSrc, /Chính sách giải ngân production đang chờ duyệt/);
});
