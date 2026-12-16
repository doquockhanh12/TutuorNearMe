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
import { fundDemoDirectRequest, processDemoSchedulingBatches } from '../../web/src/features/domain/demoDomain.js';
import { confirmSessionCompletion } from '../../web/src/features/domain/learning.js';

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

test('2-way Learner Post -> Tutor Apply -> Learner Select & Lesson completion sync SSOT state', (t) => {
  const createdAt = new Date('2027-02-01T08:00:00+07:00');
  let state = restoreDemoState(createMemStorage(), createdAt);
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

  const offering = state.tutorOfferings.find(item => item.id === 'cls-ielts-65-speaking-writing');
  assert.equal(offering?.tutorId, tutorProfile.id);
  assert.ok(offering.formats.includes('Online'));
  const slot = offering.weeklySlots.find(item => item.dayOfWeek === 4);
  assert.ok(slot, 'Offering must include a Thursday slot');

  const requestResult = addLearnerRequest(state, learner, {
    tutorId: tutorProfile.id,
    offeringId: offering.id,
    subject: offering.subject,
    subjects: [offering.subject],
    levels: [offering.levels[0]],
    format: 'Online',
    formats: ['Online'],
    sessionMinutes: offering.sessionMinutes,
    proposals: [{ id: 'thursday-1830', weekday: slot.dayOfWeek, startsAt: '18:30', start: slot.start, end: slot.end }],
    goal: 'Luyện hội thoại và bài thi IELTS trong bốn tuần.',
  }, createdAt);
  assert.ok(requestResult.id && requestResult.state, requestResult.error);
  state = requestResult.state;
  const requestId = requestResult.id;
  const requestIn = snapshot => snapshot.requests.find(request => request.id === requestId);
  const lessonsIn = snapshot => snapshot.lessons.filter(lesson => lesson.requestId === requestId);
  assert.equal(requestIn(state)?.funding.consentStatus, 'awaiting_tutor');

  const accepted = decideRequest(state, requestId, 'accepted', tutorProfile.id, new Date(+createdAt + 1000));
  assert.ok(accepted.state, accepted.error);
  assert.equal(requestIn(accepted.state)?.status, 'pending');
  assert.equal(requestIn(accepted.state)?.funding.consentStatus, 'approved');
  assert.equal(requestIn(accepted.state)?.funding.fundingStatus, 'unfunded');
  assert.deepEqual(lessonsIn(accepted.state), []);
  assert.deepEqual(accepted.state.wallets, state.wallets);
  assert.deepEqual(accepted.state.escrowTransactions, state.escrowTransactions);

  const funded = fundDemoDirectRequest(accepted.state, learner, requestId, new Date(+createdAt + 2000));
  assert.ok(funded.ok && funded.state && funded.escrowId, funded.error);
  assert.equal(requestIn(funded.state)?.funding.fundingStatus, 'reserved');
  assert.deepEqual(lessonsIn(funded.state), []);
  assert.equal(funded.state.wallets[learner.id].availableBalance, state.wallets[learner.id].availableBalance - 4 * offering.price);

  state = processDemoSchedulingBatches(funded.state, new Date(+createdAt + 3000));
  assert.equal(requestIn(state)?.status, 'accepted');
  assert.equal(requestIn(state)?.funding.fundingStatus, 'bound');
  const escrow = state.escrowTransactions.find(item => item.id === funded.escrowId);
  assert.equal(escrow?.status, 'held');
  assert.equal(escrow.amount, 4 * offering.price);
  const lessons = lessonsIn(state);
  assert.equal(lessons.length, 4);
  assert.deepEqual(lessons.map(lesson => lesson.sessionIndex), [1, 2, 3, 4]);
  assert.ok(lessons.every(lesson => lesson.learnerId === learner.id && lesson.tutorId === tutorProfile.id
    && lesson.start === slot.start && lesson.end === slot.end && lesson.status === 'confirmed'));
  const timeOf = (lesson, field) => Date.parse(lesson.date + 'T00:00:00+07:00') + lesson[field] * 60_000;
  assert.deepEqual(lessons.slice(1).map((lesson, i) => timeOf(lesson, 'start') - timeOf(lessons[i], 'start')),
    [1, 1, 1].map(() => 7 * 24 * 60 * 60 * 1000));

  const courses = selectFourWeekCourses(state, { learnerId: learner.id });
  assert.ok(Array.isArray(courses), 'selectFourWeekCourses should return grouped array');
  const course = courses.find(item => item.requestId === requestId);
  assert.equal(course?.totalSessions, 4);
  assert.equal(course.completedSessions, 0);

  const [first, next] = lessons;
  const opensAt = timeOf(first, 'end');
  const deadline = timeOf(next, 'start');
  t.mock.timers.enable({ apis: ['Date'], now: opensAt - 1 });
  assert.equal(completeDomainLesson(state, tutorProfile.id, first.id), state);
  assert.ok(confirmSessionCompletion(state, learner, first.id, {}, new Date(opensAt - 1)).error);
  assert.ok(confirmSessionCompletion(state, learner, first.id, {}, new Date(deadline)).error);

  t.mock.timers.setTime(opensAt);
  const tutorConfirmed = completeDomainLesson(state, tutorProfile.id, first.id);
  const pendingLesson = lessonsIn(tutorConfirmed).find(lesson => lesson.id === first.id);
  assert.equal(pendingLesson?.tutorConfirmedCompletedAt, new Date(opensAt).toISOString());
  assert.equal(pendingLesson.status, 'confirmed');
  assert.equal(pendingLesson.learnerConfirmedCompletedAt, undefined);
  assert.deepEqual(tutorConfirmed.wallets, state.wallets);
  assert.deepEqual(tutorConfirmed.escrowTransactions, state.escrowTransactions);

  const learnerConfirmed = confirmSessionCompletion(tutorConfirmed, learner, first.id, {}, new Date(deadline - 1));
  assert.ok(learnerConfirmed.ok, learnerConfirmed.error);
  const completed = lessonsIn(learnerConfirmed.state).find(lesson => lesson.id === first.id);
  assert.equal(completed?.status, 'completed');
  assert.equal(completed.learnerConfirmedCompletedAt, new Date(deadline - 1).toISOString());
  assert.equal(completed.tutorConfirmedCompletedAt, pendingLesson.tutorConfirmedCompletedAt);
  assert.deepEqual(learnerConfirmed.state.wallets, state.wallets);
  assert.deepEqual(learnerConfirmed.state.escrowTransactions, state.escrowTransactions);
  assert.equal(selectFourWeekCourses(learnerConfirmed.state, { learnerId: learner.id })
    .find(item => item.requestId === requestId)?.completedSessions, 1);

  const last = lessons.at(-1);
  const lastDeadline = timeOf(last, 'end') + 12 * 60 * 60 * 1000;
  assert.ok(confirmSessionCompletion(state, learner, last.id, {}, new Date(lastDeadline - 1)).ok);
  assert.ok(confirmSessionCompletion(state, learner, last.id, {}, new Date(lastDeadline)).error);

  const tutorSchedule = selectPublicTutorSchedule(state, tutorProfile.id);
  assert.ok(tutorSchedule);
});
