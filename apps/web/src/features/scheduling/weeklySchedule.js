import { TIMELINE_START, TIMELINE_END } from './timelineGeometry.js';

export const weekdays = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'];

export const emptyWeeklySchedule = () => ({ timezone: 'Asia/Ho_Chi_Minh', slots: [] });

// Session end time must fit in the same calendar day. 24:00 is an end boundary,
// never a selectable start; 05:00 is only a visual buffer in the editor.
export function canScheduleSession(startMinute, sessionMinutes) {
  return Number.isInteger(startMinute) && Number.isInteger(sessionMinutes)
    && sessionMinutes >= 15 && sessionMinutes <= 480
    && startMinute >= TIMELINE_START && startMinute + sessionMinutes <= TIMELINE_END;
}

// A session occupies the half-open interval [start, start + duration).
// Back-to-back lessons are valid; intersecting times on the same weekday are not.
// Exclude the source slot when validating a drag/move operation.
export function canPlaceWeeklySlot(slots, weekday, startMinute, sessionMinutes, excludeSlot = null) {
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 ||
      !canScheduleSession(startMinute, sessionMinutes)) return false;
  const end = startMinute + sessionMinutes;
  return !(slots || []).some(slot => {
    if (slot.weekday !== weekday ||
        (excludeSlot && slot.weekday === excludeSlot.weekday && slot.startsAt === excludeSlot.startsAt)) return false;
    const match = typeof slot.startsAt === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startsAt);
    if (!match) return true;
    const [hour, minute] = slot.startsAt.split(':').map(Number);
    const otherStart = hour * 60 + minute;
    return startMinute < otherStart + sessionMinutes && end > otherStart;
  });
}

export function weeklyScheduleError(schedule, sessionMinutes) {
  if (!schedule?.slots?.length) return 'Chọn ít nhất một buổi học mỗi tuần.';
  try { new Intl.DateTimeFormat('vi-VN', { timeZone: schedule.timezone }); } catch { return 'Múi giờ không hợp lệ.'; }
  if (!Number.isInteger(sessionMinutes) || sessionMinutes < 15 || sessionMinutes > 480) return 'Thời lượng phải từ 15 đến 480 phút.';
  const ranges = [];
  for (const slot of schedule.slots) {
    if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startsAt)) return 'Chọn thứ và giờ bắt đầu hợp lệ.';
    const [hour, minute] = slot.startsAt.split(':').map(Number);
    const start = hour * 60 + minute, end = start + sessionMinutes;
    if (!canScheduleSession(start, sessionMinutes)) return 'Buổi học phải bắt đầu từ 06:00 và kết thúc chậm nhất lúc 24:00.';
    if (ranges.some(range => range.weekday === slot.weekday && range.start < end && range.end > start)) return 'Lịch học trùng nhau.';
    ranges.push({ weekday: slot.weekday, start, end });
  }
  return '';
}

export const weeklySlotLabel = slot => `${weekdays[slot.weekday - 1]} · ${slot.startsAt}`;