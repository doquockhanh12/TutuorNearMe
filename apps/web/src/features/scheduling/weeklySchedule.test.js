import test from 'node:test';
import assert from 'node:assert/strict';
import { canPlaceWeeklySlot, canScheduleSession, weeklyScheduleError } from './weeklySchedule.js';

test('session duration must end at or before 24:00 and start no earlier than 06:00', () => {
  for (const [start, duration] of [[360, 45], [1395, 45], [1350, 90], [360, 480]]) {
    assert.equal(canScheduleSession(start, duration), true, `expected ${start} + ${duration} valid`);
  }
  for (const [start, duration] of [[300, 45], [1439, 45], [1420, 45], [1440, 45], [1396, 45], [1395, 60], [1380, 90], [480, 0], [480, 481]]) {
    assert.equal(canScheduleSession(start, duration), false, `expected ${start} + ${duration} invalid`);
  }
});

test('weekly schedule validates both lower and upper clock boundaries', () => {
  const weekly = startsAt => ({timezone: 'Asia/Ho_Chi_Minh', slots:[{weekday:1, startsAt}]});
  assert.equal(weeklyScheduleError(weekly('23:15'), 45), '');
  assert.equal(weeklyScheduleError(weekly('23:40'), 45), 'Buổi học phải bắt đầu từ 06:00 và kết thúc chậm nhất lúc 24:00.');
  assert.equal(weeklyScheduleError(weekly('05:55'), 45), 'Buổi học phải bắt đầu từ 06:00 và kết thúc chậm nhất lúc 24:00.');
  assert.equal(weeklyScheduleError(weekly('22:30'), 90), '');
  assert.equal(weeklyScheduleError(weekly('23:15'), 90), 'Buổi học phải bắt đầu từ 06:00 và kết thúc chậm nhất lúc 24:00.');
});
test('overlap validation rejects intersecting sessions but allows back-to-back and separate weekdays', () => {
  const slots = [{ weekday: 1, startsAt: '18:00' }, { weekday: 4, startsAt: '18:00' }];
  assert.equal(canPlaceWeeklySlot(slots, 1, 18 * 60 + 5, 45), false);
  assert.equal(canPlaceWeeklySlot(slots, 1, 18 * 60 + 30, 45), false);
  assert.equal(canPlaceWeeklySlot(slots, 1, 18 * 60, 45), false);
  assert.equal(canPlaceWeeklySlot(slots, 1, 18 * 60 + 45, 45), true);
  assert.equal(canPlaceWeeklySlot(slots, 1, 17 * 60 + 15, 45), true);
  assert.equal(canPlaceWeeklySlot(slots, 2, 18 * 60 + 5, 45), true);
  assert.equal(canPlaceWeeklySlot(slots, 1, 18 * 60 + 5, 45, slots[0]), true);
  assert.equal(canPlaceWeeklySlot(slots, 4, 18 * 60 + 5, 45, slots[0]), false);
  assert.equal(canPlaceWeeklySlot(slots, 1, 5 * 60, 45), false);
  assert.equal(canPlaceWeeklySlot(slots, 1, 23 * 60 + 40, 45), false);
});

test('full weekly validation rejects same-day overlap and permits abutting sessions', () => {
  const schedule = times => ({
    timezone: 'Asia/Ho_Chi_Minh',
    slots: times.map(startsAt => ({ weekday: 1, startsAt })),
  });
  assert.equal(weeklyScheduleError(schedule(['18:00', '18:30']), 45), 'Lịch học trùng nhau.');
  assert.equal(weeklyScheduleError(schedule(['18:00', '18:00']), 45), 'Lịch học trùng nhau.');
  assert.equal(weeklyScheduleError(schedule(['18:00', '18:45']), 45), '');
  assert.equal(weeklyScheduleError(schedule(['18:00', '19:00']), 45), '');
  assert.equal(weeklyScheduleError({timezone:'Asia/Ho_Chi_Minh',slots:[
    {weekday:1,startsAt:'18:00'},{weekday:4,startsAt:'18:00'}
  ]},45), '');
  assert.equal(weeklyScheduleError(schedule(['18:00', '19:00']), 90), 'Lịch học trùng nhau.');
});
