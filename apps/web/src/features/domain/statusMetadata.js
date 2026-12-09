export const requestStatusMetadata = {
  pending: { learnerLabel: 'Chờ phản hồi', tutorLabel: 'Chờ phản hồi', tone: 'warning' },
  accepted: { learnerLabel: 'Đã xác nhận', tutorLabel: 'Đã nhận', tone: 'success' },
  rejected: { learnerLabel: 'Đã từ chối', tutorLabel: 'Đã từ chối', tone: 'danger' },
  cancelled: { learnerLabel: 'Đã hủy', tutorLabel: 'Đã hủy', tone: 'danger' },
  schedule_conflict: { learnerLabel: 'Không xếp được lịch', tutorLabel: 'Không xếp được lịch', tone: 'danger' },
  expired: { learnerLabel: 'Hết hạn', tutorLabel: 'Hết hạn', tone: 'danger' },
};
export function requestLabel(request, role = 'learner') {
  if (role === 'learner' && request.completed) return 'Hoàn tất';
  return requestStatusMetadata[request.status]?.[role + 'Label'] || 'Không rõ trạng thái';
}
export function requestTone(request) { return request.completed ? 'info' : requestStatusMetadata[request.status]?.tone || 'neutral'; }

const learnerApplicationLabels = {
  pending: 'Chờ lựa chọn',
  selected: 'Đã chọn gia sư này',
  matched: 'Đã chốt lớp',
  rejected: 'Không chọn',
  withdrawn: 'Đã rút đơn',
  schedule_conflict: 'Trùng lịch',
  cancelled: 'Đã hủy',
};

export function learnerApplicationLabel(status) {
  return learnerApplicationLabels[status] || 'Không rõ trạng thái';
}

export const SESSION_STATUS_META = {
  completed: { label: 'Hoàn tất', tone: 'success' },
  ongoing: { label: 'Đang diễn ra', tone: 'warning' },
  in_progress: { label: 'Đang diễn ra', tone: 'warning' },
  started: { label: 'Đang diễn ra', tone: 'warning' },
  confirmed: { label: 'Đã xác nhận', tone: 'info' },
  upcoming: { label: 'Sắp diễn ra', tone: 'neutral' },
  scheduled: { label: 'Sắp diễn ra', tone: 'neutral' },
  pending: { label: 'Chờ xác nhận', tone: 'warning' },
  cancelled: { label: 'Đã hủy', tone: 'danger' },
  no_show: { label: 'Vắng mặt', tone: 'danger' },
};

export function sessionStatusMeta(status) {
  return SESSION_STATUS_META[status] || { label: 'Sắp diễn ra', tone: 'neutral' };
}

export function resolveClassLifecycleMeta(post = {}, linkedRequest = null, linkedLessons = []) {
  const sourceLessons = Array.isArray(linkedLessons) && linkedLessons.length
    ? linkedLessons
    : Array.isArray(post?.lessons)
      ? post.lessons
      : [];
  const activeLessons = sourceLessons.filter((lesson) => lesson && lesson.status !== 'cancelled');
  const totalFromField = Number(post?.totalSessions || 0);
  const totalCount = activeLessons.length
    ? Math.max(activeLessons.length, totalFromField)
    : totalFromField;
  const completedCount = activeLessons.length
    ? activeLessons.filter((lesson) => lesson.status === 'completed').length
    : Number.isFinite(post?.completedSessions)
      ? post.completedSessions
      : 0;
  const hasOngoing = activeLessons.some((lesson) =>
    ['ongoing', 'in_progress', 'started'].includes(lesson.status),
  );
  const allLessonsCompleted =
    activeLessons.length > 0 && activeLessons.every((lesson) => lesson.status === 'completed');
  const allCompleted = Boolean(
    post?.status === 'closed' ||
    post?.courseStatus === 'completed' ||
    post?.lifecyclePhase === 'completed' ||
    post?.learnerConfirmedCompletedAt ||
    linkedRequest?.completed ||
    allLessonsCompleted ||
    (totalCount > 0 && completedCount >= totalCount),
  );

  if (
    post?.status === 'cancelled' ||
    post?.status === 'rejected' ||
    linkedRequest?.status === 'cancelled' ||
    linkedRequest?.status === 'rejected'
  ) {
    return {
      label: 'Đã hủy',
      tone: 'danger',
      group: 'cancelled',
      completedCount,
      totalCount,
      allCompleted: false,
    };
  }

  if (allCompleted) {
    return {
      label: 'Hoàn tất',
      tone: 'info',
      group: 'completed',
      completedCount: totalCount > 0 ? Math.max(completedCount, totalCount) : completedCount,
      totalCount,
      allCompleted: true,
    };
  }

  if (post?.status === 'awaiting_deposit') {
    return {
      label: 'Chờ xác nhận giữ chỗ',
      tone: 'warning',
      group: 'awaiting_deposit',
      completedCount,
      totalCount,
      allCompleted: false,
    };
  }

  if (post?.status === 'open') {
    return {
      label: 'Đang tìm gia sư',
      tone: 'info',
      group: 'open',
      completedCount: 0,
      totalCount,
      allCompleted: false,
    };
  }

  if (completedCount > 0 || hasOngoing || post?.lifecyclePhase === 'ongoing') {
    return {
      label: 'Đang diễn ra',
      tone: 'success',
      group: 'ongoing',
      completedCount,
      totalCount,
      allCompleted: false,
    };
  }

  if (
    post?.status === 'matched' ||
    post?.courseStatus === 'active' ||
    linkedRequest?.status === 'accepted' ||
    activeLessons.length > 0
  ) {
    return {
      label: 'Sắp khai giảng',
      tone: 'info',
      group: 'upcoming',
      completedCount,
      totalCount,
      allCompleted: false,
    };
  }

  return {
    label: 'Chờ phản hồi',
    tone: 'warning',
    group: 'pending',
    completedCount,
    totalCount,
    allCompleted: false,
  };
}

export function formatCleanSessionTitle(lesson, index, total) {
  const resolvedIndex = Number.isFinite(Number(index)) && Number(index) > 0
    ? Number(index)
    : Number.isFinite(Number(lesson?.sessionIndex)) && Number(lesson.sessionIndex) > 0
      ? Number(lesson.sessionIndex)
      : 1;
  const resolvedTotal = Number.isFinite(Number(total)) && Number(total) > 0
    ? Number(total)
    : Number.isFinite(Number(lesson?.totalSessions)) && Number(lesson.totalSessions) > 0
      ? Number(lesson.totalSessions)
      : null;

  const raw = String(lesson?.title || lesson?.topic || lesson?.subject || 'Nội dung buổi học').trim();
  let cleanTopic = raw;
  let prev;
  do {
    prev = cleanTopic;
    cleanTopic = cleanTopic
      .replace(/^buổi\s*\d+(?:\s*\/\s*\d+)?\s*(?:[:\-–·]\s*|\s+)/i, '')
      .trim();
  } while (cleanTopic !== prev && /^buổi\s*\d+/i.test(cleanTopic));
  cleanTopic = cleanTopic.replace(/\s*[·\-–]\s*buổi\s*\d+(?:\s*\/\s*\d+)?$/i, '').trim();

  if (!cleanTopic) {
    cleanTopic =
      String(lesson?.topic || lesson?.subject || 'Nội dung buổi học')
        .replace(/^buổi\s*\d+(?:\s*\/\s*\d+)?\s*[:\-–·]?\s*/i, '')
        .trim() || 'Nội dung buổi học';
  }

  const sessionPrefix = resolvedTotal ? `Buổi ${resolvedIndex} / ${resolvedTotal}` : `Buổi ${resolvedIndex}`;
  return `${sessionPrefix}: ${cleanTopic}`;
}
