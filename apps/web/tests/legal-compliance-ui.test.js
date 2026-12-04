import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMINISTRATIVE_DOCUMENTS,
  COMPLIANCE_BLOCK_MESSAGES,
  DATA_COLLECTION_NOTICE,
  EDUCATION_LAW_REFS,
  FORM_03_TEACHER_REPORT,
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

test('LGC-01: SSOT contains all 15 Terms (V2.0), Parts B-G, 15 Rewards V2.0 articles, 26 official laws, and 7 real .docx admin documents', () => {
  assert.equal(TERMS_OF_SERVICE_ARTICLES.length, 15);
  assert.equal(TERMS_OF_SERVICE_ARTICLES[0].number, 'Điều 0');
  assert.equal(TERMS_OF_SERVICE_ARTICLES[14].number, 'Điều 14');
  assert.deepEqual(
    PLATFORM_POLICY_SECTIONS.map((s) => s.code),
    ['B', 'C', 'D', 'E', 'F', 'G'],
  );
  assert.equal(REWARDS_V2_ARTICLES.length, 15);
  assert.equal(OFFICIAL_LEGAL_DOCUMENTS.length, 26);
  assert.equal(EDUCATION_LAW_REFS.length, 3);
  assert.ok(OFFICIAL_LEGAL_DOCUMENTS.every((d) => d.url.startsWith('https://vanban.chinhphu.vn/')));

  // Verbatim compliance block messages
  assert.equal(
    COMPLIANCE_BLOCK_MESSAGES.PRIMARY_CURRICULUM_NOT_ALLOWED.message,
    'TutorNearMe không cho phép dạy thêm nội dung chương trình phổ thông cho học sinh tiểu học theo phạm vi Điều 4',
  );
  assert.equal(
    COMPLIANCE_BLOCK_MESSAGES.SCHOOL_CONFLICT.message,
    'Không thể ghép giáo viên với học viên cùng trường theo chính sách phòng ngừa xung đột lợi ích của TutorNearMe, tham chiếu khoản 2 Điều 4',
  );
  assert.ok(DATA_COLLECTION_NOTICE.lawRef.includes('91/2025/QH15'));

  // All 7 official .docx files physically exist in apps/web/public/documents with valid ZIP header (PK)
  assert.equal(ADMINISTRATIVE_DOCUMENTS.length, 7);
  const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
  for (const doc of ADMINISTRATIVE_DOCUMENTS) {
    assert.ok(doc.fileUrl.startsWith('/documents/'), `${doc.id} must live under /documents/`);
    const diskPath = path.join(publicDir, doc.fileUrl.replace(/^\//, ''));
    assert.equal(fs.existsSync(diskPath), true, `Missing docx file on disk: ${diskPath}`);
    const header = fs.readFileSync(diskPath).subarray(0, 4);
    assert.deepEqual([...header], [0x50, 0x4b, 0x03, 0x04], `${doc.fileUrl} must be a valid .docx ZIP archive`);
  }

  // 4 Tutor commitment branches match Drive Word forms
  const tutorStudent = buildTutorCommitmentDocument({ branch: 'student' });
  assert.equal(tutorStudent.branchSubtitle, '(Dành cho sinh viên)');
  assert.ok(tutorStudent.fields.some((f) => f.label === 'Trường đang theo học'));

  const tutorTeacher = buildTutorCommitmentDocument({ branch: 'active_school_teacher', schoolType: 'Công lập' });
  assert.equal(tutorTeacher.branchSubtitle, '(Dành cho giáo viên đang công tác)');
  assert.ok(tutorTeacher.fields.some((f) => f.label === 'Loại hình trường' && f.value === 'Công lập'));

  const tutorOther = buildTutorCommitmentDocument({
    branch: 'other',
    legalFullName: 'Phạm Hoàng Nam',
    occupationDisplay: 'Kỹ sư phần mềm',
    workplaceDisplay: 'Công ty Giải pháp Số ABC',
  });
  assert.equal(tutorOther.clauses.length, 7);
  assert.ok(tutorOther.disclaimer.includes('không thay thế nghĩa vụ báo cáo theo Mẫu số 03'));
  assert.equal(tutorOther.fields.find((f) => f.label === 'Nghề nghiệp').value, 'Kỹ sư phần mềm');

  // 2 Learner commitment variants (self & guardian) match Drive Word forms
  const learnerSelf = buildLearnerCommitmentDocument({
    variant: 'self',
    legalFullName: 'Nguyễn Thị Lan Anh',
    accountId: 'ACC-L1',
  });
  assert.equal(learnerSelf.clauses.length, 5);
  assert.equal(learnerSelf.branchSubtitle, '(Dành cho chủ tài khoản tự đăng ký học)');
  assert.ok(learnerSelf.body.includes('đủ 18 tuổi'));
  assert.ok(learnerSelf.disclaimer.includes('xử lý dữ liệu cá nhân'));

  const learnerGuardian = buildLearnerCommitmentDocument({
    variant: 'guardian',
    legalFullName: 'Trần Văn Bình',
    accountId: 'ACC-P1',
  });
  assert.equal(learnerGuardian.clauses.length, 5);
  assert.equal(learnerGuardian.branchSubtitle, '(Dành cho phụ huynh hoặc người đại diện hợp pháp)');
  assert.ok(learnerGuardian.fields.some((f) => f.label === 'Quan hệ với người học'));
  assert.ok(learnerGuardian.disclaimer.includes('quyền đại diện hợp pháp'));

  // Form 03 includes all 5 VBHN 04/2026 items & real docx download
  assert.equal(FORM_03_TEACHER_REPORT.items.length, 5);
  assert.equal(FORM_03_TEACHER_REPORT.fileUrl, '/documents/mau-so-03-bao-cao-day-them.docx');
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
