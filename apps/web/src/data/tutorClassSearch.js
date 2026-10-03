import { containsRange, getBookableRanges, proposedLessons, isValidAvailability } from './tutorSchedule.js';

// Explicit metadata for existing mock requests; fees are VND per hour.
export const classSearchMetadata = {
  'ref-1': { subject: 'Toán', hourlyFee: 200000 },
  'ref-2': { subject: 'Tiếng Anh', hourlyFee: 180000 },
  'ref-3': { subject: 'Vật lý', hourlyFee: 220000 },
  'req-1': { subject: 'Toán', hourlyFee: 180000 },
  'req-2': { subject: 'Vật lý', hourlyFee: 200000 },
  'req-3': { subject: 'Toán', hourlyFee: 220000 },
};
export const feeBounds = { min: 0, max: 500000, step: 10000 };
export const formatFee = (value) => new Intl.NumberFormat('vi-VN').format(value) + 'đ';
export const savedFreeRanges = (availability, lessons) => getBookableRanges(availability, lessons);
export function fitsSavedAvailability(proposals, availability, lessons) {
  const free = savedFreeRanges(availability, lessons);
  return proposals.length > 0 && proposals.every((proposal) => isValidAvailability(proposal) && free.some((range) => containsRange(range, proposal)));
}
export function filterTutorClasses(requests, { subjects = [], areas = [], minFee = feeBounds.min, maxFee = feeBounds.max }, availability, lessons, dates) {
  if (!savedFreeRanges(availability, lessons).length) return [];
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
