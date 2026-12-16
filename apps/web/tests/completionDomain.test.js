import test from 'node:test';
import { makeDemoSettledClass } from './demoCloseoutFixture.js';
import { disburseEscrowLesson } from '../src/features/domain/demoDomain.js';
import assert from 'node:assert/strict';
import { createDemoState, respondInChatOffer, completeDomainLesson, cancelDomainLessonWithPenalty, createClassPost, selectTutorProposal, updateDomainSystemSettings, warnUserIssue } from '../src/features/domain/demoDomain.js';
const now = new Date('2026-10-05T06:00:00+07:00');
const learner = { id: 'demo-learner', role: 'learner', fullName: 'Nguyễn Minh Anh' };

test('MASTER-L05 insufficient wallet leaves offer pending and all domain collections unchanged', () => {
  const state = createDemoState(now);
  state.wallets[learner.id].availableBalance = 0;
  const message = state.messages.find(m => m.type === 'custom_offer');
  const next = respondInChatOffer(state, message.id, 'accepted', learner);
  assert.equal(next.messages.find(m => m.id === message.id).offerData.status, 'pending');
  assert.deepEqual(next.escrowTransactions, state.escrowTransactions);
  assert.deepEqual(next.requests, state.requests);
  assert.deepEqual(next.lessons, state.lessons);
});

test('MASTER-A05 invalid settings cannot persist at domain boundary', () => {
  const state = createDemoState(now);
  assert.deepEqual(updateDomainSystemSettings(state, { platformFeePercent: Number.NaN }), state);
  assert.deepEqual(updateDomainSystemSettings(state, { platformFeePercent: -5 }), state);
});

test('MASTER-A09 warning suspension uses configured threshold', () => {
  const state = createDemoState(now);
  state.systemSettings.autoSuspendThreshold = 1;
  const issue = state.issues.find(i => i.targetUser?.id || i.targetUserId || i.relatedTutorId);
  const id = issue.targetUser?.id || issue.targetUserId || issue.relatedTutorId;
  const target = state.users.find(u => u.id === id || u.tutorProfileId === id);
  target.warningCount = 1;
  target.warnings = [];
  target.status = 'active';
  const next = warnUserIssue(state, issue.id, 'Confirmed breach');
  assert.equal(next.users.find(u => u.id === target.id).status, 'suspended');
});

test('MASTER-L03 completed lesson cannot be cancelled or mint compensation', () => {
  const state = createDemoState(now);
  const lesson = state.lessons.find(l => l.status === 'completed');
  const next = cancelDomainLessonWithPenalty(state, lesson.id, 'learner', 1, 'test');
  assert.deepEqual(next, state);
});

test('MASTER-T08 four-week escrow pays the tutor once after evidence and the appeal window', () => {
  const { heldState, closedState, settledState, escrowId } = makeDemoSettledClass(createDemoState(now), 220000, 'master-t08');
  const before = heldState.wallets['demo-tutor'].availableBalance;
  const escrow = heldState.escrowTransactions.find(e => e.id === escrowId);
  assert.equal(escrow.status, 'held');
  assert.equal(escrow.lessonIds.length, 4);
  assert.equal(completeDomainLesson(heldState, 'quoc-bao', escrow.lessonIds[0]).wallets['demo-tutor'].availableBalance, before);
  assert.equal(closedState.wallets['demo-tutor'].availableBalance, before);
  assert.equal(settledState.wallets['demo-tutor'].availableBalance, before + 198000);
  assert.equal(settledState.escrowTransactions.find(e => e.id === escrowId).status, 'disbursed');
  assert.deepEqual(disburseEscrowLesson(settledState, escrowId), settledState);
});

test('MASTER-L09 learner class post publishes directly without Admin approval', () => {
  const state = createDemoState(now);
  const result = createClassPost(state, learner, { subject: 'Tiếng Anh' });
  assert.equal(result.state.classPosts[0].moderationStatus, 'approved');
});

test('MASTER-L10 choosing candidate awaits deposit and opens the same participants thread', () => {
  const state = createDemoState(now);
  const result = selectTutorProposal(state, learner.id, 'prop-201');
  assert.ok(result.threadId);
  assert.equal(result.state.classPosts.find(p => p.id === 'post-101').status, 'awaiting_deposit');
  const thread = result.state.chatThreads.find(t => t.id === result.threadId);
  assert.ok(thread.participants.includes(learner.id));
  assert.ok(thread.participants.includes('demo-tutor'));
});