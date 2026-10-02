import test from 'node:test';
import assert from 'node:assert/strict';
import { timetableSlots, acceptanceResult, proposedLessons, cellKey, weekDates, localDateKey } from './tutorSchedule.js';

test('20 contiguous 45-minute periods cover 07:00 to 22:00', () => {
  assert.equal(timetableSlots.length, 20);
  assert.equal(timetableSlots[0].start, 420);
  assert.equal(timetableSlots.at(-1).end, 1320);
  timetableSlots.forEach((slot,index) => { assert.equal(slot.end - slot.start, 45); if (index) assert.equal(slot.start, timetableSlots[index - 1].end); });
});
test('acceptance creates the specified lessons and removes overlapping free slots', () => {
  const request = { id: 'ref-1', subject: 'Toán', learner: 'Lớp 9', area: 'Hà Nội', status: 'pending' };
  const dates = weekDates();
  const occupied = cellKey(localDateKey(dates[0]), 16);
  const untouched = cellKey(localDateKey(dates[0]), 0);
  const state = { requests: [request], lessons: [], availability: [occupied, untouched] };
  const result = acceptanceResult(state, request.id);
  assert.equal(result.state.requests[0].status, 'accepted');
  assert.equal(result.state.lessons.length, 3);
  assert.deepEqual(result.state.availability, [untouched]);
  assert.equal(state.lessons.length, 0);
  assert.ok(acceptanceResult(result.state, request.id).error);
});
test('a conflicting lesson rejects the whole acceptance without changing any state', () => {
  const request = { id: 'ref-2', status: 'pending' };
  const proposed = proposedLessons(request);
  const state = { requests: [request], lessons: [{ ...proposed[1], id: 'existing' }], availability: [] };
  const original = structuredClone(state);
  const result = acceptanceResult(state, request.id);
  assert.ok(result.error);
  assert.equal(result.state, undefined);
  assert.deepEqual(state, original);
});
