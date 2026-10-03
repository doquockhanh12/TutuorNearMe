import test from 'node:test';
import assert from 'node:assert/strict';
import { filterTutorClasses, fitsSavedAvailability, freeTimeRanges, savedFreeSlots } from './tutorClassSearch.js';
import { cellKey, proposedLessons, timetableSlots, weekDates } from './tutorSchedule.js';

const dates = weekDates(0, new Date(2026, 9, 5));
const requests = [
  { id: 'ref-1', subject: 'Toán', area: 'Cầu Giấy, Hà Nội', status: 'pending' },
  { id: 'ref-2', subject: 'Tiếng Anh', area: 'Đống Đa, Hà Nội', status: 'pending' },
  { id: 'req-3', subject: 'Toán lớp 9', area: 'Quận 3', status: 'accepted' },
];
const keysFor = (request) => proposedLessons(request, dates).flatMap((proposal) => timetableSlots.filter((slot) => slot.start >= proposal.start && slot.end <= proposal.end).map((slot) => cellKey(proposal.date, slot.index)));
const available = requests.flatMap(keysFor);

test('requires saved availability covering every complete proposal on its exact date', () => {
  const proposals = proposedLessons(requests[0], dates);
  const keys = keysFor(requests[0]);
  assert.equal(fitsSavedAvailability(proposals, keys, []), true);
  assert.equal(fitsSavedAvailability(proposals, keys.slice(1), []), false);
  assert.equal(fitsSavedAvailability(proposals, keys.map((key) => key.replace('2026-10', '2026-11')), []), false);
  assert.equal(fitsSavedAvailability(proposals, keys, [proposals[0]]), false);
  assert.deepEqual(filterTutorClasses(requests, {}, [], [], dates), []);
});

test('combines multiple choices with OR within a group and AND across groups, inclusive fees', () => {
  assert.deepEqual(filterTutorClasses(requests, { subjects: ['Toán', 'Tiếng Anh'], areas: ['Cầu Giấy, Hà Nội', 'Đống Đa, Hà Nội'], minFee: 180000, maxFee: 200000 }, available, [], dates).map((item) => item.id), ['ref-1', 'ref-2']);
  assert.deepEqual(filterTutorClasses(requests, { subjects: ['Toán'], areas: ['Đống Đa, Hà Nội'] }, available, [], dates), []);
  assert.deepEqual(filterTutorClasses(requests, { minFee: 180000, maxFee: 180000 }, available, [], dates).map((item) => item.id), ['ref-2']);
});

test('saved-time summary excludes booked cells and merges only contiguous same-day slots', () => {
  const keys = ['2026-10-05:0', '2026-10-05:1', '2026-10-05:3', '2026-10-06:0', '2026-10-05:0'];
  const lesson = { date: '2026-10-05', start: 555, end: 600 };
  const slots = savedFreeSlots(keys, [lesson]);
  assert.equal(slots.length, 3);
  assert.deepEqual(freeTimeRanges(slots), [{ date: '2026-10-05', start: 420, end: 510 }, { date: '2026-10-06', start: 420, end: 465 }]);
  assert.deepEqual(keys, ['2026-10-05:0', '2026-10-05:1', '2026-10-05:3', '2026-10-06:0', '2026-10-05:0']);
});
