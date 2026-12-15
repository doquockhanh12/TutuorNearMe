import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOMAIN_STORAGE_KEY,
  createDemoState,
  restoreDemoState,
  reconcileDemoLessonStatuses,
} from '../src/features/domain/demoDomain.js';
import { canonicalDemoData } from '../src/data/canonicalDemoData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC = path.resolve(__dirname, '../src');
const WEB_PUBLIC = path.resolve(__dirname, '../public');
const readWeb = (rel) => fs.readFileSync(path.join(WEB_SRC, rel), 'utf8');

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

test('WCAG 2.2 AA contrast ratios (>= 4.5:1) hold for all 14 fixed UI/CSS pairs', () => {
  const pairs = [
    ['LRN-05 wallet & sidebar CTA', '#0b2400', '#58cc02'],
    ['LRN-06 / TUT-03 / ADM-08 coral CTA', '#ffffff', '#c93628'],
    ['LRN-09 registrant strip dark', '#f8fafc', '#1e293b'],
    ['LRN-09 registrant strip light', '#0f172a', '#f8fafc'],
    ['TUT-04 future milestone light', '#475569', '#f1f5f9'],
    ['TUT-04 future milestone dark', '#cbd5e1', '#1e293b'],
    ['TUT-08 report dialog label dark', '#e2e8f0', '#151d2e'],
    ['TUT-09 schedule selected label dark', '#cbd5e1', '#151d2e'],
    ['TUT-10 timetable KPI meta dark', '#cbd5e1', '#151d2e'],
    ['ADM-09 appeals empty text dark', '#cbd5e1', '#151d2e'],
    ['ADM-10 admin eyebrow light', '#c43224', '#faf8f6'],
    ['ADM-11 super-admin empty & subtitle light', '#475569', '#ffffff'],
    ['ADM-12 super-admin dark panel heading', '#f8fafc', '#151d2e'],
    ['ADM-12 super-admin dark panel body', '#cbd5e1', '#151d2e'],
  ];
  for (const [label, fg, bg] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 4.5, `${label} contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`);
  }

  const tokensCss = readWeb('styles/tokens.css');
  assert.match(tokensCss, /--brand-cta-bg:\s*#c93628/i);
  assert.match(tokensCss, /--surface-soft:\s*#1e293b/i);

  const globalCss = readWeb('styles/global.css');
  assert.match(globalCss, /\.eyebrow\s*\{[\s\S]*?#c43224/i);

  const darkCss = readWeb('styles/dark-mode.css');
  assert.match(darkCss, /\.timetable-kpi-card__meta[\s\S]*?color:\s*#cbd5e1/i);
  assert.match(darkCss, /\.admin-tab\.is-active[\s\S]*?#c93628/i);
  assert.match(darkCss, /\.bidding-modal-panel form label/i);

  const superAdminCss = readWeb('features/super-admin/super-admin.css');
  assert.match(superAdminCss, /:root\[data-theme="dark"\]\s+\.sa-panel/);
  assert.match(superAdminCss, /flex-wrap:\s*wrap/);

  const adminCss = readWeb('features/admin/admin.css');
  assert.match(adminCss, /@media\s*\(max-width:\s*767px\)[\s\S]*?\.admin-page-head__title-group\s*\{\s*flex:\s*0 0 auto;\s*width:\s*100%;/i);
});

test('PUB-01..04 & AUTH-01..02 fixes remove unverified claims, external images, API charity fallback, and Facebook signup', () => {
  const helpSrc = readWeb('features/public/HelpCenterPage.jsx');
  assert.equal(helpSrc.includes('Hoàn tiền 100% vì Sự cố'), false);
  assert.ok(helpSrc.includes('Bảo vệ học phí qua Ký quỹ Escrow'));

  const homeSrc = readWeb('features/public/HomePage.jsx');
  assert.equal(homeSrc.includes('giảm 20%'), false);
  assert.equal(homeSrc.includes('images.unsplash.com'), false);
  for (const svg of ['home-learner-hero.svg', 'home-tutor-hero.svg', 'home-consult-hero.svg']) {
    const file = path.join(WEB_PUBLIC, 'images', svg);
    assert.equal(fs.existsSync(file), true, `Missing local asset ${svg}`);
    assert.match(fs.readFileSync(file, 'utf8'), /<svg[^>]*viewBox="0 0 800 500"/);
  }

  const chromeSrc = readWeb('features/public/PublicChrome.jsx');
  assert.equal(chromeSrc.includes('1900 6868'), false);
  assert.equal(chromeSrc.includes('support@tutornearme.vn'), false);

  const charitySrc = readWeb('features/charity/CharityFundPage.jsx');
  assert.match(charitySrc, /isApiMode\(\)/);
  assert.ok(charitySrc.includes('Đã phân bổ'));
  assert.ok(charitySrc.includes('Đã chuyển cho đơn vị tiếp nhận'));

  const regSrc = readWeb('features/auth/RegistrationPage.jsx');
  assert.match(regSrc, /allowFacebook=\{false\}/);

  const onboardingSrc = readWeb('features/auth/OnboardingPage.jsx');
  assert.ok(onboardingSrc.includes('SequentialConsentModal'));
  assert.ok(onboardingSrc.includes('TutorOccupationFieldset'));
  assert.match(onboardingSrc, /showIdentityInstructions/);
  assert.doesNotMatch(onboardingSrc, /startIdentityVerification/);
});

test('LRN-01..13 & TUT-01..12 structural and data invariants hold across DEMO & API modes', () => {
  const scheduleSrc = readWeb('features/learner/LearnerSchedule.jsx');
  assert.equal(scheduleSrc.includes('Yêu cầu đổi lịch'), false);
  assert.equal(scheduleSrc.includes('Xác nhận đổi lịch'), false);

  const learnerPagesSrc = readWeb('features/learner/LearnerPages.jsx');
  assert.match(learnerPagesSrc, /if\s*\(!offeringId\)\s*return\s*<Navigate replace to="\/learner\/search"/);

  const searchSrc = readWeb('features/learner/LearnerSearch.jsx');
  assert.equal(searchSrc.includes('100% Hồ sơ'), false);
  assert.ok(searchSrc.includes('appliedDemoFilters'));

  const dashboardSrc = readWeb('features/learner/LearnerDashboard.jsx');
  assert.match(dashboardSrc, /const visibleCompleted = activeClasses\.reduce\(\(total, item\) => total \+ item\.completed, 0\)/);
  assert.match(dashboardSrc, /<strong>\{visibleCompleted\}<\/strong>\s*<span>Buổi hoàn tất trong lớp đang hiển thị<\/span>/);
  assert.match(dashboardSrc, /return \(ongoing\.length > 0 \? ongoing : allItems\)\.slice\(0, 4\)/);

  const postClassSrc = readWeb('features/learner/LearnerPostClass.jsx');
  assert.ok(postClassSrc.includes('learner-registrant-strip'));
  assert.equal(postClassSrc.includes("var(--surface-soft, #f8fafc)"), false);

  const tutorApiSrc = readWeb('features/tutor/TutorApiWorkspace.jsx');
  assert.match(tutorApiSrc, /note:\s*row\.goal\s*\|\|\s*''/);
  assert.ok(tutorApiSrc.includes('consentRequest'));

  const tutorPagesSrc = readWeb('features/tutor/TutorPages.jsx');
  assert.equal(tutorPagesSrc.includes('Người học chưa giữ học phí. Chưa thể nhận yêu cầu.'), false);
  assert.ok(tutorPagesSrc.includes('Chấp thuận điều kiện'));
  assert.ok(tutorPagesSrc.includes('request.note || request.notes || request.goal'));

  const tutorClassSearchSrc = readWeb('features/tutor/TutorClassSearch.jsx');
  assert.equal(tutorClassSearchSrc.includes('Gửi báo cáo demo'), false);
  assert.match(tutorClassSearchSrc, /disabled=\{reported\}/);

  const schoolSelectSrc = readWeb('components/SchoolTreeSelect.jsx');
  assert.equal(schoolSelectSrc.includes('({node.schoolCode})'), false);
  assert.equal(schoolSelectSrc.includes('{school.schoolCode} ·'), false);
  assert.ok(schoolSelectSrc.includes('data-school-code={node.schoolCode}'));

  const tutorPostSrc = readWeb('features/tutor/TutorPostClass.jsx');
  assert.ok(tutorPostSrc.includes('schedule-modal-selected-label'));
  assert.equal(tutorPostSrc.includes('#464555'), false);

  const tutorDetailSrc = readWeb('features/tutor/TutorClassDetail.jsx');
  assert.match(tutorDetailSrc, /hw\.status === 'draft'/);
  assert.ok(tutorDetailSrc.includes('Đã giao — nội dung, tệp và hạn nộp được khóa.'));
});

test('LRN-03, LRN-12, TUT-02 & ADM-07 clock-safe 4-week courses & Gate 10 migration', () => {
  const dec4Now = new Date('2026-12-04T14:00:00+07:00');
  const state = createDemoState(dec4Now);
  const post106Lessons = state.lessons.filter((l) => l.classPostId === 'post-106');
  const post108Lessons = state.lessons.filter((l) => l.classPostId === 'post-108');
  assert.equal(post106Lessons.length, 8);
  assert.equal(post108Lessons.length, 12);
  assert.equal(
    post108Lessons.some((l) => l.date < '2026-12-04' && l.status === 'ongoing'),
    false,
  );

  // Pending tutor Lê Thảo Vy docs must not be pre-verified
  const thaoVy = canonicalDemoData.tutorProfiles.find((p) => p.id === 'thao-vy');
  assert.ok(thaoVy.verificationDocuments.every((d) => d.verified === false && d.status === 'pending'));

  // Reconcile past-ended lesson removes stale 'ongoing'
  const reconciled = reconcileDemoLessonStatuses(
    [{ id: 'seed-0', classPostId: 'post-108', date: '2026-11-30', start: 900, end: 945, status: 'ongoing' }],
    dec4Now,
  );
  assert.equal(reconciled[0].status, 'confirmed');

  // Legacy snapshot upgrade keeps runtime state valid
  const legacy = {
    version: 1,
    classFlowSeedVersion: 4,
    lessons: [{ id: 'seed-0', classPostId: 'post-108', date: '2026-11-23', start: 900, end: 945, status: 'ongoing' }],
  };
  const migrated = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(legacy) : null) },
    dec4Now,
  );
  assert.equal(migrated.lessons.filter((l) => l.classPostId === 'post-108').length, 12);
  assert.equal(migrated.lessons.filter((l) => l.classPostId === 'post-106').length, 8);
});

test('ADM-01..16 RBAC separation, Admin API actions, catalog tree, policies & formatted enums/dates', () => {
  const adminLogsSrc = readWeb('features/admin/AdminLogsPage.jsx');
  assert.ok(adminLogsSrc.includes('isSystemAuditLog'));
  assert.ok(adminLogsSrc.includes('Lịch sử xử lý hồ sơ nghiệp vụ'));

  const superAdminSrc = readWeb('features/super-admin/SuperAdminDashboard.jsx');
  assert.equal(superAdminSrc.includes('Truy vấn nhật ký quản trị (/api/admin/audit)'), false);
  assert.ok(superAdminSrc.includes('<SuperAdminLogsContent />'));
  assert.ok(superAdminSrc.includes('<SuperAdminSettingsContent />'));
  assert.ok(adminLogsSrc.includes('/api/super-admin/audit'));
  const systemSettings = readWeb('features/admin/AdminSettingsPage.jsx');
  assert.ok(systemSettings.includes('/api/super-admin/settings'));
  assert.ok(superAdminSrc.includes('scope="system"'));

  const adminApiSrc = readWeb('features/admin/AdminApiWorkspace.jsx');
  assert.ok(adminApiSrc.includes("open: 'Đang mở'"));
  assert.ok(adminApiSrc.includes('formatDateTime'));
  assert.ok(adminApiSrc.includes("'moderation'"));
  assert.match(adminApiSrc, /finance && tab === 'summary' && <FinanceDisputesPanel/);
  const financeDisputesSrc = readWeb('features/admin/FinanceDisputesPanel.jsx');
  assert.match(financeDisputesSrc, /isCanonicalCase \? \(\s*<AdminAppealDecision/);
  const appealDecisionSrc = readWeb('features/admin/AdminAppealDecision.jsx');
  assert.ok(appealDecisionSrc.includes('/api/admin/finance/disputes/${encodeURIComponent(disputeId)}/resolve'));
  assert.match(appealDecisionSrc, /method: 'POST'/);
  assert.doesNotMatch(appealDecisionSrc, /\/api\/admin\/appeals\/\$\{/);
  assert.ok(adminApiSrc.includes("'rewards'"));
  assert.equal(adminApiSrc.includes("color: '#64748B'"), false);

  const adminSubjectsSrc = readWeb('features/admin/AdminSubjectsPage.jsx');
  assert.ok(adminSubjectsSrc.includes('SCHOOL_CATALOG_NODES'));
  assert.ok(adminSubjectsSrc.includes('/api/catalog/disciplines'));

  const appSrc = readWeb('App.jsx');
  assert.ok(appSrc.includes('/admin/policies'));
});
