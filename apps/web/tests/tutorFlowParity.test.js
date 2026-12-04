import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDemoState, selectFourWeekCourses } from '../src/features/domain/demoDomain.js';
import {
  SESSION_STATUS_META,
  sessionStatusMeta,
  resolveClassLifecycleMeta,
  formatCleanSessionTitle,
} from '../src/features/domain/statusMetadata.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TUTOR_DIR = path.resolve(__dirname, '../src/features/tutor');

const readTutorFile = (name) => fs.readFileSync(path.join(TUTOR_DIR, name), 'utf8');

test('TUTOR-01 audited Tutor screens strip demo/prototype wallpaper and unlocalized labels', () => {
  const auditedScreens = [
    'TutorClasses.jsx',
    'TutorClassDetail.jsx',
    'TutorTimetable.jsx',
    'LessonDetailModal.jsx',
    'LessonLearningRecord.jsx',
    'TutorDashboard.jsx',
  ];

  const forbiddenVisibleCopy = [
    /ví thu nhập demo/i,
    /không gian demo/i,
    /trong bản demo/i,
    /hệ thống demo/i,
    /tài liệu demo/i,
    /Vào lớp \(demo\)/i,
    /Hủy \(demo\)/i,
    /Download bài tập/i,
    /Chưa set/,
    /Đang bắt đầu/,
    /Đã hoàn tất 4 tuần/,
    /Đang mở · Xem trước/,
    /Chưa mở · Xem trước/,
  ];

  for (const file of auditedScreens) {
    const content = readTutorFile(file);
    for (const pattern of forbiddenVisibleCopy) {
      assert.equal(
        pattern.test(content),
        false,
        `${file} still contains forbidden visible copy matching ${pattern}`,
      );
    }
  }

  // TutorPages.jsx keeps E2E-pinned profile button while fixing TutorVideosSection copy
  const tutorPages = readTutorFile('TutorPages.jsx');
  assert.equal(/Chế độ Demo/i.test(tutorPages), false, 'TutorPages.jsx should not leak Chế độ Demo');
  assert.ok(tutorPages.includes('Chưa kích hoạt'), 'TutorVideosSection should show Chưa kích hoạt');
});

test('TUTOR-02 safety warning is subtle hint without pre-rendered role=alert and session locks use status', () => {
  const detail = readTutorFile('TutorClassDetail.jsx');

  assert.equal(
    /tutor-safety-shield__warning[^>]*role="alert"/.test(detail),
    false,
    'Future-lesson safety warning must not pre-render role="alert"',
  );
  assert.ok(
    detail.includes('BUỔI HỌC CHƯA MỞ'),
    'TutorClassDetail must preserve future-lesson preparation eyebrow',
  );
  assert.ok(
    detail.includes('Chỉ những buổi học đang diễn ra mới'),
    'TutorClassDetail must preserve safety check-in hint copy',
  );

  const isFutureMatch = detail.match(/const isFutureLesson =[\s\S]*?;/);
  const isOngoingMatch = detail.match(/const isOngoingLesson =[\s\S]*?;/);
  assert.ok(isFutureMatch && !isFutureMatch[0].includes('todayStr'), 'isFutureLesson must rely on status only');
  assert.ok(isOngoingMatch && !isOngoingMatch[0].includes('todayStr'), 'isOngoingLesson must rely on status only');
});

test('TUTOR-03 TutorClasses filters unassigned pending lessons, keeps archive courses, and separates appeals', () => {
  const classesSource = readTutorFile('TutorClasses.jsx');

  assert.ok(
    classesSource.includes("l.status !== 'pending'") || classesSource.includes("'pending'"),
    'TutorClasses must exclude unassigned pending lessons from assigned sessions',
  );
  assert.ok(
    classesSource.includes('isFourWeek'),
    'TutorClasses must check course duration so 3-session routes do not label as 4-week courses',
  );
  assert.ok(
    classesSource.includes('resolveClassLifecycleMeta'),
    'TutorClasses must use unified SSOT resolveClassLifecycleMeta',
  );
  assert.ok(
    classesSource.includes('to="/appeals"') && classesSource.includes('Hỗ trợ'),
    'TutorClasses must link support/appeals cleanly to /appeals',
  );

  const pagesSource = readTutorFile('TutorPages.jsx');
  assert.ok(
    pagesSource.includes('to="/appeals"') && pagesSource.includes('Kháng cáo'),
    'TutorRequestDetail must separate /appeals link from per-session absence actions',
  );
});

test('TUTOR-04 TutorClassDetail supports archive read-only fallback, two-way completion, reviews, and absence sync', () => {
  const detail = readTutorFile('TutorClassDetail.jsx');

  assert.ok(detail.includes('isCourseReadOnly'), 'TutorClassDetail must guard historical completed archive courses');
  assert.ok(detail.includes('tutor-course-archive-banner'), 'TutorClassDetail must render archive notice banner');
  assert.ok(detail.includes('confirmSessionCompletion'), 'TutorClassDetail must wire two-way session completion');
  assert.ok(detail.includes('submitTutorReview'), 'TutorClassDetail must wire inline learner evaluation');
  assert.ok(detail.includes('reportSessionAbsence'), 'TutorClassDetail must wire per-session absence form');
  assert.ok(detail.includes('acknowledgeSessionAbsence'), 'TutorClassDetail must allow acknowledging learner absence');
  assert.ok(detail.includes('Tải xuống'), 'TutorClassDetail must use Tải xuống label for submitted homework');
  assert.equal(detail.includes('Xin đổi lịch'), false, 'TutorClassDetail must not expose Xin đổi lịch inside Báo vắng');
  assert.ok(detail.includes('to="/appeals"'), 'TutorClassDetail must keep dedicated /appeals link in all modes');

  // Verify CSS class parity between TutorClassDetail JSX and tutor-classes-stitch.css
  for (const cssHook of [
    'tutor-two-way-status-pill',
    'tutor-star-picker',
    'tutor-star-btn',
    'tutor-absence-status-head',
    'tutor-absence-meta-list',
    'tutor-classes__badge',
  ]) {
    assert.ok(detail.includes(cssHook), `TutorClassDetail.jsx must use styled class ${cssHook}`);
  }
});

test('TUTOR-05 TutorTimetable, modals, and Dashboard sync lifecycle counts and direct class links', () => {
  const timetable = readTutorFile('TutorTimetable.jsx');
  const modal = readTutorFile('LessonDetailModal.jsx');
  const record = readTutorFile('LessonLearningRecord.jsx');
  const dashboard = readTutorFile('TutorDashboard.jsx');

  assert.ok(
    timetable.includes("['cancelled', 'pending'].includes(lesson.status)"),
    'TutorTimetable must exclude cancelled and pending lessons',
  );
  assert.ok(
    timetable.includes('<Link') && timetable.includes('/tutor/classes/'),
    'TutorTimetable 4-week cards must link directly to class detail',
  );
  assert.ok(
    modal.includes('absenceReport') && modal.includes('acknowledgeSessionAbsence'),
    'LessonDetailModal must display synchronized absence report state',
  );
  assert.ok(
    record.includes('Tôi xác nhận xử lý buổi học này') && record.includes('Vào phòng học trực tuyến'),
    'LessonLearningRecord must use clean Vietnamese product copy without demo labels',
  );
  assert.ok(
    dashboard.includes("['confirmed', 'upcoming', 'scheduled', 'ongoing', 'in_progress', 'started'].includes(l.status)"),
    'TutorDashboard must filter active counts and upcoming sessions strictly to active statuses',
  );
  assert.equal(
    /import\s+\*\s+as\s+statusMetadata/.test(
      `${readTutorFile('TutorClasses.jsx')}${readTutorFile('TutorClassDetail.jsx')}${timetable}${modal}${dashboard}`,
    ),
    false,
    'All audited Tutor views must use explicit named imports from statusMetadata.js',
  );
});

test('TUTOR-06 CSS covers Gate 7 balanced milestone grid, dark mode surfaces, and new review/absence panels', () => {
  const classesCss = readTutorFile('tutor-classes-stitch.css');
  const timetableCss = readTutorFile('timetable.css');

  for (const selector of [
    '.tutor-course-archive-banner',
    '.tutor-two-way-status-grid',
    '.tutor-two-way-status-pill',
    '.tutor-reviews-stack',
    '.tutor-review-form',
    '.tutor-star-picker',
    '.tutor-absence-status-card',
    '.tutor-absence-form',
    ".tutor-stitch .tutor-review-card",
    'justify-content: center',
  ]) {
    assert.ok(classesCss.includes(selector), `tutor-classes-stitch.css missing ${selector}`);
  }

  for (const selector of [
    '.four-week-course-card',
    '.four-week-course-link-cue',
    '.lesson-detail-sync-card',
    ':root[data-theme="dark"] .lesson-detail-sync-card',
  ]) {
    assert.ok(timetableCss.includes(selector), `timetable.css missing ${selector}`);
  }
});

test('TUTOR-07 Canonical domain includes completed/upcoming 4-week tutor courses and SSOT status labels', () => {
  const state = createDemoState(new Date('2026-11-19T09:00:00+07:00'));
  const quocBaoCourses = selectFourWeekCourses(state, { tutorId: 'demo-tutor' });

  const doneCourse = quocBaoCourses.find((c) => c.id === 'course-4w-eng-done');
  assert.ok(doneCourse, 'Canonical state must expose completed archive course-4w-eng-done for demo-tutor');
  assert.equal(doneCourse.courseStatus, 'completed');

  const upcomingCourse = quocBaoCourses.find((c) => c.id === 'course-4w-toan-upcoming');
  assert.ok(upcomingCourse, 'Canonical state must expose upcoming course-4w-toan-upcoming for demo-tutor');
  assert.equal(upcomingCourse.completedSessions, 0);

  assert.equal(SESSION_STATUS_META.pending.label, 'Chờ xác nhận');
  assert.equal(sessionStatusMeta('completed').label, 'Hoàn tất');
  assert.equal(sessionStatusMeta('ongoing').label, 'Đang diễn ra');
  assert.equal(sessionStatusMeta('confirmed').label, 'Đã xác nhận');
  assert.equal(sessionStatusMeta('no_show').label, 'Vắng mặt');
  assert.equal(resolveClassLifecycleMeta({ status: 'closed' }, null, []).label, 'Hoàn tất');
  assert.equal(formatCleanSessionTitle({ title: 'Buổi 2: Hàm số bậc nhất' }, 2, 8), 'Buổi 2 / 8: Hàm số bậc nhất');
});

test('TUTOR-08 Regression guards for review comment SSOT, sidebar offset class, and tab searchParams sync', () => {
  const detail = readTutorFile('TutorClassDetail.jsx');
  const classes = readTutorFile('TutorClasses.jsx');
  const pages = readTutorFile('TutorPages.jsx');
  const stitchCss = readTutorFile('tutor-stitch.css');

  assert.ok(detail.includes('comment: trimmedComment'), 'Tutor review submission must pass SSOT comment field');
  assert.ok(
    detail.includes('learnerRev.comment || learnerRev.note') &&
      detail.includes('tutorRev.comment || tutorRev.note'),
    'TutorClassDetail must read review comment with note fallback',
  );
  assert.ok(
    classes.includes('setTab(nextTab);') && /},\s*\[searchParams\]\)/.test(classes),
    'TutorClasses tab sync effect must depend solely on [searchParams] so Tất cả never snaps back',
  );
  assert.ok(
    pages.includes('tutor-stitch--with-sidebar'),
    'TutorShell must apply tutor-stitch--with-sidebar for instant desktop sidebar offset',
  );
  assert.ok(
    stitchCss.includes('.tutor-stitch.tutor-stitch--with-sidebar') &&
      stitchCss.includes('padding-left: 224px'),
    'tutor-stitch.css must immediately reserve 224px sidebar space at >=1100px',
  );
});
