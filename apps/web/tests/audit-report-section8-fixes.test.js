import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDemoState,
  restoreDemoState,
  reconcileDemoLessonStatuses,
  resolveEffectiveLessonStatus,
  updateDomainSystemSettings,
  DOMAIN_STORAGE_KEY,
} from '../src/features/domain/demoDomain.js';
import {
  createDefaultTutorRewardPools,
  computeRewardPoolSummary,
} from '../src/features/tutor/tutorRewardsModel.js';

const WEB_SRC = path.resolve(import.meta.dirname, '../src');
const readWeb = (rel) => fs.readFileSync(path.join(WEB_SRC, rel), 'utf8');

test('ADM-04 & ADM-05: AdminApiWorkspace text buttons use wide wrapping action styles without 34px/44px collision', () => {
  const adminCss = readWeb('features/admin/admin.css');
  assert.match(adminCss, /\.admin-row-actions\s+button:not\(\.button\)/);
  assert.match(adminCss, /\.admin-row-actions\s+\.button\s*\{[^}]*width:\s*auto;/);
  assert.match(adminCss, /\.admin-table--api\s*\{[^}]*table-layout:\s*auto;/);
  assert.match(adminCss, /\.admin-row-actions--text\s*\{/);

  const adminApiSrc = readWeb('features/admin/AdminApiWorkspace.jsx');
  assert.ok(adminApiSrc.includes('admin-table--api'));
  assert.ok(adminApiSrc.includes('admin-table__actions-cell'));
  assert.ok(adminApiSrc.includes('admin-row-actions--text'));
});

test('LRN-01 & FE-01: LearnerSchedule forwards exact lessonId & replaces fixed 100% refund promise', () => {
  const scheduleSrc = readWeb('features/learner/LearnerSchedule.jsx');
  assert.equal(scheduleSrc.includes('Yêu cầu Hoàn tiền 100% vì Sự cố'), false);
  assert.match(scheduleSrc, /Gửi phản ánh &(?:amp;)? yêu cầu xem xét/);
  assert.match(scheduleSrc, /\?lesson=\$\{encodeURIComponent\(lesson\.id\)\}&action=absence/);

  const detailSrc = readWeb('features/learner/LearnerClassDetail.jsx');
  assert.ok(detailSrc.includes('useSearchParams'));
  assert.ok(detailSrc.includes("searchParams.get('lesson')"));
  assert.ok(detailSrc.includes('resolveEffectiveLessonStatus'));
});

test('FE-02 & LRN-06 & FE-03: RequestDetail preserves offering context and WCAG contrast tokens pass >= 4.5:1', () => {
  const learnerPagesSrc = readWeb('features/learner/LearnerPages.jsx');
  assert.match(learnerPagesSrc, /if\s*\(!offeringId\)\s*return\s*<Navigate replace to="\/learner\/search"/);
  assert.ok(learnerPagesSrc.includes('offering=${encodeURIComponent(requestOfferingId)}'));
  assert.ok(learnerPagesSrc.includes('/tutors/${encodeURIComponent(request.tutorId)}#offerings'));

  const learnerClassesCss = readWeb('features/learner/learner-classes.css');
  assert.match(learnerClassesCss, /\.learner-class-agenda\s+a,\s*\.learner-class-text-link\s*\{[^}]*color:\s*#c93628/);

  const scheduleCss = readWeb('features/learner/schedule.css');
  assert.match(scheduleCss, /\.btn-online-room\s*\{[^}]*background:\s*#0369a1/);
  assert.doesNotMatch(scheduleCss, /\.btn-online-room\s*\{[^}]*#1cb0f6/);

  const darkCss = readWeb('styles/dark-mode.css');
  assert.ok(darkCss.includes('.learner-class-agenda a'));
  assert.ok(darkCss.includes('.btn-online-room'));
});

test('TUT-02: resolveEffectiveLessonStatus reconciles post-104 IELTS lessons at 2026-12-04 without keeping past ongoing/upcoming', () => {
  const dec04 = new Date('2026-12-04T14:00:00+07:00');
  const state = createDemoState(dec04);
  const ieltsLessons = state.lessons.filter((l) => l.classPostId === 'post-104');
  assert.equal(ieltsLessons.length, 12);

  for (const lesson of ieltsLessons) {
    assert.equal(
      ['ongoing', 'in_progress', 'started', 'upcoming', 'scheduled'].includes(lesson.status),
      false,
      `Past post-104 lesson ${lesson.id} (${lesson.date}) kept stale status ${lesson.status}`,
    );
  }

  // Confirmed business count/revenue from Nov remains intact
  assert.equal(
    ieltsLessons.filter((l) => l.date.startsWith('2026-11-') && l.status === 'completed').length,
    7,
  );

  // Explicit clock tests: before, during, after
  const sample = { id: 'clock-test', date: '2026-12-05', start: 900, end: 990, status: 'upcoming' };
  assert.equal(resolveEffectiveLessonStatus(sample, new Date('2026-12-05T14:00:00+07:00')), 'upcoming');
  assert.equal(resolveEffectiveLessonStatus(sample, new Date('2026-12-05T15:15:00+07:00')), 'ongoing');
  assert.equal(resolveEffectiveLessonStatus(sample, new Date('2026-12-05T17:00:00+07:00')), 'confirmed');

  // Persisted v5 snapshot with stale post-104 ongoing/upcoming upgrades automatically on restore
  const v5Snapshot = { ...createDemoState(new Date('2026-11-21T15:00:00+07:00')), classFlowSeedVersion: 5 };
  const restored = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(v5Snapshot) : null) },
    dec04,
  );
  const restoredIelts = restored.lessons.filter((l) => l.classPostId === 'post-104');
  assert.equal(
    restoredIelts.some((l) => l.date < '2026-12-04' && (l.status === 'ongoing' || l.status === 'upcoming')),
    false,
  );
});

test('TUT-01, TUT-03, TUT-05, TUT-06: Tutor controls fix contrast, read-only rewards view, report forwarding & honest consent errors', () => {
  const rewardsSrc = readWeb('features/tutor/TutorRewardsPage.jsx');
  assert.equal(rewardsSrc.includes('domain.claimRewardCycle'), false);
  assert.ok(rewardsSrc.includes('Xem biên nhận đối soát xét thưởng'));
  assert.ok(rewardsSrc.includes('không làm thay đổi số tuần'));

  const pools = createDefaultTutorRewardPools();
  const summary = computeRewardPoolSummary(pools['quoc-bao']);
  assert.equal(summary.totalQualifiedWeeks, 56);
  assert.equal(summary.paidCycles.length, 0);

  const searchCss = readWeb('features/tutor/class-search.css');
  assert.match(searchCss, /\.tutor-find__search-submit\s*\{[^}]*#c93628/);
  assert.doesNotMatch(searchCss, /\.tutor-find__search-submit\s*\{[^}]*#f26457/);
  const stitchCss = readWeb('features/tutor/tutor-stitch.css');
  assert.equal(stitchCss.includes('--primary: #f26457'), false);
  const classesCss = readWeb('features/tutor/tutor-classes-stitch.css');
  assert.match(classesCss, /\.tutor-classes__section-heading\s*>\s*a\s*\{[^}]*color:\s*#b82e21/);

  const tutorSearchSrc = readWeb('features/tutor/TutorClassSearch.jsx');
  assert.equal(tutorSearchSrc.includes('res?.error ||'), false);
  assert.ok(tutorSearchSrc.includes('/appeals?source=class_report&targetType=class_post'));

  const appealsSrc = readWeb('features/appeals/UserAppealsPage.jsx');
  assert.ok(appealsSrc.includes('useSearchParams'));
  assert.ok(appealsSrc.includes('initialTargetId'));

  const tutorApiSrc = readWeb('features/tutor/TutorApiWorkspace.jsx');
  const tutorRequestPageSrc = readWeb('features/tutor/TutorPages.jsx');
  const requestApiSrc = readWeb('api/requests.js');
  assert.ok(tutorApiSrc.includes('consentRequest: id => operation('));
  assert.ok(tutorApiSrc.includes('acceptTutorRequest(id, operationId)'));
  assert.ok(requestApiSrc.includes("apiClient(`/api/requests/${encodeURIComponent(id)}/accept`, { method: 'POST', body: { operationId } })"));
  assert.ok(tutorRequestPageSrc.includes("const isFunded = ['reserved', 'bound'].includes(request.funding?.fundingStatus);"));
  assert.ok(tutorRequestPageSrc.includes("request.funding?.consentStatus === 'approved'"));
  assert.ok(tutorRequestPageSrc.includes("request.status === 'pending' ? ("));
  assert.ok(tutorRequestPageSrc.includes('apiMode && !isFunded ? ('));
  assert.ok(tutorRequestPageSrc.includes('Đã chấp thuận điều kiện · Chờ giữ học phí'));
  const fundedBranchStart = tutorRequestPageSrc.indexOf(') : apiMode ? (', tutorRequestPageSrc.indexOf('apiMode && !isFunded ? ('));
  assert.ok(fundedBranchStart >= 0, 'funded requests must take the non-consent branch');
  const fundedBranchSrc = tutorRequestPageSrc.slice(fundedBranchStart, fundedBranchStart + 350);
  assert.ok(fundedBranchSrc.includes('Học viên đã giữ học phí. Hệ thống đang xếp lịch.'));
  assert.equal(fundedBranchSrc.includes('Chấp thuận điều kiện'), false, 'a funded request must not offer consent again');
});

test('AUTH-02 & ADM-01/02/06/07/14/15: Onboarding persistence, bps conversion, catalog CRUD, blind queue & mobile finance', () => {
  const onboardingSrc = readWeb('features/auth/OnboardingPage.jsx');
  assert.ok(onboardingSrc.includes('tnm_onboarding_draft_'));
  assert.ok(onboardingSrc.includes('startEkycAfterComplete'));

  const superAdminSrc = readWeb('features/admin/AdminSettingsPage.jsx');
  assert.ok(superAdminSrc.includes('value.platformFeeBps / 100'));
  assert.match(superAdminSrc, /const platformFeeBps = decimal [^;]*\* 100/);
  assert.ok(superAdminSrc.includes('body: { platformFeeBps, revision: settings.revision, reason: explanation }'));

  const state = createDemoState(new Date('2026-12-04T14:00:00+07:00'));
  const updated = updateDomainSystemSettings(state, { platformFeePercent: 12.5 });
  assert.equal(updated.systemSettings.platformFeePercent, 12.5);
  assert.equal(updated.systemSettings.platformFeeBps, 1250);

  const subjectsSrc = readWeb('features/admin/AdminSubjectsPage.jsx');
  assert.ok(subjectsSrc.includes('Thêm cơ sở giáo dục'));
  assert.ok(subjectsSrc.includes('listAdminSchools'));
  assert.ok(subjectsSrc.includes('createAdminSchool'));
  assert.ok(subjectsSrc.includes('updateAdminSchool'));
  assert.ok(subjectsSrc.includes('archiveAdminSchool'));
  const adminCatalogSrc = readWeb('api/adminCatalog.js');
  assert.ok(adminCatalogSrc.includes("const SCHOOLS_BASE = '/api/admin/catalog/schools';"));
  const adminSchoolFunction = (name) => {
    const start = adminCatalogSrc.indexOf(`export function ${name}(`);
    const end = adminCatalogSrc.indexOf('\nexport function ', start + 1);
    assert.ok(start >= 0 && end > start, `${name} adapter should exist`);
    return adminCatalogSrc.slice(start, end);
  };
  const listSchoolsSrc = adminSchoolFunction('listAdminSchools');
  const createSchoolSrc = adminSchoolFunction('createAdminSchool');
  const updateSchoolSrc = adminSchoolFunction('updateAdminSchool');
  const archiveSchoolSrc = adminSchoolFunction('archiveAdminSchool');
  assert.ok(listSchoolsSrc.includes('apiClient(`${SCHOOLS_BASE}?${params.toString()}`'));
  assert.ok(readWeb('api/client.js').includes("options.method || 'GET'"));
  assert.ok(createSchoolSrc.includes('apiClient(SCHOOLS_BASE,') && createSchoolSrc.includes("method: 'POST'"));
  assert.ok(updateSchoolSrc.includes('apiClient(`${SCHOOLS_BASE}/${encodeURIComponent(schoolId.trim())}`') && updateSchoolSrc.includes("method: 'PATCH'"));
  assert.ok(archiveSchoolSrc.includes('apiClient(`${SCHOOLS_BASE}/${encodeURIComponent(schoolId.trim())}`') && archiveSchoolSrc.includes("method: 'DELETE'"));
  assert.equal(subjectsSrc.includes('Chế độ chỉ đọc từ cấu hình chuẩn'), false);

  const tutorsSrc = readWeb('features/admin/AdminTutorsPage.jsx');
  assert.ok(tutorsSrc.includes('Hàng đợi duyệt ẩn danh'));
  assert.ok(tutorsSrc.includes('Nhận hồ sơ tiếp theo'));

  const settingsSrc = readWeb('features/admin/AdminSettingsPage.jsx');
  const apiPoliciesViewStart = settingsSrc.indexOf('function AdminPoliciesApiView()');
  const apiPoliciesViewEnd = settingsSrc.indexOf('function AdminPoliciesDemoView()', apiPoliciesViewStart);
  assert.ok(apiPoliciesViewStart >= 0 && apiPoliciesViewEnd > apiPoliciesViewStart);
  const apiPoliciesViewSrc = settingsSrc.slice(apiPoliciesViewStart, apiPoliciesViewEnd);
  assert.ok(settingsSrc.includes('export function AdminPoliciesPage()'));
  assert.ok(settingsSrc.includes('<AdminPoliciesView />'));
  assert.ok(apiPoliciesViewSrc.includes('Chế độ tra cứu chỉ đọc'));
  assert.ok(apiPoliciesViewSrc.includes('to="/policies"'));
  assert.equal(apiPoliciesViewSrc.includes('/api/admin/policies'), false);
  for (const method of ["method: 'POST'", "method: 'PATCH'", "method: 'DELETE'"]) {
    assert.equal(apiPoliciesViewSrc.includes(method), false, `Admin policy view must not send ${method.slice(8, -1)} mutations`);
  }
  assert.ok(readWeb('App.jsx').includes('<Route path="/admin/policies" element={<Protected role="admin"><AdminPoliciesPage /></Protected>} />'));
  assert.ok(settingsSrc.includes('Hoàn tất xử lý'));

  const financeSrc = readWeb('features/admin/AdminFinancePage.jsx');
  assert.ok(financeSrc.includes('admin-finance-page'));
  assert.ok(financeSrc.includes('Chốt đối soát'));
  assert.ok(
    financeSrc.indexOf('admin-controls-card') < financeSrc.indexOf('admin-kpi-row'),
    'Finance tabs must appear above KPI cards on mobile',
  );
});
