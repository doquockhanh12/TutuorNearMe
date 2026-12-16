// Pure numeric projections of canonical Lessons; independent of seed/storage/UI.
export function eligibleIncomeLessons(lessons, tutorId) {
  if (!tutorId) return [];
  return lessons.filter((lesson) => lesson.tutorId === tutorId
    && lesson.status === 'completed' && Number.isFinite(lesson.sessionFee));
}

export function lastCalendarMonths(referenceDate, count = 6) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - count + index + 1, 1);
    return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      year: date.getFullYear(), month: date.getMonth() + 1 };
  });
}

export function monthlyIncome(eligibleLessons, key, feePercent = 0) {
  const effectiveFee = Number.isFinite(Number(feePercent)) && Number(feePercent) > 0 ? Number(feePercent) : 0;
  const netAmount = (lesson) => Number.isFinite(lesson.netSessionFee) ? lesson.netSessionFee :
    (effectiveFee > 0 ? Math.round((lesson.sessionFee * (100 - effectiveFee)) / 100) : lesson.sessionFee);
  const rawLessons = eligibleLessons.filter((lesson) => lesson.date?.slice(0, 7) === key)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.start || 0) - (a.start || 0) || a.id.localeCompare(b.id));
  const lessons = effectiveFee > 0 ? rawLessons.map((lesson) => ({ ...lesson, netSessionFee: netAmount(lesson) })) : rawLessons;
  const subjects = new Map();
  for (const lesson of lessons) {
    const subject = lesson.subject || null;
    const value = netAmount(lesson);
    const group = subjects.get(subject) || { subject, total: 0, lessonCount: 0 };
    group.total += value;
    group.lessonCount++;
    subjects.set(subject, group);
  }
  const bySubject = [...subjects.values()].sort((a, b) => b.total - a.total || String(a.subject).localeCompare(String(b.subject)));
  return {
    key,
    lessons,
    total: lessons.reduce((sum, lesson) => sum + netAmount(lesson), 0),
    lessonCount: lessons.length,
    bySubject,
    topSubject: bySubject[0] || null,
  };
}

export function selectTutorIncome(lessons, tutorId, referenceDate = new Date(), count = 6, feePercent = 0, escrows) {
  let eligible = eligibleIncomeLessons(lessons, tutorId);
  if (Array.isArray(escrows)) eligible = eligible.flatMap(lesson => {
    const escrow = escrows.find(item => item.id === lesson.escrowId || item.lessonId === lesson.id || item.lessonIds?.includes(lesson.id));
    if (!escrow && !lesson.escrowId) return [lesson]; // Historical Demo seed without a linked reservation.
    const settlement = escrow?.settlements?.find(item => item.lessonId === lesson.id);
    if (settlement && Number.isFinite(settlement.tutorNet)) return [{ ...lesson, netSessionFee: settlement.tutorNet }];
    const whole = escrow?.settlements?.find(item => item.lessonId === null);
    if (escrow?.status !== 'disbursed' || !whole || !Array.isArray(escrow.lessonIds) || !escrow.lessonIds.includes(lesson.id) ||
        !Number.isFinite(escrow.platformFeePercent) || !Number.isSafeInteger(escrow.feePerSession) ||
        escrow.amount !== escrow.lessonIds.length * escrow.feePerSession || lesson.sessionFee !== escrow.feePerSession) return [];
    const net = Math.round(escrow.feePerSession * (100 - escrow.platformFeePercent) / 100);
    if (whole.refund !== 0 || whole.tutorNet !== net * escrow.lessonIds.length) return [];
    return [{ ...lesson, netSessionFee: net }];
  });
  const current = lastCalendarMonths(referenceDate, 1)[0];
  const months = lastCalendarMonths(referenceDate, count).map((month) => ({
    ...month,
    ...monthlyIncome(eligible, month.key, feePercent),
  }));
  return { currentMonth: monthlyIncome(eligible, current.key, feePercent), months };
}
