import test from 'node:test';
import assert from 'node:assert/strict';
import { demoReferenceData } from '../src/data/demoReferenceData.js';
import { tutors, subjectOptions, locationOptions } from '../src/data/tutors.js';
import { createDemoState, restoreDemoState, DOMAIN_STORAGE_KEY, updateLearnerRequest, completeDomainLesson, addLearnerRequest } from '../src/features/domain/demoDomain.js';
const now = new Date('2026-10-05T06:00:00+07:00');

test('BUG-001 canonical seed clones immutable data and fixes proposals at seed time', () => {
  const state = createDemoState(now);
  assert.equal(demoReferenceData.accounts.find((a) => a.id === 'demo-tutor').username, 'giabao');
  assert.equal(state.profiles.find((t) => t.id === 'quoc-bao').accountId, 'demo-tutor');
  assert.equal(state.profiles.find((t) => t.id === 'quoc-bao').price, 220000);
  assert.ok(Object.isFrozen(demoReferenceData.requests));
  state.requests[0].goal = 'changed';
  assert.notEqual(demoReferenceData.requests[0].goal, 'changed');
  assert.ok(state.requests.find((r) => r.id === 'ref-1').proposals.every((p) => /^2026-10-/.test(p.date)));
});

test('BUG-002 learner updates cannot complete requests or edit another owner', () => {
  const state = createDemoState(now);
  const result = updateLearnerRequest(state, 'demo-learner', 'demo-02', { status: 'completed' });
  assert.equal(result.requests.find((r) => r.id === 'demo-02').status, 'accepted');
  assert.equal(updateLearnerRequest(state, 'other', 'demo-01', { status: 'cancelled' }).requests[0].status, 'pending');
  assert.equal(updateLearnerRequest(state, 'demo-learner', 'demo-01', { status: 'cancelled' }).requests[0].status, 'cancelled');
});
test('BUG-001 legacy stores migrate once without deleting or becoming the active source', () => {
  const map = new Map([['tnm.learnerRequests', JSON.stringify([{id:'legacy-created',tutorId:'quoc-bao',status:'Chờ phản hồi',proposals:[{date:'2026-10-08',start:1140,end:1185}]}])]]);
  const storage = { getItem: (key) => map.get(key) || null };
  const state = restoreDemoState(storage, now);
  assert.equal(state.requests.find((r) => r.id === 'legacy-created').learnerId, 'demo-learner');
  assert.equal(state.requests.find((r) => r.id === 'legacy-created').status, 'pending');
  assert.ok(map.has('tnm.learnerRequests'));
  map.set(DOMAIN_STORAGE_KEY, JSON.stringify(state));
  map.set('tnm.learnerRequests', '[]');
  assert.ok(restoreDemoState(storage, now).requests.some((r) => r.id === 'legacy-created'));
});

test('BUG-003 persisted requests use codes and completed lessons do not change accepted code', () => {
  const state = createDemoState(now);
  assert.ok(state.requests.every((r) => ['pending','accepted','rejected','cancelled'].includes(r.status)));
  assert.equal(state.requests.find((r) => r.id === 'demo-03').status, 'accepted');
});

test('BUG-013 directory is a canonical fixture projection rather than another identity seed', () => {
  assert.equal(tutors, demoReferenceData.tutorProfiles);
  const state = createDemoState(now);
  assert.equal(state.profiles.find((t) => t.id === 'quoc-bao').sessionMinutes, state.settings['quoc-bao'].sessionMinutes);
});

test('BUG-013 public filter options represent the canonical directory without another catalog seed', () => {
  assert.deepEqual(new Set(subjectOptions.slice(1)), new Set(tutors.flatMap((t) => t.subjects)));
  assert.deepEqual(new Set(locationOptions.slice(1)), new Set(tutors.map((t) => t.location)));
});

test('BUG-014 only confirmed/upcoming lessons belonging to the tutor can complete', () => {
  for (const status of ['confirmed','upcoming','pending','completed','cancelled']) {
    const state = createDemoState(now);
    state.lessons[0].status = status;
    assert.equal(completeDomainLesson(state, 'quoc-bao', state.lessons[0].id).lessons[0].status,
      ['confirmed','upcoming'].includes(status) ? 'completed' : status);
    assert.equal(completeDomainLesson(state, 'different-owner', state.lessons[0].id).lessons[0].status, status);
  }
});

test('BUG-010 submit rechecks the clock and rejects stale selections without changing state', () => {
  const state = createDemoState(now);
  const values = { tutorId:'quoc-bao', subjects:['Tiếng Anh'], levels:['THCS'], formats:['Online'],
    format:'Online', goal:state.requests[1].goal, proposals:[{date:'2026-10-06',start:1080,end:1125}] };
  const user = demoReferenceData.accounts[0];
  const valid = addLearnerRequest(state,user,values,now);
  assert.ok(valid.id);
  assert.equal(valid.state.requests.at(-1).learnerId,'demo-learner');
  assert.equal(valid.state.requests.at(-1).tutorId,'quoc-bao');
  assert.ok(addLearnerRequest(state,user,values,new Date('2026-10-06T19:00:00+07:00')).error);
  assert.equal(state.requests.length,9);
});
