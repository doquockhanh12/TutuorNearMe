// API-only fixture preparation; imported by the root-controlled authorized Staging runner.
// No login, connection, mutation, or execution occurs on import.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function prepareMarketplaceFixtures(runtime, fixtures) {
  const { learner, tutor, call, record } = runtime;
  const { testRun } = fixtures;
  assert.match(testRun, /^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  assert.equal(typeof fixtures.makeDirect, 'function');
  assert.ok(fixtures.disciplineId);
  const state = runtime.objects.marketplaceFixtures ??= { testRun };
  assert.equal(state.testRun, testRun);
  const save = () => runtime.save('objects.json', runtime.objects);
  const blocked = [];

  async function draft(kind) {
    let source = state[`${kind}Draft`];
    if (!source) {
      const free = await fixtures.makeDirect(`${testRun}:marketplace-${kind}`, { feeMinor: '200000', sessionCount: 5 });
      assert.equal(free.availabilitySlotIds.length, 5);
      const query = `from=${encodeURIComponent(free.startsAt)}&to=${encodeURIComponent(free.endsAt)}`;
      const availability = (await call(tutor, `tutors/me/availability?${query}`, 200)).data;
      const slots = free.availabilitySlotIds.map(id => availability.slots.find(slot => slot.id === id && slot.status === 'available'));
      assert.ok(slots.every(Boolean));
      for (const slot of slots) assert.equal(Date.parse(slot.ends_at) - Date.parse(slot.starts_at), 15 * 60000);
      source = state[`${kind}Draft`] = { offeringId: free.offeringId, availabilitySlotIds: free.availabilitySlotIds,
        classBody: { operationId: randomUUID(), disciplineId: fixtures.disciplineId,
          title: `${testRun} marketplace ${kind}`, learningGoal: `${testRun}:marketplace-${kind}`,
          feePerSessionMinor: '200000', sessionMinutes: 15, format: 'online',
          ...(fixtures.educationLevelId ? { educationLevelIds: [fixtures.educationLevelId] } : {}),
          slots: slots.map(slot => ({ startsAt: slot.starts_at, endsAt: slot.ends_at })) } };
      save();
    }
    if (!source.classId) {
      const created = (await call(learner, 'classes', 201, source.classBody)).data;
      assert.equal(created.feePerSessionMinor, '200000'); assert.equal(created.currency, 'VND');
      source.classId = created.id; save();
    }
    const current = (await call(learner, `classes/${source.classId}`, 200)).data;
    assert.equal(current.learning_goal, source.classBody.learningGoal);
    assert.equal(current.feePerSessionMinor, '200000'); assert.equal(current.currency, 'VND');
    assert.equal(current.session_minutes, 15); assert.equal(current.class_post_schedule_slots.length, 5);
    assert.equal(current.status, 'open');
    if (current.moderation_status !== 'approved') {
      assert.equal(current.moderation_status, 'pending', 'Do not bypass rejected or removed moderation');
      const detail = { kind, classId: source.classId, learnerId: learner.account.appUserId,
        learningGoal: source.classBody.learningGoal, moderationStatus: current.moderation_status };
      blocked.push(detail);
      record(`Marketplace ${kind} fixture awaits scoped class moderation`, 'BLOCKED', detail);
    }
    return { source, approved: current.moderation_status === 'approved' };
  }

  const application = await draft('application');
  const offer = await draft('offer');

  if (application.approved) {
    const source = application.source;
    source.applyBody ??= { operationId: randomUUID(), offeringId: source.offeringId,
      coverNote: `${testRun}: Tutor accepts the Learner's exact five-session fixed tuition and schedule.` };
    save();
    if (!state.application) {
      const result = (await call(tutor, `classes/${source.classId}/applications`, 201, source.applyBody)).data;
      assert.equal(result.status, 'submitted'); assert.equal(result.feePerSessionMinor, '200000');
      state.application = { classId: source.classId, applicationId: result.id }; save();
    }
    fixtures.application = state.application;
    record('Namespaced five-session class application fixture prepared through API', 'PASS', state.application);
  }

  if (offer.approved) {
    const source = offer.source;
    source.conversationBody ??= { operationId: randomUUID(), counterpartyUserId: learner.account.appUserId, classId: source.classId };
    save();
    if (!source.conversationId) {
      const conversation = (await call(tutor, 'conversations', 201, source.conversationBody)).data;
      assert.equal(conversation.class_post_id, source.classId); source.conversationId = conversation.id; save();
    }
    source.invitationBody ??= { operationId: randomUUID(), offeringId: source.offeringId, format: 'online' };
    save();
    if (!state.offer) {
      const invitation = (await call(tutor, `conversations/${source.conversationId}/invitations`, 201, source.invitationBody)).data;
      assert.equal(invitation.status, 'pending'); assert.equal(invitation.feePerSessionMinor, '200000'); assert.equal(invitation.currency, 'VND');
      state.offer = { offerId: invitation.offerId, classId: source.classId, conversationId: source.conversationId, messageId: invitation.messageId };
      save();
    }
    fixtures.offer = state.offer;
    record('Namespaced five-session fixed commercial invitation prepared through API', 'PASS', state.offer);
  }

  return { result: blocked.length ? 'BLOCKED' : 'PASS', testRun, application: fixtures.application ?? null,
    offer: fixtures.offer ?? null, moderationRequired: blocked,
    continuation: blocked.length ? 'Root may approve only these new pending class IDs and exact learningGoal namespace, then call prepareMarketplaceFixtures again.' : null };
}
