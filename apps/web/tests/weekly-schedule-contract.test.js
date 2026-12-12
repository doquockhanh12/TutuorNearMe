import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyWeeklySchedule, weeklyScheduleError } from '../src/features/scheduling/weeklySchedule.js';
import { schedulingMessage } from '../src/features/scheduling/schedulingStatus.js';
import { createLearnerActions, mapTutor } from '../src/api/learner.js';
import { setSessionCsrf, clearApiSession } from '../src/api/client.js';
import { createTutorOffering } from '../src/api/tutorOfferings.js';
import { financialError } from '../src/api/payments.js';

test('weekly schedule validates timezone, boundaries and overlapping sessions', () => {
  const schedule = { ...emptyWeeklySchedule(), slots: [{ weekday: 1, startsAt: '18:00' }, { weekday: 1, startsAt: '19:00' }] };
  assert.equal(weeklyScheduleError(schedule, 60), '');
  assert.ok(weeklyScheduleError({ ...schedule, timezone: 'invented/timezone' }, 60));
  assert.ok(weeklyScheduleError({ ...schedule, slots: [{ weekday: 8, startsAt: '18:00' }] }, 60));
  assert.ok(weeklyScheduleError({ ...schedule, slots: [{ weekday: 1, startsAt: '23:30' }] }, 60));
  assert.ok(weeklyScheduleError(schedule, 90));
  assert.ok(weeklyScheduleError(emptyWeeklySchedule(), 60));
});

test('TUT-06 Vietnam weekly schedules keep all seven days and local hour boundaries across browser timezones', () => {
  const previous = process.env.TZ;
  const slots = Array.from({ length: 7 }, (_, day) => ({ weekday: day + 1, startsAt: '06:00' }));
  const local = { ...emptyWeeklySchedule(), slots: [...slots, { weekday: 7, startsAt: '23:00' }] };
  try {
    for (const timezone of ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh']) {
      process.env.TZ = timezone;
      assert.equal(weeklyScheduleError(local, 60), '');
      assert.match(weeklyScheduleError({ ...local, slots: [{ weekday: 1, startsAt: '05:00' }] }, 60), /06:00/);
      assert.match(weeklyScheduleError({ ...local, slots: [{ weekday: 7, startsAt: '23:01' }] }, 60), /24:00/);
      assert.match(weeklyScheduleError({ ...local, slots: [...slots, { weekday: 1, startsAt: '06:59' }] }, 60), /trùng/);
      assert.equal(weeklyScheduleError({ ...local, slots: [...slots, { weekday: 1, startsAt: '07:00' }] }, 60), '');
      assert.equal(local.timezone, 'Asia/Ho_Chi_Minh');
      assert.deepEqual(local.slots.slice(0, 7), slots);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('two offerings of the same tutor keep separate card IDs and shared profile navigation', () => {
  const rows = ['math', 'music'].map(offeringId => mapTutor({ id: 'tutor', offeringId,
    tutor_offerings: [{ id: offeringId, tutor_offering_formats: [], tutor_offering_education_levels: [] }] }));
  assert.deepEqual(rows.map(row => row.id), ['math', 'music']);
  assert.deepEqual(rows.map(row => row.tutorId), ['tutor', 'tutor']);
});

test('queued or failed receipts never claim a confirmed match', () => {
  for (const status of ['queued', 'processing', 'failed']) assert.match(schedulingMessage({ status }), /chưa xác nhận|Chưa xác nhận/);
  assert.match(schedulingMessage({ status: 'completed', requestId: 'r', winnerIds: ['other'] }), /chưa được ghép/);
  assert.match(schedulingMessage({ status: 'completed', requestId: 'r', winnerIds: ['r'] }), /đã xác nhận ghép/);
});

test('request creation sends offering schedule IDs without shared availability or dated slots', async () => {
  const original = globalThis.fetch, calls = [];
  setSessionCsrf('test');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ id: 'request' }), { status: 201 });
  };
  try {
    const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => ({}), refresh: async () => {} });
    assert.equal((await actions.createRequest({ offeringId: 'offering', proposals: [{ id: 'weekly-slot' }], formats: ['online'], goal: 'Learn', operationId: 'operation' })).ok, true);
    assert.deepEqual(calls, [{ path: '/api/requests', body: { operationId: 'operation', offeringId: 'offering', scheduleSlotIds: ['weekly-slot'], format: 'online', goal: 'Learn' } }]);
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('bookmarks mutate the offering endpoint and preserve a sibling offering', async () => {
  const original = globalThis.fetch, calls = [];
  setSessionCsrf('test');
  globalThis.fetch = async (path, options) => { calls.push({ path, method: options.method }); return new Response(null, { status: 204 }); };
  try {
    const actions = createLearnerActions({ user: { id: 'learner' }, getState: () => ({ savedByAccount: { learner: ['first', 'second'] } }), refresh: async () => {} });
    await actions.setSaved(['second']);
    assert.deepEqual(calls, [{ path: '/api/users/me/saved-offerings/first', method: 'DELETE' }]);
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('publishing a tutor class sends an active offering with weekly schedule and real catalog IDs', async () => {
  const original = globalThis.fetch, calls = [];
  const schedule = { ...emptyWeeklySchedule(), slots: [{ weekday: 1, startsAt: '06:00' }, { weekday: 7, startsAt: '23:00' }] };
  setSessionCsrf('test');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, body: options.body ? JSON.parse(options.body) : null });
    return new Response(JSON.stringify(options.method === 'POST' ? { id: 'offering' } : { id: 'offering', schedule }), { status: 200 });
  };
  try {
    const result = await createTutorOffering({ operationId: 'operation', title: 'Class', subjectId: 'math', sessionMinutes: 60, feePerSessionMinor: '250000', teachingFormats: ['online'], educationLevelIds: ['grade'], skillLevelIds: [], schedule, published: true });
    assert.equal(result.ok, true);
    assert.equal(calls[0].path, '/api/tutors/me/offerings');
    assert.equal(calls[0].body.status, 'active');
    assert.equal(calls[0].body.operationId, 'operation');
    assert.deepEqual(calls[0].body.schedule, schedule);
    assert.deepEqual(calls[0].body.formats, ['online']);
    assert.deepEqual(calls[0].body.educationLevelIds, ['grade']);
    assert.equal(Object.hasOwn(calls[0].body, 'slots'), false);
  } finally { globalThis.fetch = original; clearApiSession(); }
});

test('attendance guards show actionable text without reporting completion', () => {
  for (const code of ['ATTENDANCE_REVIEW_REQUIRED', 'TF014']) assert.match(financialError({ code }), /xem xét/);
  for (const code of ['ATTENDANCE_REQUIRED', 'TF015']) assert.match(financialError({ code }), /điểm danh/);
});
