const vietnamOffsetMs = 7 * 60 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

export function learnerLessonClassHref(lesson, apiMode) {
  const classId = lesson.classPostId || lesson.courseId;
  const target = classId || (apiMode && lesson.requestId);
  if (!target) return null;
  const source = classId ? '' : '&source=request';
  return `/learner/classes/${encodeURIComponent(target)}?lesson=${encodeURIComponent(lesson.id)}${source}`;
}

export function learnerTimetableWeek(offset = 0, now = new Date()) {
  const vietnam = new Date(now.getTime() + vietnamOffsetMs);
  const daysSinceMonday = (vietnam.getUTCDay() + 6) % 7;
  const monday = Date.UTC(vietnam.getUTCFullYear(), vietnam.getUTCMonth(),
    vietnam.getUTCDate() - daysSinceMonday + offset * 7);
  const from = monday - vietnamOffsetMs;
  const dates = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday + index * dayMs);
    // WeeklyTimeline reads calendar dates through the browser's local Date accessors.
    return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12);
  });
  return { dates, from: new Date(from).toISOString(), to: new Date(from + 7 * dayMs - 1).toISOString() };
}

export function learnerLessonSlot(row) {
  const startsAt = new Date(row.starts_at || row.startsAt);
  const endsAt = new Date(row.ends_at || row.endsAt);
  const vietnam = new Date(startsAt.getTime() + vietnamOffsetMs);
  const start = vietnam.getUTCHours() * 60 + vietnam.getUTCMinutes();
  return {
    id: row.id,
    date: vietnam.toISOString().slice(0, 10),
    start,
    end: start + (endsAt.getTime() - startsAt.getTime()) / 60000,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}
