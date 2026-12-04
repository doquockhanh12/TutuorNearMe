import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOMAIN_STORAGE_KEY,
  createDemoState,
  restoreDemoState,
  reconcileDemoLessonStatuses,
  selectFourWeekCourses,
  confirmSessionCompletion,
  confirmCourseCompletion,
  reportSessionAbsence,
  acknowledgeSessionAbsence,
  selectSessionReviews,
} from '../src/features/domain/demoDomain.js';
import {
  submitLessonReview,
  submitLessonHomeworkAssignment,
  gradeLessonHomeworkSubmission,
} from '../src/features/domain/learning.js';
import { selectTutorIncome } from '../src/features/domain/incomeSelectors.js';
import {
  SESSION_STATUS_META,
  sessionStatusMeta,
  resolveClassLifecycleMeta,
  formatCleanSessionTitle,
} from '../src/features/domain/statusMetadata.js';
import { canonicalDemoData } from '../src/data/canonicalDemoData.js';

const fixedNow = new Date('2026-11-23T09:00:00+07:00');
const STATUS_RANK = {
  completed: 0,
  ongoing: 1,
  in_progress: 1,
  started: 1,
  confirmed: 2,
  upcoming: 3,
  scheduled: 3,
};

function getLinkedLessons(state, post) {
  return state.lessons
    .filter(
      (lesson) =>
        lesson.status !== 'cancelled' &&
        (lesson.classPostId === post.id ||
          (post.courseId && lesson.courseId === post.courseId) ||
          (post.requestId && lesson.requestId === post.requestId)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

test('DF-01 open posts (post-101, post-102, post-103) and pending request demo-01 have zero linked lessons or courses', () => {
  const state = createDemoState(fixedNow);

  const post101 = state.classPosts.find((p) => p.id === 'post-101');
  assert.equal(post101.status, 'open');
  assert.equal(post101.tutorId, null);
  assert.equal(post101.requestId ?? null, null);
  assert.equal(post101.proposalCount, 2);

  for (const openId of ['post-101', 'post-102', 'post-103']) {
    const post = state.classPosts.find((p) => p.id === openId);
    assert.equal(post.status, 'open');
    assert.equal(getLinkedLessons(state, post).length, 0, `${openId} must have 0 lessons`);
    assert.equal(
      state.fourWeekCourses.some((c) => c.classPostId === openId),
      false,
      `${openId} must have 0 courses`,
    );
  }

  const demo01 = state.requests.find((r) => r.id === 'demo-01');
  assert.equal(demo01.status, 'pending');
  assert.equal(demo01.classPostId, null);
  assert.equal(demo01.goal, 'Đăng ký trực tiếp khóa Toán 9 chuyên đề hàm số');
  assert.equal(
    state.lessons.filter((l) => l.requestId === 'demo-01').length,
    0,
    'Pending demo-01 must have 0 lessons',
  );
  assert.equal(state.requests.length, 9);
});

test('DF-02 matched/closed classes have strictly monotonic timelines, valid homework dates, clean titles, and exact income parity', () => {
  const state = createDemoState(fixedNow);

  const expectedCounts = [
    ['post-104', 12, 'matched'],
    ['post-107', 8, 'matched'],
    ['post-108', 12, 'matched'],
    ['post-105', 8, 'closed'],
    ['post-106', 8, 'closed'],
  ];

  for (const [postId, expectedCount, expectedStatus] of expectedCounts) {
    const post = state.classPosts.find((p) => p.id === postId);
    assert.ok(post, `Missing ${postId}`);
    assert.equal(post.status, expectedStatus);
    const list = getLinkedLessons(state, post);
    assert.equal(list.length, expectedCount, `${postId} lesson count mismatch`);

    for (let i = 0; i < list.length; i += 1) {
      const curr = list[i];
      if (i > 0) {
        const prev = list[i - 1];
        assert.ok(
          prev.date < curr.date || (prev.date === curr.date && prev.end <= curr.start),
          `${postId} non-monotonic dates/times between ${prev.id} and ${curr.id}`,
        );
        assert.ok(
          STATUS_RANK[prev.status] <= STATUS_RANK[curr.status],
          `${postId} non-monotonic status ${prev.status} -> ${curr.status}`,
        );
      }
      const formatted = formatCleanSessionTitle(curr, i + 1, list.length);
      assert.equal(
        /buổi\s*\d+.*buổi\s*\d+/i.test(formatted),
        false,
        `Duplicate Buổi prefix in "${formatted}"`,
      );
      for (const hw of curr.homeworkList || []) {
        assert.ok(
          hw.startDate >= curr.date && hw.dueDate >= hw.startDate,
          `Invalid homework window on ${curr.id}: lesson=${curr.date}, start=${hw.startDate}, due=${hw.dueDate}`,
        );
      }
      assert.equal(
        /Escrow-001|Địa điểm minh họa/i.test(`${curr.notes || ''} ${curr.place || ''}`),
        false,
        `Leak found in ${curr.id}`,
      );
    }
  }

  // Distinct Toán classes (post-101 open vs post-107 matched vs post-108 matched)
  const post101 = state.classPosts.find((p) => p.id === 'post-101');
  const post107 = state.classPosts.find((p) => p.id === 'post-107');
  const post108 = state.classPosts.find((p) => p.id === 'post-108');
  assert.notEqual(post101.grade, post107.grade);
  assert.notEqual(post107.grade, post108.grade);

  // Zero Nov income drift for quoc-bao and Mai Anh
  const novReport = selectTutorIncome(state.lessons, 'quoc-bao', new Date('2026-11-23T09:00:00+07:00'), 6, 10);
  assert.equal(novReport.currentMonth.total, 1386000);
  assert.equal(novReport.currentMonth.lessonCount, 7);
  assert.equal(state.wallets['user-tutor-active-2'].availableBalance, 7254000);
});

test('DF-03 two-way confirmSessionCompletion, confirmCourseCompletion, and session reviews sync across roles', () => {
  let state = createDemoState(fixedNow);
  const learner = state.users.find((u) => u.id === 'demo-learner');
  const tutor = state.users.find((u) => u.id === 'demo-tutor');
  const stranger = state.users.find((u) => u.id === 'user-learner-active-2');

  // Seeded review on post-104 Buổi 7
  const seededReviews = selectSessionReviews(state, 'history-2026-11-ielts-gb-07');
  assert.equal(seededReviews.learnerReview?.rating, 5);
  assert.equal(seededReviews.learnerReview?.classPostId, 'post-104');

  // Stranger / upcoming guard on confirmSessionCompletion
  assert.ok(confirmSessionCompletion(state, stranger, 'course-4w-ielts-active-s08', {}, fixedNow).error);
  assert.ok(confirmSessionCompletion(state, learner, 'course-4w-ielts-active-s11', {}, fixedNow).error);

  // Learner confirms Buổi 8 (ongoing -> completed)
  const resS08 = confirmSessionCompletion(state, learner, 'course-4w-ielts-active-s08', { note: 'Đã hiểu bài.' }, fixedNow);
  assert.equal(resS08.ok, true);
  state = resS08.state;
  const s08 = state.lessons.find((l) => l.id === 'course-4w-ielts-active-s08');
  assert.equal(s08.status, 'completed');
  assert.equal(s08.learnerConfirmed, true);
  assert.ok(s08.learnerConfirmedCompletedAt);
  assert.equal(s08.completionNote, 'Đã hiểu bài.');
  assert.equal(
    state.fourWeekCourses.find((c) => c.id === 'course-4w-ielts-active').completedSessions,
    8,
  );
  assert.ok(state.notifications.some((n) => n.recipientId === tutor.id && n.type === 'lesson_completed'));

  // Tutor confirms Buổi 9 (confirmed + escrow-001) -> settles once even if learner also confirms
  const tutorBalBefore = state.wallets[tutor.id].availableBalance;
  const learnerEscrowBefore = state.wallets[learner.id].escrowBalance;
  const resS09Tutor = confirmSessionCompletion(state, tutor, 'course-4w-ielts-active-s09', {}, fixedNow);
  assert.equal(resS09Tutor.ok, true);
  state = resS09Tutor.state;
  assert.equal(state.wallets[tutor.id].availableBalance, tutorBalBefore + 198000);
  assert.equal(state.wallets[learner.id].escrowBalance, learnerEscrowBefore - 220000);

  const resS09Learner = confirmSessionCompletion(state, learner, 'course-4w-ielts-active-s09', {}, fixedNow);
  assert.equal(resS09Learner.ok, true);
  state = resS09Learner.state;
  assert.equal(state.wallets[tutor.id].availableBalance, tutorBalBefore + 198000);
  const s09 = state.lessons.find((l) => l.id === 'course-4w-ielts-active-s09');
  assert.ok(s09.tutorConfirmedCompletedAt);
  assert.ok(s09.learnerConfirmedCompletedAt);

  // Two-way session review on s08
  const learnerRev = submitLessonReview(state, learner, 'course-4w-ielts-active-s08', {
    rating: 5,
    comment: 'Buổi học Speaking Part 3 rất hiệu quả.',
  });
  assert.equal(learnerRev.ok, true);
  state = learnerRev.state;
  const tutorRev = submitLessonReview(state, tutor, 'course-4w-ielts-active-s08', {
    rating: 5,
    studentAttitudeRating: 5,
    punctualityRating: 5,
    comment: 'Minh Anh phản xạ nhanh và chuẩn bị ý tốt.',
  });
  assert.equal(tutorRev.ok, true);
  state = tutorRev.state;
  const bothReviews = selectSessionReviews(state, 'course-4w-ielts-active-s08');
  assert.equal(bothReviews.learnerReview.rating, 5);
  assert.equal(bothReviews.learnerReview.classPostId, 'post-104');
  assert.equal(bothReviews.tutorReview.reviewerRole, 'tutor');

  // confirmCourseCompletion blocks incomplete post-108, succeeds once all 12 sessions complete
  assert.ok(confirmCourseCompletion(state, learner, 'post-108', fixedNow).error);
  for (let i = 0; i < 12; i += 1) {
    const sid = `seed-${i}`;
    state = {
      ...state,
      lessons: state.lessons.map((l) => (l.id === sid ? { ...l, status: 'confirmed' } : l)),
    };
    state = confirmSessionCompletion(state, tutor, sid, {}, fixedNow).state;
  }
  assert.ok(confirmCourseCompletion(state, stranger, 'post-108', fixedNow).error);
  const courseDone = confirmCourseCompletion(state, learner, 'post-108', fixedNow);
  assert.equal(courseDone.ok, true);
  const closedPost108 = courseDone.state.classPosts.find((p) => p.id === 'post-108');
  assert.equal(closedPost108.status, 'closed');
  assert.ok(closedPost108.learnerConfirmedCompletedAt);
  assert.ok(courseDone.state.notifications.some((n) => n.recipientId === tutor.id && n.type === 'course_completed'));
});

test('DF-04 reportSessionAbsence and acknowledgeSessionAbsence enforce validation, ownership, and cross-role sync', () => {
  let state = createDemoState(fixedNow);
  const learner = state.users.find((u) => u.id === 'demo-learner');
  const tutor = state.users.find((u) => u.id === 'demo-tutor');
  const stranger = state.users.find((u) => u.id === 'user-learner-active-2');

  // Validation & ownership guards
  assert.ok(reportSessionAbsence(state, learner, 'course-4w-ielts-active-s11', { kind: 'absence', reason: 'abc' }, fixedNow).error);
  assert.ok(reportSessionAbsence(state, stranger, 'course-4w-ielts-active-s11', { kind: 'absence', reason: 'Xin phép nghỉ buổi này' }, fixedNow).error);
  assert.ok(reportSessionAbsence(state, learner, 'history-2026-11-ielts-gb-01', { kind: 'absence', reason: 'Buổi đã hoàn tất' }, fixedNow).error);

  // Learner submits absence report on upcoming s11 (even legacy kind values normalize strictly to absence)
  const reported = reportSessionAbsence(
    state,
    learner,
    'course-4w-ielts-active-s11',
    {
      kind: 'reschedule',
      reason: 'Em có lịch thi học kỳ trùng tối Thứ 7',
      proposedNote: 'Đề xuất dời sang 19:00 Chủ nhật 29/11',
    },
    fixedNow,
  );
  assert.equal(reported.ok, true);
  state = reported.state;
  const s11 = state.lessons.find((l) => l.id === 'course-4w-ielts-active-s11');
  assert.equal(s11.absenceReport.kind, 'absence');
  assert.equal(s11.absenceReport.proposedNote, '');
  assert.equal(s11.absenceReport.status, 'pending');
  assert.equal(s11.absenceReport.reportedByRole, 'learner');
  assert.ok(state.notifications.some((n) => n.recipientId === tutor.id && n.type === 'session_absence_report'));

  // Self-acknowledge blocked
  assert.ok(acknowledgeSessionAbsence(state, learner, 'course-4w-ielts-active-s11', fixedNow).error);

  // Tutor acknowledges
  const acked = acknowledgeSessionAbsence(state, tutor, 'course-4w-ielts-active-s11', fixedNow);
  assert.equal(acked.ok, true);
  state = acked.state;
  const s11After = state.lessons.find((l) => l.id === 'course-4w-ielts-active-s11');
  assert.equal(s11After.absenceReport.status, 'acknowledged');
  assert.ok(s11After.absenceReport.acknowledgedAt);
  assert.ok(state.notifications.some((n) => n.recipientId === learner.id && n.type === 'session_absence_acknowledged'));
});

test('DF-05 shared statusMetadata helpers return consistent labels and clean titles', () => {
  assert.equal(SESSION_STATUS_META.upcoming.label, 'Sắp diễn ra');
  assert.equal(sessionStatusMeta('ongoing').label, 'Đang diễn ra');
  assert.equal(sessionStatusMeta('pending').label, 'Chờ xác nhận');

  assert.equal(resolveClassLifecycleMeta({ status: 'open', totalSessions: 8 }).label, 'Đang tìm gia sư');
  assert.equal(resolveClassLifecycleMeta({ status: 'awaiting_deposit', totalSessions: 8 }).label, 'Chờ xác nhận giữ chỗ');
  assert.equal(
    resolveClassLifecycleMeta({ status: 'matched', totalSessions: 8 }, null, [{ status: 'confirmed' }]).label,
    'Sắp khai giảng',
  );
  assert.equal(
    resolveClassLifecycleMeta({ status: 'matched', totalSessions: 8 }, null, [{ status: 'completed' }, { status: 'confirmed' }]).label,
    'Đang diễn ra',
  );
  const closedMeta = resolveClassLifecycleMeta({ status: 'closed', totalSessions: 7 }, null, [{ status: 'completed' }]);
  assert.equal(closedMeta.label, 'Hoàn tất');
  assert.equal(closedMeta.tone, 'info');

  assert.equal(
    formatCleanSessionTitle({ title: 'Buổi 3 / 7: Buổi 11: IELTS Speaking Part 3' }, 3, 12),
    'Buổi 3 / 12: IELTS Speaking Part 3',
  );
});

test('Gate 10 legacy storage migration cleans pre-patch collisions, upgrades v2 SSOT, preserves runtime edits, and is idempotent', () => {
  const base = createDemoState(fixedNow);
  const runtimeUserPost = {
    id: 'post-runtime-user-99',
    learnerId: 'demo-learner',
    subject: 'Hóa học',
    grade: 'Lớp 9',
    status: 'open',
    moderationStatus: 'approved',
    createdAt: '2026-11-20T10:00:00+07:00',
  };
  const runtimeWalletTx = {
    id: 'tx-runtime-legacy-topup',
    type: 'deposit_vietqr',
    amount: 300000,
    status: 'completed',
    description: 'Nạp runtime trước nâng cấp',
    createdAt: '2026-11-20T10:00:00+07:00',
  };

  const prePatchState = {
    ...base,
    classPosts: [
      { ...base.classPosts.find((p) => p.id === 'post-101'), requestId: 'demo-01', tutorId: undefined },
      base.classPosts.find((p) => p.id === 'post-102'),
      base.classPosts.find((p) => p.id === 'post-103'),
      base.classPosts.find((p) => p.id === 'post-104'),
      base.classPosts.find((p) => p.id === 'post-105'),
      { ...base.classPosts.find((p) => p.id === 'post-106'), status: 'matched', totalSessions: 8 },
      runtimeUserPost,
    ],
    requests: base.requests.map((r) =>
      r.id === 'demo-01'
        ? { ...r, classPostId: 'post-101', goal: 'Củng cố kiến thức Toán lớp 8' }
        : r.id === 'demo-02'
          ? { ...r, schedule: 'Thứ 7 · 09:00', sessionsPerWeek: 1, totalSessions: 4 }
          : r,
    ),
    escrowTransactions: [
      { ...base.escrowTransactions[0], lessonIds: ['sched-post104-11', 'sched-post104-12'] },
    ],
    lessons: [
      {
        ...base.lessons.find((l) => l.id === 'seed-0'),
        classPostId: 'post-101',
        courseId: 'course-4w-toan-upcoming',
        requestId: 'demo-01',
        totalSessions: 8,
        notes: 'Ghi chú runtime của gia sư cần giữ nguyên',
      },
      { id: 'seed-1', tutorId: 'quoc-bao', classPostId: 'post-104', date: '2026-11-20', start: 510, end: 555, status: 'upcoming' },
      { id: 'seed-2', tutorId: 'quoc-bao', classPostId: 'post-103', date: '2026-11-21', start: 780, end: 825, status: 'pending' },
      { id: 'sched-post104-11', tutorId: 'quoc-bao', classPostId: 'post-104', date: '2026-11-21', start: 540, end: 585, status: 'confirmed' },
      { id: 'sched-post104-12', tutorId: 'quoc-bao', classPostId: 'post-104', date: '2026-11-24', start: 1170, end: 1215, status: 'confirmed' },
      { id: 'course-4w-toan-upcoming-s01', tutorId: 'quoc-bao', classPostId: 'post-101', requestId: 'demo-01', date: '2026-11-23', start: 450, end: 540, status: 'upcoming' },
      ...base.lessons.filter((l) => l.id.startsWith('history-')),
    ],
    fourWeekCourses: [
      { ...base.fourWeekCourses.find((c) => c.id === 'course-4w-toan-upcoming'), classPostId: 'post-101', requestId: 'demo-01' },
      base.fourWeekCourses.find((c) => c.id === 'course-4w-eng-done'),
    ],
    twoWayReviews: [canonicalDemoData.twoWayReviews[0]],
    wallets: {
      ...base.wallets,
      'demo-learner': {
        ...base.wallets['demo-learner'],
        availableBalance: base.wallets['demo-learner'].availableBalance + runtimeWalletTx.amount,
        ledger: [runtimeWalletTx, ...base.wallets['demo-learner'].ledger],
      },
    },
  };
  delete prePatchState.classFlowSeedVersion;

  const storage = {
    getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(prePatchState) : null),
  };
  const migratedOnce = restoreDemoState(storage, fixedNow);

  assert.equal(migratedOnce.classFlowSeedVersion, 6);
  assert.equal(migratedOnce.lessons.some((l) => l.id === 'sched-post104-11' || l.id === 'sched-post104-12'), false);
  const migratedSeed0 = migratedOnce.lessons.find((l) => l.id === 'seed-0');
  assert.equal(migratedSeed0.classPostId, 'post-108');
  assert.equal(migratedSeed0.courseId, 'course-toan-luyende');
  assert.equal(migratedSeed0.requestId, null);
  assert.equal(migratedSeed0.totalSessions, 12);
  assert.equal(migratedSeed0.notes, 'Ghi chú runtime của gia sư cần giữ nguyên');

  const migratedPost101 = migratedOnce.classPosts.find((p) => p.id === 'post-101');
  assert.equal(migratedPost101.requestId ?? null, null);
  assert.equal(migratedPost101.tutorId, null);
  assert.ok(migratedOnce.classPosts.some((p) => p.id === 'post-107'));
  assert.ok(migratedOnce.classPosts.some((p) => p.id === 'post-108'));
  assert.ok(migratedOnce.classPosts.some((p) => p.id === runtimeUserPost.id));
  assert.equal(migratedOnce.classPosts.find((p) => p.id === 'post-106').status, 'closed');
  assert.equal(migratedOnce.classPosts.find((p) => p.id === 'post-106').totalSessions, 8);
  assert.equal(migratedOnce.requests.find((r) => r.id === 'demo-01').classPostId, null);
  assert.equal(migratedOnce.requests.find((r) => r.id === 'demo-02').totalSessions, 12);
  assert.deepEqual(migratedOnce.escrowTransactions[0].lessonIds, ['course-4w-ielts-active-s09', 'course-4w-ielts-active-s10']);
  assert.ok(migratedOnce.twoWayReviews.some((r) => r.id === 'tw-rev-002'));
  assert.ok(migratedOnce.wallets['demo-learner'].ledger.some((tx) => tx.id === runtimeWalletTx.id));
  assert.equal(selectFourWeekCourses(migratedOnce, { tutorId: 'quoc-bao' }).length, 4);
  assert.equal(getLinkedLessons(migratedOnce, migratedOnce.classPosts.find((p) => p.id === 'post-104')).length, 12);
  assert.equal(getLinkedLessons(migratedOnce, migratedOnce.classPosts.find((p) => p.id === 'post-107')).length, 8);
  assert.equal(getLinkedLessons(migratedOnce, migratedOnce.classPosts.find((p) => p.id === 'post-108')).length, 12);

  // Idempotent restore
  const migratedTwice = restoreDemoState(
    { getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(migratedOnce) : null) },
    fixedNow,
  );
  assert.deepEqual(migratedTwice, migratedOnce);
});

test('Gate 10 v3 migration repairs unlinked demo-02/demo-03 and missing post-104/post-105', () => {
  const base = createDemoState(fixedNow);
  const brokenLegacy = {
    ...base,
    classFlowSeedVersion: 2,
    classPosts: base.classPosts.filter((p) => p.id !== 'post-104' && p.id !== 'post-105'),
    requests: base.requests.map((r) => {
      if (r.id === 'demo-02') {
        return { ...r, classPostId: null, goal: 'Luyện giao tiếp' };
      }
      if (r.id === 'demo-03') {
        return { ...r, classPostId: null, goal: 'Luyện viết' };
      }
      return r;
    }),
  };

  const migrated = restoreDemoState(
    { getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(brokenLegacy) : null) },
    fixedNow,
  );

  assert.equal(migrated.classFlowSeedVersion, 6);
  const post104 = migrated.classPosts.find((p) => p.id === 'post-104');
  const post105 = migrated.classPosts.find((p) => p.id === 'post-105');
  assert.equal(post104?.requestId, 'demo-02');
  assert.equal(post105?.requestId, 'demo-03');
  const demo02 = migrated.requests.find((r) => r.id === 'demo-02');
  const demo03 = migrated.requests.find((r) => r.id === 'demo-03');
  assert.equal(demo02?.classPostId, 'post-104');
  assert.equal(demo03?.classPostId, 'post-105');
  assert.notEqual(demo02?.goal, 'Luyện giao tiếp');
  assert.notEqual(demo03?.goal, 'Luyện viết');
});

test('LearnerMyClasses routes accepted/completed direct requests with lessons to Xem chi tiết lớp', () => {
  const myClassesPath = path.resolve(import.meta.dirname, '../src/features/learner/LearnerMyClasses.jsx');
  const src = fs.readFileSync(myClassesPath, 'utf8');
  assert.match(
    src,
    /const isDirectClass =\s*item\.kind === 'direct_request' &&\s*\(request\?\.status === 'accepted' \|\| Boolean\(request\?\.completed\) \|\| linkedLessons\.length > 0\);/,
  );
  assert.match(src, /item\.kind === 'class_post' \|\| isDirectClass/);
  assert.match(src, /Xem chi tiết lớp[\s\S]*Xem chi tiết yêu cầu/);
});

test('DF-HW-RESUBMIT enforces graded-only resubmission chain, preserves attempt history, and hydrates v4 seed', () => {
  let state = createDemoState(fixedNow);
  const learner = state.users.find((u) => u.id === 'demo-learner');
  const tutor = state.users.find((u) => u.id === 'demo-tutor');

  // Seeded Buổi 7 graded homework present in fresh state
  const s07 = state.lessons.find((l) => l.id === 'history-2026-11-ielts-gb-07');
  const seededHw = s07.homeworkList.find((h) => h.id === 'hw-post104-s07-speaking');
  assert.ok(seededHw);
  assert.equal(seededHw.submissions.length, 1);
  assert.equal(seededHw.submissions[0].score, 7.5);
  assert.equal(seededHw.submissions[0].attemptNumber, 1);

  // (a) Un-graded submission blocks resubmission on Buổi 8
  const s08 = state.lessons.find((l) => l.id === 'course-4w-ielts-active-s08');
  const s08Hw = s08.homeworkList[0];
  const firstS08 = submitLessonHomeworkAssignment(state, learner, s08.id, s08Hw.id, {
    name: 'Speaking_Lan1.pdf',
    dataUrl: canonicalDemoData.fallbackPdfDataUrl || 'data:application/pdf;base64,JVBERi0xLjQ=',
  });
  assert.equal(firstS08.ok, true);
  state = firstS08.state;

  const blockedResubmit = submitLessonHomeworkAssignment(state, learner, s08.id, s08Hw.id, {
    name: 'Speaking_Lan2.pdf',
    dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=',
  });
  assert.ok(blockedResubmit.error);

  // (b) Graded Buổi 7 allows unlimited resubmissions with optional note
  const s07Resub2 = submitLessonHomeworkAssignment(
    state,
    learner,
    s07.id,
    seededHw.id,
    { name: 'MinhAnh_Speaking_Part2_Lan2.pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' },
    { note: 'Em đã sửa ngữ điệu nối âm và bổ sung ví dụ cuối bài.' },
  );
  assert.equal(s07Resub2.ok, true);
  state = s07Resub2.state;

  const afterResub2 = state.lessons
    .find((l) => l.id === s07.id)
    .homeworkList.find((h) => h.id === seededHw.id);
  assert.equal(afterResub2.submissions.length, 2);
  const sub2 = afterResub2.submissions[1];
  assert.equal(sub2.attemptNumber, 2);
  assert.equal(sub2.isResubmission, true);
  assert.equal(sub2.score, null);
  assert.equal(sub2.note, 'Em đã sửa ngữ điệu nối âm và bổ sung ví dụ cuối bài.');

  // Blocked while Lần 2 is still ungraded
  assert.ok(
    submitLessonHomeworkAssignment(state, learner, s07.id, seededHw.id, {
      name: 'MinhAnh_Speaking_Part2_Lan3.pdf',
      dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=',
    }).error,
  );

  // (c) Tutor grades Lần 2 independently without mutating Lần 1
  const gradedResub2 = gradeLessonHomeworkSubmission(state, tutor, s07.id, seededHw.id, sub2.id, {
    score: 9.5,
    feedback: 'Nối âm tự nhiên và ví dụ rất thuyết phục.',
  });
  assert.equal(gradedResub2.ok, true);
  state = gradedResub2.state;

  const afterGrade2 = state.lessons
    .find((l) => l.id === s07.id)
    .homeworkList.find((h) => h.id === seededHw.id);
  assert.equal(afterGrade2.submissions[0].score, 7.5);
  assert.equal(afterGrade2.submissions[1].score, 9.5);
  assert.equal(afterGrade2.submissions[1].feedback, 'Nối âm tự nhiên và ví dụ rất thuyết phục.');

  // (d) Learner can resubmit Lần 3 once Lần 2 is graded
  const s07Resub3 = submitLessonHomeworkAssignment(
    state,
    learner,
    s07.id,
    seededHw.id,
    { name: 'MinhAnh_Speaking_Part2_Lan3.pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' },
    { note: 'Bổ sung thêm từ nối chuyển ý.' },
  );
  assert.equal(s07Resub3.ok, true);
  assert.equal(
    s07Resub3.state.lessons
      .find((l) => l.id === s07.id)
      .homeworkList.find((h) => h.id === seededHw.id).submissions.length,
    3,
  );

  // (e) v3 -> v4 legacy storage migration hydrates Buổi 7 graded homework when missing
  const v3Snapshot = createDemoState(fixedNow);
  v3Snapshot.classFlowSeedVersion = 3;
  v3Snapshot.lessons = v3Snapshot.lessons.map((l) =>
    l.id === s07.id ? { ...l, homeworkList: [] } : l,
  );
  const migratedV4 = restoreDemoState(
    { getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(v3Snapshot) : null) },
    fixedNow,
  );
  assert.equal(migratedV4.classFlowSeedVersion, 6);
  const migratedS07 = migratedV4.lessons.find((l) => l.id === s07.id);
  assert.equal(migratedS07.homeworkList[0].id, 'hw-post104-s07-speaking');
  assert.equal(migratedS07.homeworkList[0].submissions[0].score, 7.5);
});

test('LRN-12 & TUT-02 clock-safe reconcileDemoLessonStatuses prevents stale ongoing on past-ended post-108 sessions', () => {
  // At 2026-11-23T09:00+07:00, seed-0 (15:00-15:45) has NOT started yet -> confirmed, NOT ongoing
  const morningState = createDemoState(fixedNow);
  const seed0Morning = morningState.lessons.find((l) => l.id === 'seed-0');
  const seed1Morning = morningState.lessons.find((l) => l.id === 'seed-1');
  const seed2Morning = morningState.lessons.find((l) => l.id === 'seed-2');
  assert.equal(seed0Morning.date, '2026-11-23');
  assert.equal(seed0Morning.status, 'confirmed');
  assert.equal(seed1Morning.status, 'confirmed');
  assert.equal(seed2Morning.status, 'upcoming');
  assert.equal(seed0Morning.homeworkList[0].startDate, '2026-11-23');
  assert.equal(seed0Morning.homeworkList[0].dueDate, '2026-11-26');

  // At 2026-11-23T15:15+07:00 (inside 15:00-15:45), seed-0 IS ongoing
  const liveDuringState = createDemoState(new Date('2026-11-23T15:15:00+07:00'));
  assert.equal(liveDuringState.lessons.find((l) => l.id === 'seed-0').status, 'ongoing');
  assert.equal(liveDuringState.lessons.find((l) => l.id === 'seed-1').status, 'confirmed');

  // At 2026-12-04T14:00+07:00, fresh state anchors post-108 to next Mon/Wed/Fri (2026-12-07..) with 0 past-ended ongoing
  const dec04Now = new Date('2026-12-04T14:00:00+07:00');
  const dec04State = createDemoState(dec04Now);
  const dec04Post108 = dec04State.lessons.filter((l) => l.classPostId === 'post-108');
  assert.equal(dec04Post108.length, 12);
  assert.equal(dec04Post108[0].date, '2026-12-07');
  assert.equal(dec04Post108[0].status, 'confirmed');
  assert.equal(dec04Post108.some((l) => l.status === 'ongoing'), false);

  // Even on stale stored sessions from 2026-11-30 marked 'ongoing', reconcileDemoLessonStatuses clears past-ended 'ongoing'
  const staleLessons = [
    { id: 'seed-0', classPostId: 'post-108', courseId: 'course-toan-luyende', date: '2026-11-30', start: 900, end: 945, status: 'ongoing' },
    { id: 'seed-1', classPostId: 'post-108', courseId: 'course-toan-luyende', date: '2026-12-02', start: 900, end: 945, status: 'confirmed' },
    { id: 'seed-2', classPostId: 'post-108', courseId: 'course-toan-luyende', date: '2026-12-04', start: 900, end: 945, status: 'upcoming' },
  ];
  const reconciled = reconcileDemoLessonStatuses(staleLessons, dec04Now);
  assert.equal(
    reconciled.some((l) => l.date < '2026-12-04' && l.status === 'ongoing'),
    false,
  );
  assert.equal(reconciled[0].status, 'confirmed');
  assert.equal(reconciled[2].status, 'upcoming');
});

test('Gate 10 v5 Real Legacy Snapshot upgrades 7-session post-106, 3-session post-108, stale seed-0, and pending tutor docs cleanly', () => {
  const dec04Now = new Date('2026-12-04T14:00:00+07:00');
  const base = createDemoState(new Date('2026-11-30T09:00:00+07:00'));

  const v4LegacySnapshot = {
    ...base,
    classFlowSeedVersion: 4,
    classPosts: base.classPosts.map((p) => {
      if (p.id === 'post-106') {
        const legacy106 = { ...p, totalSessions: 7 };
        delete legacy106.courseId;
        return legacy106;
      }
      if (p.id === 'post-108') {
        return { ...p, durationWeeks: 1, totalSessions: 3 };
      }
      return p;
    }),
    lessons: [
      ...base.lessons.filter((l) => l.classPostId !== 'post-106' && !l.id.startsWith('seed-')),
      {
        ...base.lessons.find((l) => l.id === 'seed-0'),
        totalSessions: 3,
        durationWeeks: 1,
        status: 'ongoing',
        notes: 'Ghi chú thực tế cần giữ lại sau nâng cấp v5',
      },
      { ...base.lessons.find((l) => l.id === 'seed-1'), totalSessions: 3, durationWeeks: 1, status: 'confirmed' },
      { ...base.lessons.find((l) => l.id === 'seed-2'), totalSessions: 3, durationWeeks: 1, status: 'upcoming' },
      ...base.lessons
        .filter((l) => l.classPostId === 'post-106')
        .slice(0, 7)
        .map((l) => {
          const copy = { ...l, totalSessions: 7 };
          delete copy.courseId;
          return copy;
        }),
    ],
    fourWeekCourses: base.fourWeekCourses.filter(
      (c) => c.id !== 'course-4w-ly10-done' && c.id !== 'course-toan-luyende',
    ),
    profiles: base.profiles.map((p) =>
      p.id === 'thao-vy' || p.id === 'hoang-phuc'
        ? {
            ...p,
            documents: (p.documents || []).map((d) => ({ ...d, status: 'verified', verified: true })),
            verificationDocuments: (p.verificationDocuments || []).map((d) => ({ ...d, status: 'verified', verified: true })),
            verificationDocs: (p.verificationDocs || []).map((d) => ({ ...d, status: 'verified', verified: true })),
          }
        : p,
    ),
    wallets: {
      ...base.wallets,
      'user-tutor-active-2': {
        ...base.wallets['user-tutor-active-2'],
        availableBalance: 7254000,
        ledger: base.wallets['user-tutor-active-2'].ledger.filter(
          (tx) => tx.id !== 'tx-seed-v2-mai-anh-withdraw-2026-11',
        ),
      },
    },
  };

  const migrated = restoreDemoState(
    { getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(v4LegacySnapshot) : null) },
    dec04Now,
  );

  assert.equal(migrated.classFlowSeedVersion, 6);
  const post106 = migrated.classPosts.find((p) => p.id === 'post-106');
  assert.equal(post106.totalSessions, 8);
  assert.equal(post106.courseId, 'course-4w-ly10-done');
  assert.equal(getLinkedLessons(migrated, post106).length, 8);
  assert.ok(migrated.fourWeekCourses.some((c) => c.id === 'course-4w-ly10-done' && c.completedSessions === 8));

  const post108 = migrated.classPosts.find((p) => p.id === 'post-108');
  assert.equal(post108.durationWeeks, 4);
  assert.equal(post108.totalSessions, 12);
  const post108Lessons = getLinkedLessons(migrated, post108);
  assert.equal(post108Lessons.length, 12);
  assert.equal(post108Lessons.find((l) => l.id === 'seed-0').notes, 'Ghi chú thực tế cần giữ lại sau nâng cấp v5');
  assert.equal(
    post108Lessons.some((l) => l.date < '2026-12-04' && l.status === 'ongoing'),
    false,
    'Past-ended post-108 sessions must never stay ongoing after v5 migration',
  );
  assert.ok(migrated.fourWeekCourses.some((c) => c.id === 'course-toan-luyende' && c.totalSessions === 12));

  // Pending tutor docs must not show verified: true
  for (const pendingId of ['thao-vy', 'hoang-phuc']) {
    const prof = migrated.profiles.find((p) => p.id === pendingId);
    assert.equal(prof.moderationStatus, 'pending');
    for (const list of [prof.documents, prof.verificationDocuments, prof.verificationDocs]) {
      assert.ok(list.every((d) => d.status === 'pending' && d.verified === false), `${pendingId} docs must be pending/unverified`);
    }
  }

  // Mai Anh wallet parity preserved at 7,254,000 === sum(ledger)
  const maiAnhWallet = migrated.wallets['user-tutor-active-2'];
  assert.equal(maiAnhWallet.availableBalance, 7254000);
  assert.equal(
    maiAnhWallet.ledger.reduce((sum, tx) => sum + tx.amount, 0),
    maiAnhWallet.availableBalance,
  );
});

test('PUB-01 & ADM-07 helpArticles accurately explain escrow settlement without demo leaks and pending tutors have unverified docs', () => {
  const articles = canonicalDemoData.publicContent.helpArticles;
  for (const id of ['escrow', 'anti-scam', 'wallet']) {
    const article = articles.find((a) => a.id === id);
    assert.ok(article, `Missing help article ${id}`);
    const text = `${article.title} ${article.description} ${article.items.map((i) => `${i.q} ${i.a}`).join(' ')}`;
    assert.equal(/Hoàn tiền 100%|ứng dụng demo|mô phỏng/i.test(text), false, `Forbidden leak in helpArticle ${id}`);
  }

  for (const pendingId of ['thao-vy', 'hoang-phuc']) {
    const prof = canonicalDemoData.tutorProfiles.find((p) => p.id === pendingId);
    assert.equal(prof.moderationStatus, 'pending');
    for (const list of [prof.documents, prof.verificationDocuments, prof.verificationDocs]) {
      assert.ok(list.every((d) => d.status === 'pending' && d.verified === false));
    }
  }
});
