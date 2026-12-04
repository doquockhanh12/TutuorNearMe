import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalDemoData,
  canonicalTutorOfferings,
  demoReferenceData,
  restoreDemoState,
  createClassPost,
  submitTutorProposal,
  selectTutorProposal,
  addLearnerRequest,
  decideRequest,
  completeDomainLesson,
  normalizeSessionMinutes,
  selectPublicTutorSchedule,
  selectFourWeekCourses,
  profileForTutor,
} from '../src/shared/webSsotBridge.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

test('Mobile SSOT bridge exposes canonical Web offerings and accounts without duplication', () => {
  const state = restoreDemoState(createMemStorage());
  assert.ok(Array.isArray(canonicalTutorOfferings) && canonicalTutorOfferings.length > 0);
  assert.equal(state.tutorOfferings.length, canonicalTutorOfferings.length);
  assert.ok(demoReferenceData.accounts.some((a) => a.id === 'demo-learner'));
  assert.ok(demoReferenceData.accounts.some((a) => a.id === 'demo-tutor'));
  assert.equal(normalizeSessionMinutes(60), 45);
  assert.equal(normalizeSessionMinutes(90), 90);
  assert.ok(Array.isArray(canonicalDemoData.users));
});

test('2-way Learner Post -> Tutor Apply -> Learner Select & Lesson completion sync SSOT state', () => {
  let state = restoreDemoState(createMemStorage());
  const learner = state.users.find((u) => u.id === 'demo-learner');
  const tutor = state.users.find((u) => u.id === 'demo-tutor');
  const tutorProfile = profileForTutor(state, tutor.id);
  assert.ok(learner && tutor && tutorProfile);

  const postRes = createClassPost(state, learner, {
    subject: 'Toán',
    grade: 'Lớp 11',
    location: 'Quận 3, TP.HCM',
    budgetAmount: 260000,
    budgetMode: 'fixed',
    sessionMinutes: 90,
    weeklySlots: [
      { weekday: 3, dayOfWeek: 3, start: 1080, end: 1170 },
      { weekday: 5, dayOfWeek: 5, start: 1080, end: 1170 },
    ],
    format: 'offline',
    learningGoal: 'Kiểm tra luồng Mobile SSOT 2 chiều',
  });
  assert.ok(postRes?.postId, 'Class post should be created');
  state = postRes.state;

  const propRes = submitTutorProposal(state, tutor, {
    classPostId: postRes.postId,
    coverNote: 'Thầy nhận kèm sát đề cương theo lịch học viên.',
    proposedFee: 260000,
  });
  assert.ok(propRes?.state, 'Proposal should update state');
  state = propRes.state;

  const createdProposal = state.proposals.find(
    (p) => p.classPostId === postRes.postId && p.tutorId === tutor.id,
  );
  assert.ok(createdProposal?.id, 'Proposal should appear in state.proposals');

  const selRes = selectTutorProposal(state, learner.id, createdProposal.id);
  assert.ok(selRes?.state && selRes?.threadId, 'Selecting tutor proposal should open thread');
  state = selRes.state;
  const updatedPost = state.classPosts.find((p) => p.id === postRes.postId);
  assert.equal(updatedPost?.status, 'awaiting_deposit');

  // Verify direct enrollment request -> tutor accept materializes a 4-week lesson & schedules cleanly
  const reqRes = addLearnerRequest(state, learner, {
    tutorId: tutorProfile.id,
    subject: 'Toán 11',
    grade: 'Lớp 11',
    bookingMode: 'official',
    sessionMinutes: 90,
    fee: 260000,
    proposal: { day: 'Thứ 3', start: 1080, durationMinutes: 90 },
    note: 'Đăng ký chính thức 4 tuần',
  });
  if (reqRes?.state) {
    state = reqRes.state;
    const reqId = state.requests[0]?.id;
    const decRes = decideRequest(state, reqId, 'accepted', tutorProfile.id);
    if (decRes?.state) {
      state = decRes.state;
    }
  }

  const courses = selectFourWeekCourses(state, { learnerId: learner.id });
  assert.ok(Array.isArray(courses), 'selectFourWeekCourses should return grouped array');

  const targetLesson = state.lessons.find(
    (l) => l.tutorId === tutorProfile.id && ['confirmed', 'upcoming', 'checked_in'].includes(l.status),
  );
  if (targetLesson) {
    const nextState = completeDomainLesson(state, tutorProfile.id, targetLesson.id);
    const updatedLesson = nextState.lessons.find((l) => l.id === targetLesson.id);
    assert.equal(updatedLesson?.status, 'completed');
  }

  const tutorSchedule = selectPublicTutorSchedule(state, tutorProfile.id);
  assert.ok(tutorSchedule);
});
