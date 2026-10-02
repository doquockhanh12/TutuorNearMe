import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarSlots, isSlotAvailable, mergeSelectedSlots, removeSelectedRange } from '../src/features/learner/profileSelection.js';

test('calendar covers 7:00 to 22:00 with twenty contiguous 45-minute rows', () => {
  assert.equal(calendarSlots.length, 20);
  assert.equal(calendarSlots[0].start, 420);
  assert.equal(calendarSlots.at(-1).end, 1320);
  calendarSlots.forEach((slot, index) => {
    assert.equal(slot.end - slot.start, 45);
    if (index) assert.equal(slot.start, calendarSlots[index - 1].end);
  });
});

test('adjacent selections merge regardless of click order and duplicates', () => {
  assert.deepEqual(mergeSelectedSlots(['0:465', '0:420', '0:420']), [{ day: 0, start: 420, end: 510 }]);
});

test('separate days and gaps stay separate', () => {
  assert.deepEqual(mergeSelectedSlots(['1:420', '0:510', '0:420']), [
    { day: 0, start: 420, end: 465 }, { day: 0, start: 510, end: 555 }, { day: 1, start: 420, end: 465 },
  ]);
});

test('deselecting the middle slot splits a merged range', () => {
  assert.deepEqual(mergeSelectedSlots(['0:420', '0:510']), [{ day: 0, start: 420, end: 465 }, { day: 0, start: 510, end: 555 }]);
});

test('removing a summary range clears only its matching cells', () => {
  assert.deepEqual(removeSelectedRange(['0:420', '0:465', '0:555', '1:420'], { day: 0, start: 420, end: 510 }), ['0:555', '1:420']);
});

test('a cell is selectable only when fully inside tutor availability on that day', () => {
  const tutor = { schedule: [{ days: [0], start: '07:00', end: '08:30' }] };
  assert.equal(isSlotAvailable(tutor, 0, calendarSlots[0]), true);
  assert.equal(isSlotAvailable(tutor, 0, calendarSlots[1]), true);
  assert.equal(isSlotAvailable(tutor, 0, calendarSlots[2]), false);
  assert.equal(isSlotAvailable(tutor, 1, calendarSlots[0]), false);
});
