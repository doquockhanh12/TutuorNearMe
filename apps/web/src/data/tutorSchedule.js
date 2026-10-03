export const SLOT_MINUTES = 45;
export const START_MINUTES = 7 * 60;
export const END_MINUTES = 22 * 60;
export const timetableDays = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];
export const timeLabel = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const timetableSlots = Array.from({ length: (END_MINUTES - START_MINUTES) / SLOT_MINUTES }, (_, index) => ({ index, start: START_MINUTES + index * SLOT_MINUTES, end: START_MINUTES + (index + 1) * SLOT_MINUTES }));
export function localDateKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
export function weekDates(offset = 0, now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + offset * 7);
  return Array.from({ length: 7 }, (_, index) => { const date = new Date(monday); date.setDate(monday.getDate() + index); return date; });
}
export const cellKey = (date, index) => `${date}:${index}`;
export function lessonAt(lessons, date, slot) { return lessons.find((lesson) => lesson.date === date && lesson.start < slot.end && lesson.end > slot.start); }

// Explicit scheduling proposals for the mock requests. These are demo times,
// within the requested ranges, not a production matching/recurrence rule.
export const requestProposals = {
  'ref-1': { days: [0, 2, 4], start: 1140, end: 1230 },
  'ref-2': { days: [1, 3], start: 1095, end: 1185 },
  'ref-3': { days: [5, 6], start: 870, end: 960 },
  'req-1': { days: [1, 3], start: 1095, end: 1185 },
  'req-2': { days: [5], start: 780, end: 870 },
  'req-3': { days: [0, 2], start: 1140, end: 1230 },
};
export function proposedLessons(request, dates = weekDates()) {
  if (Array.isArray(request.proposals)) {
    return request.proposals.map((proposal, index) => ({ id: `request-${request.id}-${proposal.date}-${proposal.start}-${index}`, requestId: request.id, date: proposal.date, start: proposal.start, end: proposal.end, subject: request.subject, learner: request.learner, place: request.area, status: 'confirmed' }));
  }
  const proposal = requestProposals[request.id];
  if (!proposal) return [];
  return proposal.days.map((day) => ({ id: `request-${request.id}-${localDateKey(dates[day])}`, requestId: request.id, date: localDateKey(dates[day]), start: proposal.start, end: proposal.end, subject: request.subject, learner: request.learner, place: request.area, status: 'confirmed' }));
}
export function acceptanceResult(state, id) {
  const request = state.requests.find((item) => item.id === id);
  if (!request) return { error: 'Không tìm thấy yêu cầu.' };
  if (request.status !== 'pending') return { error: 'Yêu cầu này đã được xử lý.' };
  const lessons = proposedLessons(request);
  if (!lessons.length) return { error: 'Yêu cầu chưa có khung giờ cụ thể để thêm vào lịch.' };
  if (lessons.some((next) => state.lessons.some((existing) => existing.date === next.date && existing.start < next.end && existing.end > next.start))) return { error: 'Khung giờ đề xuất trùng một buổi dạy hiện có. Yêu cầu vẫn đang chờ.' };
  const occupied = new Set(lessons.flatMap((lesson) => timetableSlots.filter((slot) => slot.start < lesson.end && slot.end > lesson.start).map((slot) => cellKey(lesson.date, slot.index))));
  return { state: { ...state, requests: state.requests.map((item) => item.id === id ? { ...item, status: 'accepted' } : item), lessons: [...state.lessons, ...lessons], availability: state.availability.filter((key) => !occupied.has(key)) } };
}
export function seedLessons(dates = weekDates()) {
  return [
    { day: 1, start: 420, end: 465, subject: 'Toán', learner: 'N.M.A', status: 'confirmed' },
    { day: 3, start: 510, end: 555, subject: 'Tiếng Anh', learner: 'P.K', status: 'upcoming' },
    { day: 4, start: 780, end: 825, subject: 'Vật lý', learner: 'H.N', status: 'pending' },
    { day: 2, start: 870, end: 915, subject: 'Toán', learner: 'L.A', status: 'confirmed' },
    { day: 5, start: 1005, end: 1050, subject: 'Tiếng Anh', learner: 'M.K', status: 'confirmed' },
  ].map(({ day, ...lesson }, index) => ({ ...lesson, id: `seed-${index}`, date: localDateKey(dates[day]), place: 'Địa điểm minh họa' }));
}
