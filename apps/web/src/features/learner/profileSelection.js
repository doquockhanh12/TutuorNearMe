import { weekDays } from '../../data/tutorProfiles.js';

export const calendarSlots = Array.from({ length: 20 }, (_, index) => ({ start: 420 + index * 45, end: 465 + index * 45 }));
export const slotKey = (day, start) => `${day}:${start}`;
export const formatMinutes = (minutes) => `${Math.floor(minutes / 60)}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`;
export const rangeLabel = (range) => `${formatMinutes(range.start)}–${formatMinutes(range.end)}`;
export const scheduleLabel = (range) => `${weekDays[range.day]}, ${rangeLabel(range)}`;
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function isSlotAvailable(tutor, day, slot) {
  return tutor.schedule.some((range) => range.days.includes(day) && minutes(range.start) <= slot.start && minutes(range.end) >= slot.end);
}

export function mergeSelectedSlots(keys) {
  const sorted = [...new Set(keys)].map((key) => {
    const [day, start] = key.split(':').map(Number);
    return { day, start, end: start + 45 };
  }).sort((first, second) => first.day - second.day || first.start - second.start);
  return sorted.reduce((ranges, slot) => {
    const previous = ranges.at(-1);
    if (previous?.day === slot.day && previous.end === slot.start) previous.end = slot.end;
    else ranges.push({ ...slot });
    return ranges;
  }, []);
}

export function removeSelectedRange(keys, range) {
  return keys.filter((key) => {
    const [day, start] = key.split(':').map(Number);
    return day !== range.day || start < range.start || start >= range.end;
  });
}
