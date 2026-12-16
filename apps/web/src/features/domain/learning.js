import { accountForTutor, profileForTutor, threadHasUser } from './commerce.js';
import { isFutureSession, isValidProposal, selectPublicTutorSchedule, weekDates, subtractLessons, mergeAdjacentRanges } from '../../data/tutorSchedule.js';
import { resolveFourWeekCourseStatus } from '../../data/canonicalDemoData.js';
const MAX_FILE = 500 * 1024;
export function reportSuspiciousClass(state, actor, values, now = new Date()) {
  const post = state.classPosts.find(p => p.id === values.classPostId && p.status === 'open' && p.moderationStatus !== 'rejected');
  if (actor?.role !== 'tutor' || !profileForTutor(state, actor.id) || !post || typeof values.reason !== 'string' || values.reason.trim().length < 20) return { error: 'Chọn tin đang mở và ghi rõ thông tin cần đối chiếu, ít nhất 20 ký tự.' };
  const existing = state.issues.find(i => i.reporterId === actor.id && i.relatedClassPostId === post.id && ['new', 'in_progress'].includes(i.status));
  if (existing) return { ok: true, state, issueId: existing.id };
  let number = 1; while (state.issues.some(i => i.id === `CLASS-REPORT-${number}`)) number++;
  const id = `CLASS-REPORT-${number}`, createdAt = now.toISOString();
  const issue = { id, title: `Cần đối chiếu tin ${post.id}`, category: 'safety', status: 'new', relatedClassPostId: post.id,
    reporterId: actor.id, reportedBy: { id: actor.id, name: actor.fullName }, targetUserId: post.learnerId,
    description: values.reason.trim(), content: values.reason.trim(), createdAt, location: post.address || post.area || post.district || '' };
  const admin = state.users.find(u => u.role === 'admin');
  const notification = admin ? [{ id: `notice-${id}`, recipientId: admin.id, type: 'class_report', title: 'Tin lớp cần đối chiếu', message: issue.title, link: '/admin/issues', isRead: false, createdAt }] : [];
  return { ok: true, issueId: id, state: { ...state, issues: [issue, ...state.issues], notifications: [...notification, ...state.notifications] } };
}
export function validLocalFile(file) {
  const data = file?.dataUrl || file?.data;
  return Boolean(file?.name && ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain'].includes(file.type)
    && data?.startsWith(`data:${file.type};base64,`) && data.length * .75 <= MAX_FILE);
}
export function saveVerificationDocuments(state, actor, documents) {
  const profile = profileForTutor(state, actor?.id);
  if (actor?.role !== 'tutor' || !profile || documents.length !== 2 || !['front', 'back'].every(side => documents.some(d => d.side === side && validLocalFile(d)))) return { error: 'Tải đủ hai mặt thẻ, ảnh/PDF mỗi tệp tối đa 500 KB.' };
  return { ok: true, state: { ...state, profiles: state.profiles.map(p => p.id === profile.id ? { ...p, verificationDocuments: structuredClone(documents), verified: false, moderationStatus: 'pending' } : p) } };
}
export function saveLearningRecord(state, actor, lessonId, values) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || actor?.role !== 'tutor' || accountForTutor(state, lesson.tutorId) !== actor.id || lesson.status === 'cancelled') return { error: 'Không thể cập nhật buổi học này.' };
  if (values.materials?.some(file => !validLocalFile(file)) || (values.materials?.length || 0) > 3) return { error: 'Tối đa 3 tài liệu ảnh/PDF/TXT, mỗi tệp 500 KB.' };
  const patch = {};
  for (const key of ['title', 'topic', 'progress', 'notes', 'meeting', 'materials', 'homeworkList', 'checkInPhoto', 'checkInStatus', 'checkInTime', 'safetyLogs']) if (values[key] !== undefined) patch[key] = structuredClone(values[key]);
  if (values.materials !== undefined) {
    const stamp = new Date().toISOString();
    patch.materials = values.materials.map(file => {
      const existing = (lesson.materials || []).find(old => old.name === file.name && old.type === file.type && old.dataUrl === file.dataUrl);
      if (existing) return structuredClone(existing);
      const kind = file.kind ?? 'unclassified';
      if (!['main', 'supplement', 'unclassified'].includes(kind)) return null;
      return {name:file.name, type:file.type, dataUrl:file.dataUrl, size:file.size, kind,
        uploadedBy:actor.id, readyAt:stamp};
    });
    if (patch.materials.some(file => !file)) return { error: 'Chọn loại tài liệu trước khi tải lên.' };
  }
  return { ok: true, state: { ...state, lessons: state.lessons.map(l => l.id === lessonId ? { ...l, ...patch } : l) } };
}
export function submitLessonReview(state, actor, lessonId, values) {
  const lesson = state.lessons.find(l => l.id === lessonId && l.status === 'completed');
  const owned = actor?.role === 'learner' ? lesson?.learnerId === actor.id : actor?.role === 'tutor' && accountForTutor(state, lesson?.tutorId) === actor.id;
  const rating = Number(values.rating ?? values.studentAttitudeRating);
  if (!lesson || !owned || !Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Chỉ hai bên của buổi đã hoàn tất mới được đánh giá từ 1–5 sao.' };
  if (state.twoWayReviews.some(r => r.lessonId === lessonId && r.reviewerId === actor.id)) return { error: 'Bạn đã đánh giá buổi học này.' };
  const review = {
    id: `review-${lessonId}-${actor.id}`,
    lessonId,
    tutorId: lesson.tutorId,
    learnerId: lesson.learnerId,
    classPostId: lesson.classPostId || null,
    courseId: lesson.courseId || null,
    reviewerId: actor.id,
    reviewerRole: actor.role,
    reviewerName: actor.fullName || (actor.role === 'learner' ? 'Học viên' : 'Gia sư'),
    rating,
    studentAttitudeRating: values.studentAttitudeRating,
    punctualityRating: values.punctualityRating,
    comment: values.comment?.trim() || '',
    moderationStatus: 'pending',
    createdAt: new Date().toISOString(),
  };
  return { ok: true, state: { ...state, twoWayReviews: [...state.twoWayReviews, review], ...(actor.role === 'learner' ? { reviews: [...state.reviews, { ...review, tutorName: profileForTutor(state, lesson.tutorId)?.name, learnerName: actor.fullName, status: 'pending' }] } : {}) } };
}
export function submitHomework(state, actor, lessonId, file) {
  const lesson = state.lessons.find(l => l.id === lessonId && l.learnerId === actor?.id && l.status !== 'cancelled');
  if (!lesson || actor?.role !== 'learner' || !validLocalFile(file) || (lesson.submissions?.length || 0) >= 3) return { error: 'Chỉ học viên của buổi học được nộp tối đa 3 tệp, mỗi tệp 500 KB.' };
  return { ok: true, state: { ...state, lessons: state.lessons.map(l => l.id === lessonId ? { ...l, submissions: [...(l.submissions || []), { ...structuredClone(file), submittedBy: actor.id, submittedAt: new Date().toISOString() }] } : l) } };
}
export function withdrawDomainProposal(state, actor, id) {
  const proposal = state.proposals.find(p => p.id === id && accountForTutor(state, p.tutorId) === actor?.id && p.status === 'pending');
  if (actor?.role !== 'tutor' || !proposal) return { error: 'Chỉ được rút đơn đang chờ của chính bạn.' };
  return { ok: true, state: { ...state, proposals: state.proposals.map(p => p.id === id ? { ...p, status: 'withdrawn' } : p), classPosts: state.classPosts.map(p => p.id === proposal.classPostId ? { ...p, proposalCount: Math.max(0, (p.proposalCount || 0) - 1) } : p) } };
}
export function renewDomainLesson() {
  // Renewal requires a proposal and the other party's consent. The legacy
  // conversation shortcut fabricated that consent and immediately took funds.
  return { error: 'Chưa thể gửi đề xuất gia hạn tại đây. Gia hạn cần sự đồng ý của cả hai bên trước khi giữ học phí.' };
}
export function rescheduleDomainLesson(state, actor, lessonId, proposal, now = new Date()) {
  if (!proposal?.date || !Number.isFinite(proposal.start) || !Number.isFinite(proposal.end)) return { error: 'Chọn một buổi còn rảnh trước khi xác nhận đổi lịch.' };
  const lesson = state.lessons.find(l => l.id === lessonId && ['confirmed', 'upcoming'].includes(l.status));
  if (actor?.role !== 'learner' || lesson?.learnerId !== actor.id) return { error: 'Chỉ người học được đổi buổi chưa hoàn tất của mình.' };
  const start = new Date(lesson.date + 'T00:00:00'); start.setMinutes(lesson.start);
  if ((start - now) / 3600000 < 24) return { error: 'Đổi lịch cần thực hiện trước giờ học ít nhất 24 giờ.' };
  const tutor = profileForTutor(state, lesson.tutorId);
  const schedule = selectPublicTutorSchedule(state, tutor, weekDates(0, new Date(proposal.date + 'T12:00:00')));
  if (!isFutureSession(proposal, now) || !isValidProposal(proposal, schedule.ranges, lesson.end - lesson.start)) return { error: 'Chọn buổi còn rảnh có cùng thời lượng.' };
  const lessons = state.lessons.map(l => l.id === lessonId ? { ...l, date: proposal.date, start: proposal.start, end: proposal.end, rescheduledFrom: { date: lesson.date, start: lesson.start, end: lesson.end } } : l);
  const availability = subtractLessons(mergeAdjacentRanges([...state.availability, { id: `rescheduled-free-${lessonId}`, tutorId: lesson.tutorId, date: lesson.date, start: lesson.start, end: lesson.end }]), lessons);
  return { ok: true, state: { ...state, lessons, availability, requests: state.requests.map(r => r.id === lesson.requestId ? { ...r, proposals: (r.proposals || []).map(p => p.date === lesson.date && p.start === lesson.start && p.end === lesson.end ? { ...p, ...proposal } : p) } : r) } };
}
export function createLessonHomework(state, actor, lessonId, homework) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || actor?.role !== 'tutor' || accountForTutor(state, lesson.tutorId) !== actor.id) return { error: 'Không thể tạo bài tập cho buổi học này.' };
  if (!homework.title?.trim()) return { error: 'Vui lòng nhập tiêu đề bài tập.' };
  const hw = {
    id: `hw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: homework.title.trim(),
    description: homework.description?.trim() || '',
    startDate: homework.startDate || new Date().toISOString().slice(0, 10),
    dueDate: homework.dueDate || '',
    material: homework.material || null,
    submissions: []
  };
  const homeworkList = [...(lesson.homeworkList || []), hw];
  return { ok: true, state: { ...state, lessons: state.lessons.map(l => l.id === lessonId ? { ...l, homeworkList } : l) } };
}

export function submitLessonHomeworkAssignment(state, actor, lessonId, homeworkId, file, options = {}) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || actor?.role !== 'learner' || (lesson.learnerId && lesson.learnerId !== actor.id)) {
    return { error: 'Chỉ học viên của buổi học mới có thể nộp bài tập.' };
  }
  if (!file?.name) return { error: 'Vui lòng chọn tệp bài nộp hợp lệ.' };
  const targetHw = (lesson.homeworkList || []).find((hw) => hw.id === homeworkId);
  if (!targetHw) {
    return { error: 'Không tìm thấy bài tập cần nộp.' };
  }
  const existingSubmissions = Array.isArray(targetHw.submissions) ? targetHw.submissions : [];
  const latestSubmission = existingSubmissions[existingSubmissions.length - 1];
  if (latestSubmission && (latestSubmission.score === null || latestSubmission.score === undefined)) {
    return { error: 'Bài nộp trước đó đang chờ gia sư chấm điểm. Bạn chỉ có thể nộp lại sau khi gia sư chấm xong.' };
  }
  const attemptNumber = existingSubmissions.length + 1;
  const noteText = String(options?.note ?? file?.note ?? '').trim();
  const submission = {
    id: `sub-${Date.now()}-${attemptNumber}`,
    attemptNumber,
    isResubmission: attemptNumber > 1,
    learnerId: actor.id,
    learnerName: actor.fullName || 'Học viên',
    fileName: file.name,
    fileData: file.dataUrl || file.data || '',
    note: noteText,
    submittedAt: new Date().toISOString(),
    score: null,
    feedback: ''
  };
  const homeworkList = (lesson.homeworkList || []).map(hw => {
    if (hw.id !== homeworkId) return hw;
    return { ...hw, submissions: [...(hw.submissions || []), submission] };
  });
  return { ok: true, state: { ...state, lessons: state.lessons.map(l => l.id === lessonId ? { ...l, homeworkList, submissions: [...(l.submissions || []), { ...submission, name: file.name }] } : l) } };
}

export function gradeLessonHomeworkSubmission(state, actor, lessonId, homeworkId, submissionId, { score, feedback }) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || actor?.role !== 'tutor' || accountForTutor(state, lesson.tutorId) !== actor.id) return { error: 'Chỉ gia sư mới được chấm điểm.' };
  const homeworkList = (lesson.homeworkList || []).map(hw => {
    if (hw.id !== homeworkId) return hw;
    return {
      ...hw,
      submissions: (hw.submissions || []).map(sub => {
        if (sub.id !== submissionId) return sub;
        return {
          ...sub,
          score: score !== undefined && score !== '' ? Number(score) : sub.score,
          feedback: feedback !== undefined ? String(feedback).trim() : sub.feedback,
          gradedAt: new Date().toISOString()
        };
      })
    };
  });
  return { ok: true, state: { ...state, lessons: state.lessons.map(l => l.id === lessonId ? { ...l, homeworkList } : l) } };
}

export function checkInLessonSafety(state, actor, lessonId, photoFile, now = new Date()) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || actor?.role !== 'tutor' || accountForTutor(state, lesson.tutorId) !== actor.id) return { error: 'Chỉ gia sư của buổi học mới được check-in.' };
  
  const todayStr = now.toISOString().slice(0, 10);
  const isFuture = lesson.date > todayStr;
  const isCancelled = lesson.status === 'cancelled';
  if (isFuture || isCancelled) {
    return { error: 'Buổi học này chưa mở hoặc chưa tới ngày, không thể check-in.' };
  }
  
  const photo = photoFile ? { name: photoFile.name, dataUrl: photoFile.dataUrl || photoFile.data } : null;
  const log = {
    id: `safe-${Date.now()}`,
    lessonId,
    tutorId: actor.id,
    action: 'checkin',
    timestamp: now.toISOString(),
    location: lesson.place || lesson.address || 'Điểm dạy',
    photo,
    note: 'Gia sư đã check-in an toàn kèm hình ảnh bằng chứng'
  };
  return {
    ok: true,
    state: {
      ...state,
      safetyLogs: [log, ...(state.safetyLogs || [])],
      lessons: state.lessons.map(l => l.id === lessonId ? {
        ...l,
        checkInPhoto: photo,
        checkInStatus: 'checkin',
        checkInTime: now.toISOString()
      } : l)
    }
  };
}

function isLessonOwner(state, actor, lesson) {
  if (!lesson || !actor?.id) return false;
  if (actor.role === 'learner') return lesson.learnerId === actor.id;
  if (actor.role === 'tutor') return accountForTutor(state, lesson.tutorId) === actor.id;
  return false;
}

export function syncFourWeekCoursesWithLessons(fourWeekCourses = [], updatedLessons = []) {
  if (!Array.isArray(fourWeekCourses) || !fourWeekCourses.length) return fourWeekCourses;
  const lessonById = new Map((updatedLessons || []).map((lesson) => [lesson.id, lesson]));
  return fourWeekCourses.map((course) => {
    const matchingLive = (updatedLessons || []).filter(
      (lesson) =>
        lesson.status !== 'cancelled' &&
        ((lesson.courseId && lesson.courseId === course.id) ||
          (course.classPostId && lesson.classPostId === course.classPostId) ||
          (course.requestId && lesson.requestId === course.requestId)),
    );
    if (!matchingLive.length) return course;
    const syncedLessons = Array.isArray(course.lessons)
      ? course.lessons.map((item) => {
          const live = lessonById.get(item.id);
          if (!live) return item;
          return {
            ...item,
            status: live.status,
            ...(live.completedAt ? { completedAt: live.completedAt } : {}),
            ...(live.tutorCompleted ? { tutorCompleted: live.tutorCompleted } : {}),
            ...(live.tutorConfirmedCompletedAt ? { tutorConfirmedCompletedAt: live.tutorConfirmedCompletedAt } : {}),
            ...(live.learnerConfirmed ? { learnerConfirmed: live.learnerConfirmed } : {}),
            ...(live.learnerConfirmedCompletedAt ? { learnerConfirmedCompletedAt: live.learnerConfirmedCompletedAt } : {}),
            ...(live.absenceReport ? { absenceReport: live.absenceReport } : {}),
          };
        })
      : course.lessons;
    const totalSessions = Number(course.totalSessions || matchingLive.length || 0);
    const completedSessions = Math.min(
      totalSessions || matchingLive.length,
      matchingLive.filter((lesson) => lesson.status === 'completed').length,
    );
    const courseStatus = resolveFourWeekCourseStatus(completedSessions, totalSessions);
    const hasOngoing = matchingLive.some((lesson) =>
      ['ongoing', 'in_progress', 'started'].includes(lesson.status),
    );
    const lifecyclePhase =
      courseStatus === 'completed'
        ? 'completed'
        : completedSessions > 0 || hasOngoing
          ? 'ongoing'
          : 'upcoming';
    return {
      ...course,
      completedSessions,
      courseStatus,
      lifecyclePhase,
      lessons: syncedLessons,
    };
  });
}

export function selectSessionReviews(state, lessonId) {
  const list = (state?.twoWayReviews || []).filter((review) => review.lessonId === lessonId);
  return {
    learnerReview: list.find((review) => review.reviewerRole === 'learner') || null,
    tutorReview: list.find((review) => review.reviewerRole === 'tutor') || null,
  };
}

export function learnerCompletionWindow(state, lesson) {
  const ordinal = Number(lesson?.sessionIndex);
  const total = Number(lesson?.totalSessions);
  const groupKey = lesson?.courseId ? 'courseId' : lesson?.classPostId ? 'classPostId' : lesson?.requestId ? 'requestId' : null;
  const timestamp = (item, field) => {
    const minutes = item?.[field];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item?.date || '') || typeof minutes !== 'number' ||
        !Number.isFinite(minutes) || minutes < 0 || minutes > 1440) return NaN;
    return Date.parse(`${item.date}T00:00:00+07:00`) + minutes * 60000;
  };
  const opensAt = timestamp(lesson, 'end');
  const next = groupKey && Number.isInteger(ordinal)
    ? (state?.lessons || []).filter(item => item[groupKey] === lesson[groupKey] && Number(item.sessionIndex) === ordinal + 1)
    : [];
  const deadline = Number.isInteger(total) && ordinal === total
    ? opensAt + 12 * 3600000 : next.length === 1 ? timestamp(next[0], 'start') : NaN;
  if (!groupKey || !Number.isInteger(ordinal) || ordinal < 1 || !Number.isInteger(total) || total < ordinal ||
      !Number.isFinite(opensAt) || !Number.isFinite(deadline) || deadline <= opensAt) return null;
  return { opensAt, deadline };
}

export function confirmSessionCompletion(state, actor, lessonId, { note = '' } = {}, now = new Date()) {
  const lesson = (state?.lessons || []).find((item) => item.id === lessonId);
  const allowedStatuses = ['upcoming', 'scheduled', 'confirmed', 'ongoing', 'in_progress', 'started', 'completed'];
  if (!lesson || !isLessonOwner(state, actor, lesson) || !allowedStatuses.includes(lesson.status)) {
    return { error: 'Chỉ học viên hoặc gia sư của buổi học đang diễn ra, đã xác nhận hoặc đã hoàn tất mới được xác nhận hoàn thành.' };
  }

  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const nowIso = effectiveNow.toISOString();
  const trimmedNote = String(note || '').trim();
  const alreadyConfirmed =
    actor.role === 'tutor'
      ? Boolean(lesson.tutorConfirmedCompletedAt)
      : Boolean(lesson.learnerConfirmedCompletedAt);
  if (alreadyConfirmed && !trimmedNote) {
    return { ok: true, state };
  }
  if (!alreadyConfirmed) {
    const window = learnerCompletionWindow(state, lesson);
    if (!window || effectiveNow.getTime() < window.opensAt || effectiveNow.getTime() >= window.deadline) {
      return { error: 'Chưa thể xác nhận: thời hạn phản hồi chưa mở, đã hết hoặc chưa có đủ thông tin.' };
    }
  }

  // Financial closeout requires class-wide evidence and the appeal window. A
  // per-session confirmation must never settle escrow by itself.
  const updatedLessons = (state.lessons || []).map((item) => {
    if (item.id !== lessonId) return item;
    return {
      ...item,
      ...(actor.role === 'learner' ? { status: 'completed', completedAt: item.completedAt || nowIso } : {}),
      ...(actor.role === 'tutor'
        ? {
            tutorCompleted: true,
            tutorConfirmedCompletedAt: item.tutorConfirmedCompletedAt || nowIso,
          }
        : {
            learnerConfirmed: true,
            learnerConfirmedCompletedAt: item.learnerConfirmedCompletedAt || nowIso,
          }),
      ...(trimmedNote ? { completionNote: trimmedNote } : {}),
    };
  });
  const updatedCourses = syncFourWeekCoursesWithLessons(state.fourWeekCourses, updatedLessons);

  const recipientId = actor.role === 'learner' ? accountForTutor(state, lesson.tutorId) : lesson.learnerId;
  const targetSlug = lesson.classPostId || lesson.courseId || lesson.id;
  const actorName = actor.fullName || (actor.role === 'learner' ? 'Học viên' : 'Gia sư');
  const notifications = !alreadyConfirmed && recipientId
    ? [
        {
          id: `notif-session-confirm-${lessonId}-${actor.role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId,
          type: 'lesson_completed',
          title: 'Cập nhật buổi học',
          message: `${actorName} đã cập nhật buổi học ${lesson.subject || ''}.`.trim(),
          link: actor.role === 'learner' ? `/tutor/classes/${targetSlug}` : `/learner/classes/${targetSlug}`,
          isRead: false,
          createdAt: nowIso,
        },
        ...(state.notifications || []),
      ]
    : state.notifications || [];

  return {
    ok: true,
    state: {
      ...state,
      lessons: updatedLessons,
      fourWeekCourses: updatedCourses,
      notifications,
    },
  };
}

export function confirmCourseCompletion(state, actor, targetId, now = new Date()) {
  if (actor?.role !== 'learner' || !actor?.id) {
    return { error: 'Chỉ học viên sở hữu lớp học mới có thể xác nhận hoàn thành lớp.' };
  }
  const posts = state?.classPosts || [];
  const courses = state?.fourWeekCourses || [];
  let post = posts.find(
    (item) => item.learnerId === actor.id && (item.id === targetId || item.courseId === targetId),
  );
  const course = courses.find(
    (item) =>
      item.learnerId === actor.id &&
      (item.id === targetId ||
        item.classPostId === targetId ||
        (post && (item.id === post.courseId || item.classPostId === post.id))),
  );
  if (!post && course?.classPostId) {
    post = posts.find((item) => item.id === course.classPostId && item.learnerId === actor.id);
  }
  if (!post && !course) {
    return { error: 'Không tìm thấy lớp học thuộc tài khoản của bạn.' };
  }

  const activeLessons = (state?.lessons || []).filter(
    (lesson) =>
      lesson.status !== 'cancelled' &&
      lesson.learnerId === actor.id &&
      ((post &&
        (lesson.classPostId === post.id ||
          (post.requestId && lesson.requestId === post.requestId) ||
          (post.courseId && lesson.courseId === post.courseId))) ||
        (course &&
          (lesson.courseId === course.id ||
            (course.classPostId && lesson.classPostId === course.classPostId)))),
  );

  if (!activeLessons.length || activeLessons.some((lesson) => lesson.status !== 'completed')) {
    return { error: 'Cần hoàn tất toàn bộ các buổi học trước khi xác nhận hoàn thành lớp học.' };
  }

  const alreadyClosed =
    (!post || (post.status === 'closed' && Boolean(post.learnerConfirmedCompletedAt))) &&
    (!course || (course.courseStatus === 'completed' && Boolean(course.learnerConfirmedCompletedAt)));
  if (alreadyClosed) {
    return { ok: true, state };
  }

  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const nowIso = effectiveNow.toISOString();

  const updatedPosts = posts.map((item) => {
    const matchesPost =
      (post && item.id === post.id) ||
      (course && (item.id === course.classPostId || (item.courseId && item.courseId === course.id)));
    if (!matchesPost || item.learnerId !== actor.id) return item;
    return {
      ...item,
      status: 'closed',
      learnerCompletedClass: true,
      learnerConfirmedCompletedAt: item.learnerConfirmedCompletedAt || nowIso,
    };
  });

  const updatedCourses = courses.map((item) => {
    const matchesCourse =
      (course && item.id === course.id) ||
      (post && (item.classPostId === post.id || item.id === post.courseId));
    if (!matchesCourse || item.learnerId !== actor.id) return item;
    return {
      ...item,
      courseStatus: 'completed',
      lifecyclePhase: 'completed',
      completedSessions: Number(item.totalSessions || activeLessons.length || 0),
      learnerConfirmedCompletedAt: item.learnerConfirmedCompletedAt || nowIso,
    };
  });

  const tutorProfileId = post?.tutorId || course?.tutorId || activeLessons[0]?.tutorId;
  const tutorAccountId = tutorProfileId ? accountForTutor(state, tutorProfileId) : null;
  const targetSlug = post?.id || course?.id || targetId;
  const notifications = tutorAccountId
    ? [
        {
          id: `notif-course-confirm-${targetSlug}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId: tutorAccountId,
          type: 'course_completed',
          title: 'Học viên đã xác nhận hoàn thành lớp học',
          message: `${actor.fullName || 'Học viên'} đã xác nhận hoàn thành lớp ${post?.subject || course?.subject || ''}.`.trim(),
          link: `/tutor/classes/${targetSlug}`,
          isRead: false,
          createdAt: nowIso,
        },
        ...(state.notifications || []),
      ]
    : state.notifications || [];

  return {
    ok: true,
    state: {
      ...state,
      classPosts: updatedPosts,
      fourWeekCourses: updatedCourses,
      notifications,
    },
  };
}

export function reportSessionAbsence(
  state,
  actor,
  lessonId,
  { reason = '' } = {},
  now = new Date(),
) {
  const lesson = (state?.lessons || []).find((item) => item.id === lessonId);
  const allowedStatuses = ['confirmed', 'upcoming', 'ongoing', 'in_progress', 'started', 'scheduled'];
  if (!lesson || !isLessonOwner(state, actor, lesson) || !allowedStatuses.includes(lesson.status)) {
    return { error: 'Chỉ thành viên của buổi học chưa kết thúc mới được gửi báo vắng.' };
  }
  if (typeof reason !== 'string' || reason.trim().length < 5) {
    return { error: 'Vui lòng nhập lý do báo vắng rõ ràng (tối thiểu 5 ký tự).' };
  }

  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const nowIso = effectiveNow.toISOString();
  const normalizedKind = 'absence';
  const absenceReport = {
    kind: normalizedKind,
    reportedByRole: actor.role,
    reportedById: actor.id,
    reportedByName: actor.fullName || (actor.role === 'learner' ? 'Học viên' : 'Gia sư'),
    reason: reason.trim(),
    proposedNote: '',
    status: 'pending',
    createdAt: nowIso,
  };

  const updatedLessons = (state.lessons || []).map((item) =>
    item.id === lessonId ? { ...item, absenceReport } : item,
  );
  const updatedCourses = syncFourWeekCoursesWithLessons(state.fourWeekCourses, updatedLessons);
  const recipientId = actor.role === 'learner' ? accountForTutor(state, lesson.tutorId) : lesson.learnerId;
  const targetSlug = lesson.classPostId || lesson.courseId || lesson.id;
  const actionLabel = 'Báo vắng';
  const notifications = recipientId
    ? [
        {
          id: `notif-absence-${lessonId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId,
          type: 'session_absence_report',
          title: `${actionLabel} buổi học`,
          message: `${absenceReport.reportedByName} đã gửi thông báo báo vắng (${lesson.subject || 'buổi học'}): ${absenceReport.reason}`,
          link: actor.role === 'learner' ? `/tutor/classes/${targetSlug}` : `/learner/classes/${targetSlug}`,
          isRead: false,
          createdAt: nowIso,
        },
        ...(state.notifications || []),
      ]
    : state.notifications || [];

  return {
    ok: true,
    state: {
      ...state,
      lessons: updatedLessons,
      fourWeekCourses: updatedCourses,
      notifications,
    },
  };
}

export function acknowledgeSessionAbsence(state, actor, lessonId, now = new Date()) {
  const lesson = (state?.lessons || []).find((item) => item.id === lessonId);
  if (
    !lesson ||
    !isLessonOwner(state, actor, lesson) ||
    !lesson.absenceReport ||
    actor.role === lesson.absenceReport.reportedByRole
  ) {
    return { error: 'Chỉ phía còn lại của buổi học mới có thể xác nhận đã tiếp nhận thông báo này.' };
  }
  if (lesson.absenceReport.status === 'acknowledged') {
    return { ok: true, state };
  }

  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const nowIso = effectiveNow.toISOString();
  const acknowledgerName = actor.fullName || (actor.role === 'learner' ? 'Học viên' : 'Gia sư');
  const updatedReport = {
    ...lesson.absenceReport,
    status: 'acknowledged',
    acknowledgedAt: nowIso,
    acknowledgedBy: acknowledgerName,
  };

  const updatedLessons = (state.lessons || []).map((item) =>
    item.id === lessonId ? { ...item, absenceReport: updatedReport } : item,
  );
  const updatedCourses = syncFourWeekCoursesWithLessons(state.fourWeekCourses, updatedLessons);
  const recipientId = lesson.absenceReport.reportedById;
  const targetSlug = lesson.classPostId || lesson.courseId || lesson.id;
  const notifications = recipientId
    ? [
        {
          id: `notif-absence-ack-${lessonId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId,
          type: 'session_absence_acknowledged',
          title: 'Đã xác nhận thông báo buổi học',
          message: `${acknowledgerName} đã xác nhận tiếp nhận thông báo cho buổi học ${lesson.subject || ''}.`.trim(),
          link: actor.role === 'learner' ? `/tutor/classes/${targetSlug}` : `/learner/classes/${targetSlug}`,
          isRead: false,
          createdAt: nowIso,
        },
        ...(state.notifications || []),
      ]
    : state.notifications || [];

  return {
    ok: true,
    state: {
      ...state,
      lessons: updatedLessons,
      fourWeekCourses: updatedCourses,
      notifications,
    },
  };
}
