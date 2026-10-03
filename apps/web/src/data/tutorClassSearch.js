import { cellKey, lessonAt, proposedLessons, timetableSlots } from './tutorSchedule.js';

// Explicit metadata for the existing mock requests; fees are VND per hour.
export const classSearchMetadata = {
  'ref-1': { subject: 'Toán', hourlyFee: 200000 },
  'ref-2': { subject: 'Tiếng Anh', hourlyFee: 180000 },
  'ref-3': { subject: 'Vật lý', hourlyFee: 220000 },
  'req-1': { subject: 'Toán', hourlyFee: 180000 },
  'req-2': { subject: 'Vật lý', hourlyFee: 200000 },
  'req-3': { subject: 'Toán', hourlyFee: 220000 },
};
export const feeBounds = { min: 0, max: 500000, step: 10000 };
export const formatFee = (value) => `${new Intl.NumberFormat('vi-VN').format(value)}đ`;

export function savedFreeSlots(availability, lessons) {
  return [...new Set(availability)].flatMap((key) => {
    const [date, index] = key.split(':');
    const slot = timetableSlots[Number(index)];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !slot || lessonAt(lessons, date, slot)) return [];
    return [{ key, date, ...slot }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index);
}

export function freeTimeRanges(slots) {
  return slots.reduce((ranges, slot) => {
    const previous = ranges.at(-1);
    if (previous?.date === slot.date && previous.end === slot.start) previous.end = slot.end;
    else ranges.push({ date: slot.date, start: slot.start, end: slot.end });
    return ranges;
  }, []);
}

export function fitsSavedAvailability(proposals, availableKeys, lessons) {
  if (!proposals.length) return false;
  const available = new Set(availableKeys);
  return proposals.every((proposal) => {
    const slots = timetableSlots.filter((slot) => slot.start >= proposal.start && slot.end <= proposal.end);
    // Require complete coverage, never infer availability across a missing slot.
    return slots.length > 0 && slots[0].start === proposal.start && slots.at(-1).end === proposal.end
      && slots.every((slot) => available.has(cellKey(proposal.date, slot.index)) && !lessonAt(lessons, proposal.date, slot));
  });
}

export function filterTutorClasses(requests, { subjects = [], areas = [], minFee = feeBounds.min, maxFee = feeBounds.max }, availability, lessons, dates) {
  if (!savedFreeSlots(availability, lessons).length) return [];
  return requests.flatMap((request) => {
    const metadata = classSearchMetadata[request.id];
    if (request.status !== 'pending' || !metadata) return [];
    if (subjects.length && !subjects.includes(metadata.subject)) return [];
    if (areas.length && !areas.includes(request.area)) return [];
    if (metadata.hourlyFee < minFee || metadata.hourlyFee > maxFee) return [];
    const proposals = proposedLessons(request, dates);
    return fitsSavedAvailability(proposals, availability, lessons) ? [{ ...request, ...metadata, title: request.subject, proposals }] : [];
  });
}
