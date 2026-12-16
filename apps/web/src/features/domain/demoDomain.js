import { reconcileSubjectCatalog, hasUploadedStudentCard } from './configuration.js';
import {
  canonicalDemoData,
  canonicalFourWeekCourses,
  canonicalTutorOfferings,
  generateFourWeekCourseLessons,
  computeFirstCourseSessionDate,
  resolveFourWeekCourseStatus,
} from '../../data/canonicalDemoData.js';
import { demoReferenceData as fixture } from '../../data/demoReferenceData.js';
import { linkedEscrow, settleEscrow, accountForTutor, profileForTutor, threadHasUser, openDomainConversation, acceptDomainOffer, selectTutorTier } from './commerce.js';
import {
  syncFourWeekCoursesWithLessons,
  confirmSessionCompletion,
  learnerCompletionWindow,
  validLocalFile,
  confirmCourseCompletion,
  reportSessionAbsence,
  acknowledgeSessionAbsence,
  selectSessionReviews,
} from './learning.js';
import {
  createDefaultTutorRewardPools,
  createDefaultCharityFundPool,
  reconcileRewardPoolV2,
  claimTutorRewardCycleState,
} from '../tutor/tutorRewardsModel.js';
import { acceptanceResult, CANONICAL_TUTOR_ID, localDateKey, migrateWorkspaceV2, normalizeRanges, normalizeSessionMinutes, subtractLessons, subtractRange, weekDates, weeklyScheduleRanges, selectPublicTutorSchedule, isValidProposal, isFutureSession } from '../../data/tutorSchedule.js';

export {
  confirmSessionCompletion,
  confirmCourseCompletion,
  reportSessionAbsence,
  acknowledgeSessionAbsence,
  selectSessionReviews,
};

export const DOMAIN_STORAGE_KEY = 'tnm.demo.domain.v1';
export const CURRENT_CLASS_FLOW_SEED_VERSION = 6;
const WEEKDAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

function addDaysToDateKey(dateKey, offsetDays = 0) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function getMondayKeyForDateKey(dateKey) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dateKey)) return null;
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const monOffset = (dt.getUTCDay() + 6) % 7;
  return addDaysToDateKey(dateKey, -monOffset);
}

function getVietnamDateKey(now = new Date()) {
  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const vn = new Date(effectiveNow.getTime() + 7 * 3600 * 1000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(vn.getUTCDate()).padStart(2, '0')}`;
}

function getToanLuyendeWeekAnchor(now = new Date()) {
  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const todayKey = getVietnamDateKey(effectiveNow);
  const monday0Key = getMondayKeyForDateKey(todayKey) || todayKey;
  const monday0EndMs = Date.parse(`${monday0Key}T15:45:00+07:00`);
  if (Number.isFinite(monday0EndMs) && effectiveNow.getTime() <= monday0EndMs) {
    return monday0Key;
  }
  return addDaysToDateKey(monday0Key, 7);
}

const EFFECTIVE_STATUS_KEEP = new Set([
  'completed',
  'cancelled',
  'absent',
  'no_show',
  'disputed',
  'refunded',
  'confirmed',
]);
const EFFECTIVE_STATUS_TIMED = new Set([
  'ongoing',
  'in_progress',
  'started',
  'upcoming',
  'scheduled',
]);

function getVietnamDateAndMinutes(now = new Date()) {
  const effectiveNow = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const vn = new Date(effectiveNow.getTime() + 7 * 3600 * 1000);
  const vnDate = `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(vn.getUTCDate()).padStart(2, '0')}`;
  const vnMin = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  return { vnDate, vnMin, effectiveNow };
}

export function resolveEffectiveLessonStatus(lesson, now = new Date()) {
  if (!lesson || typeof lesson !== 'object') return lesson?.status || 'upcoming';
  const rawStatus = lesson.status;
  if (EFFECTIVE_STATUS_KEEP.has(rawStatus) || !EFFECTIVE_STATUS_TIMED.has(rawStatus)) {
    return rawStatus;
  }
  const lessonDate = typeof lesson.date === 'string' ? lesson.date.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lessonDate)) {
    return rawStatus;
  }
  const { vnDate, vnMin } = getVietnamDateAndMinutes(now);
  const hasStart = Number.isFinite(Number(lesson.start));
  const start = hasStart ? Number(lesson.start) : 0;
  const end = Number.isFinite(Number(lesson.end))
    ? Number(lesson.end)
    : hasStart
      ? start + 90
      : 1440;

  if (lessonDate < vnDate || (lessonDate === vnDate && end <= vnMin)) {
    return 'confirmed';
  }
  if (
    (rawStatus === 'upcoming' || rawStatus === 'scheduled') &&
    lessonDate === vnDate &&
    start <= vnMin &&
    vnMin < end
  ) {
    return 'ongoing';
  }
  if (
    (rawStatus === 'ongoing' || rawStatus === 'in_progress' || rawStatus === 'started') &&
    (lessonDate > vnDate || (lessonDate === vnDate && vnMin < start))
  ) {
    return 'upcoming';
  }
  return rawStatus;
}

export function reconcileDemoLessonStatuses(lessons = [], now = new Date()) {
  if (!Array.isArray(lessons) || !lessons.length) return lessons;
  const { effectiveNow } = getVietnamDateAndMinutes(now);
  const nowMs = effectiveNow.getTime();
  const terminalStatuses = new Set([
    'completed',
    'cancelled',
    'absent',
    'no_show',
    'disputed',
    'refunded',
  ]);

  const toanSeedLessons = lessons
    .filter(
      (lesson) =>
        lesson &&
        (String(lesson.id || '').startsWith('seed-') ||
          lesson.courseId === 'course-toan-luyende' ||
          lesson.classPostId === 'post-108'),
    )
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0));

  const toanOverrideById = new Map();
  for (let idx = 0; idx < toanSeedLessons.length; idx += 1) {
    const lesson = toanSeedLessons[idx];
    if (terminalStatuses.has(lesson.status)) continue;
    if (!lesson.date || !Number.isFinite(lesson.start) || !Number.isFinite(lesson.end)) continue;
    const startHh = String(Math.floor(lesson.start / 60)).padStart(2, '0');
    const startMm = String(lesson.start % 60).padStart(2, '0');
    const endHh = String(Math.floor(lesson.end / 60)).padStart(2, '0');
    const endMm = String(lesson.end % 60).padStart(2, '0');
    const startMs = Date.parse(`${lesson.date}T${startHh}:${startMm}:00+07:00`);
    const endMs = Date.parse(`${lesson.date}T${endHh}:${endMm}:00+07:00`);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;

    if (nowMs >= startMs && nowMs < endMs) {
      toanOverrideById.set(lesson.id, 'ongoing');
    } else if (nowMs < startMs && idx < 2) {
      toanOverrideById.set(lesson.id, 'confirmed');
    }
  }

  let changed = false;
  const updated = lessons.map((lesson) => {
    if (!lesson || typeof lesson !== 'object') return lesson;
    const nextStatus = toanOverrideById.get(lesson.id) || resolveEffectiveLessonStatus(lesson, effectiveNow);
    if (!nextStatus || nextStatus === lesson.status) return lesson;
    changed = true;
    return { ...lesson, status: nextStatus };
  });
  return changed ? updated : lessons;
}

function syncFourWeekCoursesFull(courses = [], lessons = []) {
  const synced = syncFourWeekCoursesWithLessons(courses, lessons);
  const seedLessons = (lessons || [])
    .filter((l) => l.courseId === 'course-toan-luyende' && l.status !== 'cancelled')
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0));
  if (!seedLessons.length) return synced;
  return synced.map((course) => {
    if (course.id !== 'course-toan-luyende') return course;
    const first = seedLessons[0];
    const last = seedLessons[seedLessons.length - 1];
    return {
      ...course,
      firstSessionDate: first.date || course.firstSessionDate,
      firstSessionDayLabel: first.dayLabel || course.firstSessionDayLabel,
      lastSessionDate: last.date || course.lastSessionDate,
      lastSessionDayLabel: last.dayLabel || course.lastSessionDayLabel,
      lessons: seedLessons.map((l) => ({ ...l })),
    };
  });
}

function formatMinuteSlot(start, end) {
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return `${fmt(start)}–${fmt(end)}`;
}

function deriveInitialsLocal(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'HV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeSlotEntry(slot = {}) {
  const dayOfWeek = Number.isInteger(slot.dayOfWeek)
    ? ((slot.dayOfWeek % 7) + 7) % 7
    : Number.isInteger(slot.weekday)
      ? (slot.weekday === 7 ? 0 : ((slot.weekday % 7) + 7) % 7)
      : 1;
  let start = Number(slot.start);
  let end = Number(slot.end);
  if (!Number.isFinite(start) && typeof slot.startsAt === 'string' && /^\d{2}:\d{2}/.test(slot.startsAt)) {
    const [hh, mm] = slot.startsAt.split(':').map(Number);
    start = hh * 60 + mm;
  }
  if (!Number.isFinite(start)) start = 1080;
  if (!Number.isFinite(end)) {
    const duration = Number(slot.duration || slot.sessionMinutes || 45);
    end = Math.min(1440, start + (Number.isFinite(duration) && duration > 0 ? duration : 45));
  }
  return {
    dayOfWeek,
    dayLabel: slot.dayLabel || WEEKDAY_LABELS[dayOfWeek],
    start,
    end,
    timeRange: slot.timeRange || formatMinuteSlot(start, end),
  };
}

function deriveWeeklySlots(entity = {}, fallbackProposals = []) {
  if (Array.isArray(entity?.weeklySlots) && entity.weeklySlots.length) {
    return entity.weeklySlots.map(normalizeSlotEntry);
  }
  if (Array.isArray(entity?.weeklySchedule?.slots) && entity.weeklySchedule.slots.length) {
    const duration = Number(entity.sessionDuration || entity.sessionMinutes || 45);
    return entity.weeklySchedule.slots.map((slot) => normalizeSlotEntry({ ...slot, duration }));
  }
  const sourceProposals = (Array.isArray(entity?.proposals) && entity.proposals.length ? entity.proposals : fallbackProposals) || [];
  if (sourceProposals.length) {
    const seen = new Set();
    const derived = [];
    for (const proposal of sourceProposals) {
      if (!proposal?.date || !Number.isFinite(proposal.start) || !Number.isFinite(proposal.end)) continue;
      const dayOfWeek = new Date(`${proposal.date}T12:00:00`).getDay();
      const key = `${dayOfWeek}:${proposal.start}:${proposal.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      derived.push(normalizeSlotEntry({ dayOfWeek, start: proposal.start, end: proposal.end }));
    }
    return derived.sort((a, b) => (a.dayOfWeek === 0 ? 7 : a.dayOfWeek) - (b.dayOfWeek === 0 ? 7 : b.dayOfWeek) || a.start - b.start);
  }
  if (Array.isArray(entity?.proposalTemplate?.days) && entity.proposalTemplate.days.length) {
    return entity.proposalTemplate.days.map((idx) =>
      normalizeSlotEntry({
        dayOfWeek: idx === 6 ? 0 : idx + 1,
        start: entity.proposalTemplate.start,
        end: entity.proposalTemplate.end,
      })
    );
  }
  return [];
}

function buildFourWeekBinding(entity = {}, { connectedAt = null, completedCount = 0, fallbackProposals = [] } = {}) {
  const weeklySlots = deriveWeeklySlots(entity, fallbackProposals);
  const sessionsPerWeek = weeklySlots.length || Number(entity?.sessionsPerWeek) || 0;
  const totalSessions = 4 * sessionsPerWeek;
  const firstSession = connectedAt && weeklySlots.length ? computeFirstCourseSessionDate(connectedAt, weeklySlots) : null;
  const lastPreview = connectedAt && weeklySlots.length
    ? generateFourWeekCourseLessons({ connectedAt, weeklySlots }).at(-1)
    : null;
  const completed = Number.isFinite(entity?.completedSessions) ? entity.completedSessions : completedCount;
  return {
    durationWeeks: 4,
    weeklySlots,
    sessionsPerWeek,
    totalSessions,
    ...(connectedAt
      ? {
          connectedAt,
          connectedDayLabel: firstSession?.connectedDayLabel || WEEKDAY_LABELS[new Date(`${connectedAt}T12:00:00`).getDay()],
          firstSessionDate: firstSession?.date || null,
          firstSessionDayLabel: firstSession?.dayLabel || null,
          lastSessionDate: lastPreview?.date || null,
          completedSessions: completed,
          courseStatus: resolveFourWeekCourseStatus(completed, totalSessions),
        }
      : {}),
  };
}
const APPROVED_TIMETABLE_CLEANUP = '2026-10-04-thursday-math-friday-availability';
// One-time, explicitly approved correction of this dated demo, not a lifecycle rule.
function applyApprovedDemoCleanup(state) {
  if (state.appliedDemoCleanups?.includes(APPROVED_TIMETABLE_CLEANUP)) return state;
  const removed = state.lessons.filter((lesson) => lesson.tutorId === CANONICAL_TUTOR_ID
    && lesson.requestId === 'req-1' && lesson.date === '2026-10-01'
    && lesson.subject === 'Toán lớp 8' && lesson.learner === 'Phụ huynh bé An'
    && lesson.start === 1095 && lesson.end === 1185);
  const removedIds = new Set(removed.map((lesson) => lesson.id));
  return { ...state,
    lessons: state.lessons.filter((lesson) => !removedIds.has(lesson.id)),
    requests: state.requests.map((request) => removed.length && request.id === 'req-1' && request.tutorId === CANONICAL_TUTOR_ID
      ? { ...request, proposals: (request.proposals || []).filter((proposal) => !(proposal.date === '2026-10-01' && proposal.start === 1095 && proposal.end === 1185)) } : request),
    availability: state.availability.flatMap((range) => subtractRange(range,
      { tutorId: CANONICAL_TUTOR_ID, date: '2026-10-02', start: 1080, end: 1320 })),
    appliedDemoCleanups: [...(state.appliedDemoCleanups || []), APPROVED_TIMETABLE_CLEANUP],
  };
}
const legacyStatuses = { 'Chờ phản hồi': 'pending', 'Đã xác nhận': 'accepted', 'Hoàn tất': 'accepted', 'Đã hủy': 'cancelled' };
export function normalizeRequest(request, learnerId = request.learnerId ?? null) {
  return { ...request, learnerId, status: legacyStatuses[request.status] || request.status,
    ...(request.status === 'Hoàn tất' ? { legacyLessonStatus: 'completed' } : {}),
    note: request.note ?? request.goal ?? '', goal: request.goal ?? request.note ?? '',
    subjects: request.subjects || [request.subject].filter(Boolean) };
}
export function addLearnerRequest(state, user, values, now = new Date()) {
  const tutor = state.profiles.find((p) => p.id === values.tutorId);
  if (user?.role !== 'learner' || !tutor) return { error: 'Đăng nhập người học và chọn hồ sơ gia sư hợp lệ.' };
  if (!values.subjects?.length || !values.levels?.length || !values.formats?.length || !values.goal?.trim() || (values.formats.includes('Tại nhà') && !values.areas?.length)) return { error: 'Vui lòng hoàn thành các lựa chọn trước khi gửi.' };
  const selected = values.proposals || [];
  const offering = (state.tutorOfferings || []).find(item => item.id === values.offeringId && item.tutorId === tutor.id && item.published !== false && (item.moderationStatus || 'approved') === 'approved');
  if (values.offeringId && !offering) return { error: 'Lớp dạy đã thay đổi hoặc không còn mở.' };
  let proposals = selected;
  let selectedWeekly = null;
  if (offering && selected.every(item => item.id && Number.isInteger(item.weekday) && typeof item.startsAt === 'string')) {
    const allowed = (offering.weeklySlots || []).map(slot => normalizeSlotEntry(slot));
    const duration = offering.sessionMinutes;
    const keys = new Set();
    selectedWeekly = selected.map(item => {
      const [hour, minute] = item.startsAt.split(':').map(Number);
      const start = hour * 60 + minute, weekday = item.weekday % 7;
      const match = allowed.find(slot => slot.dayOfWeek === weekday && slot.start === start && slot.end - slot.start === duration);
      const key = weekday + ':' + start;
      if (!match || keys.has(key) || item.end - item.start !== duration) return null;
      keys.add(key); return match;
    });
    if (!selectedWeekly.length || selectedWeekly.some(item => !item)) return { error: 'Lịch đã chọn không thuộc lớp dạy này.' };
    const today = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
    const day = new Date(today + 'T00:00:00Z').getUTCDay();
    proposals = selectedWeekly.map(slot => {
      let delta = (slot.dayOfWeek - day + 7) % 7;
      let date = addDaysToDateKey(today, delta);
      if (Date.parse(date + 'T00:00:00+07:00') + slot.start * 60000 <= now.getTime()) date = addDaysToDateKey(date, 7);
      return { date, start: slot.start, end: slot.end };
    });
  } else if (!proposals.length || proposals.some((p, index) => {
    const schedule = selectPublicTutorSchedule(state, tutor, weekDates(0, new Date(p.date + 'T12:00:00')), tutor.sessionMinutes);
    const duration = offering?.sessionMinutes ?? schedule.sessionMinutes;
    return !isFutureSession(p, now) || !isValidProposal(p, schedule.ranges, duration, proposals.slice(0, index));
  })) return { error: 'Buổi học đã qua hoặc lịch rảnh đã thay đổi. Vui lòng chọn lại.' };
  let number = state.nextRequestNumber;
  while (state.requests.some((r) => r.id === 'request-' + number)) number++;
  const id = 'request-' + number;
  const fourWeek = buildFourWeekBinding({ ...values, ...(selectedWeekly ? { weeklySlots: selectedWeekly } : {}) }, { fallbackProposals: proposals });
  const request = normalizeRequest({ ...structuredClone(values), ...fourWeek, proposals, id, learnerId: user.id, learner: user.fullName,
    status: 'pending', createdAt: now.toISOString(), funding: { consentStatus: 'awaiting_tutor', fundingStatus: 'unfunded' }, received: 'Vừa gửi', area: values.areas?.join(', ') || values.format,
    sessionFee: offering?.price ?? tutor.price });
  return { id, state: { ...state, nextRequestNumber: number + 1, requests: [...state.requests, request] } };
}
export const defaultSubjects = canonicalDemoData.subjects;

export const defaultLocations = canonicalDemoData.locations;

export const defaultSystemSettings = {
  platformFeePercent: canonicalDemoData.systemSettings.platformFeePercent,
  platformFeeBps: Math.round(canonicalDemoData.systemSettings.platformFeePercent * 100),
  autoSuspendThreshold: canonicalDemoData.systemSettings.autoSuspendThreshold,
};

export const defaultAuditLogs = canonicalDemoData.auditLogs;

export const defaultNotifications = canonicalDemoData.notifications;

export const defaultWallets = canonicalDemoData.wallets;

export const defaultEscrowTransactions = canonicalDemoData.escrowTransactions;

export const defaultClassPosts = canonicalDemoData.classPosts;

export const defaultProposals = canonicalDemoData.proposals;

export const defaultChatThreads = canonicalDemoData.chatThreads;

export const defaultMessages = canonicalDemoData.messages;

export const defaultSafetyLogs = canonicalDemoData.safetyLogs;

export const defaultTwoWayReviews = canonicalDemoData.twoWayReviews;

export const defaultPayoutRequests = canonicalDemoData.payoutRequests;

export function createDemoState(now = new Date()) {
  const seed = structuredClone(fixture);
  const dates = weekDates(0, now);
  const anchorMonday = getToanLuyendeWeekAnchor(now);
  const initialCourseLessons = canonicalFourWeekCourses
    .filter((c) => c.courseStatus !== 'completed')
    .flatMap((c) => c.lessons || []);
  const seenKeys = new Set();
  const baseLessons = [
    ...seed.lessonTemplates.map(({ day, weekOffset = 0, ...lesson }) => {
      const lessonDate = addDaysToDateKey(anchorMonday, weekOffset * 7 + day);
      const dayOfWeek = day === 6 ? 0 : day + 1;
      const startHh = String(Math.floor(lesson.start / 60)).padStart(2, '0');
      const startMm = String(lesson.start % 60).padStart(2, '0');
      const endHh = String(Math.floor(lesson.end / 60)).padStart(2, '0');
      const endMm = String(lesson.end % 60).padStart(2, '0');
      const normalizedHomework = Array.isArray(lesson.homeworkList)
        ? lesson.homeworkList.map((hw) => ({
            ...hw,
            startDate: lessonDate,
            dueDate: addDaysToDateKey(lessonDate, 3),
          }))
        : [];
      const mapped = {
        ...lesson,
        date: lessonDate,
        dayOfWeek,
        dayLabel: WEEKDAY_LABELS[dayOfWeek],
        timeRange: formatMinuteSlot(lesson.start, lesson.end),
        startsAt: `${lessonDate}T${startHh}:${startMm}:00+07:00`,
        endsAt: `${lessonDate}T${endHh}:${endMm}:00+07:00`,
        weekNumber: weekOffset + 1,
        homeworkList: normalizedHomework,
      };
      seenKeys.add(`${mapped.tutorId}:${mapped.date}:${mapped.start}`);
      return mapped;
    }),
    ...(seed.historicalLessons || []).map((l) => {
      seenKeys.add(`${l.tutorId}:${l.date}:${l.start}`);
      return l;
    }),
    ...(seed.scheduledLessons || []).filter((l) => {
      const key = `${l.tutorId}:${l.date}:${l.start}`;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    }),
  ];
  const baseIds = new Set(baseLessons.map((l) => l.id));
  const fourWeekUpcomingOrOngoing = initialCourseLessons.filter((l) => {
    if (l.status === 'completed' || baseIds.has(l.id)) return false;
    const key = `${l.tutorId}:${l.date}:${l.start}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    baseIds.add(l.id);
    return true;
  });
  const lessons = reconcileDemoLessonStatuses([...baseLessons, ...fourWeekUpcomingOrOngoing], now);
  const fourWeekCourses = syncFourWeekCoursesFull(structuredClone(canonicalFourWeekCourses), lessons);
  const requests = seed.requests.map(({ proposalTemplate, ...request }) => normalizeRequest({ ...request,
    ...(proposalTemplate ? { proposals: proposalTemplate.days.map((day) => ({ date: localDateKey(dates[day]), start: proposalTemplate.start, end: proposalTemplate.end })) } : {}) }));
  return applyApprovedDemoCleanup({
    version: 1,
    classFlowSeedVersion: CURRENT_CLASS_FLOW_SEED_VERSION,
    profiles: seed.tutorProfiles,
    requests,
    lessons,
    availability: subtractLessons(weeklyScheduleRanges(seed.tutorProfiles.find((t) => t.id === CANONICAL_TUTOR_ID), dates), lessons),
    settings: Object.fromEntries(seed.tutorProfiles.filter((p) => p.accountId).map((p) => [p.id, { sessionMinutes: p.sessionMinutes }])),
    savedByAccount: Object.fromEntries(seed.learnerProfiles.map((p) => [p.accountId, p.savedTutorIds])),
    nextRequestNumber: 1,
    users: seed.accounts || seed.users || [],
    reviews: seed.reviews || [],
    issues: seed.issues || [],
    appeals: structuredClone(seed.appeals || []),
    nextAppealNumber: 1,
    subjects: reconcileSubjectCatalog(structuredClone(defaultSubjects), defaultSubjects),
    locations: structuredClone(defaultLocations),
    systemSettings: structuredClone(defaultSystemSettings),
    auditLogs: structuredClone(defaultAuditLogs),
    notifications: structuredClone(defaultNotifications),
    wallets: structuredClone(defaultWallets),
    escrowTransactions: structuredClone(defaultEscrowTransactions),
    classPosts: structuredClone(defaultClassPosts),
    proposals: structuredClone(defaultProposals),
    chatThreads: structuredClone(defaultChatThreads),
    messages: structuredClone(defaultMessages),
    safetyLogs: structuredClone(defaultSafetyLogs),
    twoWayReviews: structuredClone(defaultTwoWayReviews),
    payoutRequests: structuredClone(defaultPayoutRequests),
    fourWeekCourses,
    tutorOfferings: structuredClone(canonicalTutorOfferings),
    tutorRewardPools: createDefaultTutorRewardPools(),
    charityFundPool: createDefaultCharityFundPool(),
  });
}
function read(storage, key) { try { return JSON.parse(storage.getItem(key)); } catch { return null; } }
function reconcileLessonSeed(state, now = new Date()) {
  const seedVer = Number(state?.classFlowSeedVersion || 0);
  const needsClassFlowV2 = seedVer < 2;
  const needsClassFlowV3 = seedVer < 3;
  const needsClassFlowV4 = seedVer < 4;
  const needsClassFlowV5 = seedVer < 5;
  const templates = new Map(fixture.lessonTemplates.map((lesson) => [lesson.id, lesson]));
  const historicalById = new Map((fixture.historicalLessons || []).map((lesson) => [lesson.id, lesson]));
  const seedCourseMap = new Map(canonicalFourWeekCourses.map((c) => [c.id, c]));
  const seedCourseLessonMap = new Map(
    canonicalFourWeekCourses.flatMap((c) => (c.lessons || []).map((lesson) => [lesson.id, lesson])),
  );

  const isLegacyCollidingLesson = (lesson) => {
    if (!needsClassFlowV2) return false;
    if (lesson.id === 'sched-post104-11' || lesson.id === 'sched-post104-12') return true;
    if (
      /^seed-[1-5]$/.test(lesson.id || '') &&
      (lesson.classPostId === 'post-101' ||
        lesson.classPostId === 'post-103' ||
        lesson.classPostId === 'post-104' ||
        String(lesson.courseId || '').startsWith('course-4w-'))
    ) {
      return true;
    }
    if (
      String(lesson.id || '').startsWith('course-4w-toan-upcoming-s') &&
      lesson.classPostId === 'post-101'
    ) {
      return true;
    }
    return false;
  };

  let lessons = (state.lessons || [])
    .filter((lesson) => !isLegacyCollidingLesson(lesson))
    .map((lesson) => {
      if (needsClassFlowV2 && lesson.id === 'seed-0') {
        const seed0 = templates.get('seed-0');
        const hasLegacyPost101Link =
          lesson.classPostId === 'post-101' ||
          lesson.courseId === 'course-4w-toan-upcoming' ||
          lesson.requestId === 'demo-01';
        if (hasLegacyPost101Link && seed0) {
          return {
            ...lesson,
            classPostId: 'post-108',
            courseId: 'course-toan-luyende',
            requestId: null,
            sessionIndex: 1,
            totalSessions: 12,
            durationWeeks: 4,
            level: seed0.level,
            levels: structuredClone(seed0.levels),
            sessionFee: lesson.sessionFee ?? seed0.sessionFee,
            feePerSessionMinor: lesson.feePerSessionMinor ?? seed0.feePerSessionMinor,
            place: !lesson.place || lesson.place === 'Địa điểm minh họa' ? seed0.place : lesson.place,
            format: lesson.format || seed0.format,
          };
        }
      }

      if (
        (needsClassFlowV2 &&
          (String(lesson.id || '').startsWith('history-2026-11-ielts-gb-') ||
            String(lesson.id || '').startsWith('history-2026-07-van-') ||
            String(lesson.id || '').startsWith('history-2026-11-ly10-'))) ||
        (needsClassFlowV5 && String(lesson.id || '').startsWith('history-2026-11-ly10-'))
      ) {
        if (historicalById.has(lesson.id)) {
          const seedHist = historicalById.get(lesson.id);
          return {
            ...structuredClone(seedHist),
            ...(lesson.absenceReport ? { absenceReport: lesson.absenceReport } : {}),
            ...(Array.isArray(lesson.submissions) && lesson.submissions.length
              ? { submissions: lesson.submissions }
              : {}),
            ...(Array.isArray(lesson.homeworkList) && lesson.homeworkList.length
              ? { homeworkList: lesson.homeworkList }
              : {}),
          };
        }
      }

      if (
        needsClassFlowV4 &&
        lesson.id === 'history-2026-11-ielts-gb-07' &&
        historicalById.has(lesson.id) &&
        (!Array.isArray(lesson.homeworkList) || lesson.homeworkList.length === 0)
      ) {
        const seedHist7 = historicalById.get(lesson.id);
        if (Array.isArray(seedHist7?.homeworkList) && seedHist7.homeworkList.length) {
          return {
            ...lesson,
            homeworkList: structuredClone(seedHist7.homeworkList),
          };
        }
      }

      if (
        needsClassFlowV2 &&
        String(lesson.id || '').startsWith('course-4w-ielts-active-s') &&
        seedCourseLessonMap.has(lesson.id)
      ) {
        const seedCourseLesson = seedCourseLessonMap.get(lesson.id);
        const hasLegacyEscrowNote =
          typeof lesson.notes === 'string' && /Escrow-001/i.test(lesson.notes);
        return {
          ...structuredClone(seedCourseLesson),
          status: lesson.status || seedCourseLesson.status,
          ...(lesson.completedAt ? { completedAt: lesson.completedAt } : {}),
          ...(lesson.tutorCompleted ? { tutorCompleted: lesson.tutorCompleted } : {}),
          ...(lesson.tutorConfirmedCompletedAt
            ? { tutorConfirmedCompletedAt: lesson.tutorConfirmedCompletedAt }
            : {}),
          ...(lesson.learnerConfirmed ? { learnerConfirmed: lesson.learnerConfirmed } : {}),
          ...(lesson.learnerConfirmedCompletedAt
            ? { learnerConfirmedCompletedAt: lesson.learnerConfirmedCompletedAt }
            : {}),
          ...(lesson.checkInPhoto ? { checkInPhoto: lesson.checkInPhoto } : {}),
          ...(lesson.checkInStatus ? { checkInStatus: lesson.checkInStatus } : {}),
          ...(lesson.checkInTime ? { checkInTime: lesson.checkInTime } : {}),
          ...(lesson.absenceReport ? { absenceReport: lesson.absenceReport } : {}),
          ...(Array.isArray(lesson.submissions) && lesson.submissions.length
            ? { submissions: lesson.submissions }
            : {}),
          ...(Array.isArray(lesson.homeworkList) && lesson.homeworkList.length
            ? { homeworkList: lesson.homeworkList }
            : {}),
          ...(Array.isArray(lesson.materials) && lesson.materials.length
            ? { materials: lesson.materials }
            : {}),
          ...(!hasLegacyEscrowNote && lesson.notes ? { notes: lesson.notes } : {}),
        };
      }

      const seed = templates.get(lesson.id);
      if (!seed) return lesson;
      const upgraded = { ...lesson };
      if (upgraded.sessionFee == null && Number.isFinite(seed.sessionFee)) {
        upgraded.sessionFee = seed.sessionFee;
      }
      if (!upgraded.courseId && seed.courseId) upgraded.courseId = seed.courseId;
      if (!upgraded.classPostId && seed.classPostId) upgraded.classPostId = seed.classPostId;
      if (!upgraded.requestId && seed.requestId) upgraded.requestId = seed.requestId;
      if (needsClassFlowV5) {
        upgraded.totalSessions = 12;
        upgraded.durationWeeks = 4;
        if (!upgraded.level && seed.level) upgraded.level = seed.level;
        if ((!Array.isArray(upgraded.levels) || !upgraded.levels.length) && seed.levels) {
          upgraded.levels = structuredClone(seed.levels);
        }
        if (Array.isArray(upgraded.homeworkList) && upgraded.date) {
          upgraded.homeworkList = upgraded.homeworkList.map((hw) => {
            const invalidWindow = !hw.startDate || hw.startDate < upgraded.date || !hw.dueDate || hw.dueDate < hw.startDate;
            return invalidWindow
              ? { ...hw, startDate: upgraded.date, dueDate: addDaysToDateKey(upgraded.date, 3) }
              : hw;
          });
        }
      } else if (!upgraded.totalSessions && seed.totalSessions) {
        upgraded.totalSessions = seed.totalSessions;
      }
      if (!upgraded.learnerId && seed.learnerId) upgraded.learnerId = seed.learnerId;
      if ((!upgraded.learner || /^[A-ZĐ](\.[A-ZĐ]){1,3}$/.test(upgraded.learner)) && seed.learner) {
        upgraded.learner = seed.learner;
      }
      if ((!upgraded.place || upgraded.place === 'Địa điểm minh họa') && seed.place) {
        upgraded.place = seed.place;
      }
      if (!upgraded.format && seed.format) upgraded.format = seed.format;
      return upgraded;
    });

  const ids = new Set(lessons.map((lesson) => lesson.id));
  for (const history of fixture.historicalLessons || []) {
    if (ids.has(history.id)) continue;
    lessons.push(structuredClone(history));
    ids.add(history.id);
  }
  for (const scheduled of fixture.scheduledLessons || []) {
    if (ids.has(scheduled.id)) continue;
    lessons.push(structuredClone(scheduled));
    ids.add(scheduled.id);
  }
  if (needsClassFlowV2 || needsClassFlowV5) {
    const slotKeys = new Set(
      lessons
        .filter((l) => l.status !== 'cancelled')
        .map((l) => `${l.tutorId}:${l.date}:${l.start}`),
    );
    const seed0Lesson = lessons.find((l) => l.id === 'seed-0');
    const anchorMonday =
      (seed0Lesson?.date && getMondayKeyForDateKey(seed0Lesson.date)) ||
      getToanLuyendeWeekAnchor(now);
    for (const template of fixture.lessonTemplates || []) {
      if (ids.has(template.id)) continue;
      const { day, weekOffset = 0, ...rest } = template;
      const lessonDate = addDaysToDateKey(anchorMonday, weekOffset * 7 + day);
      const dayOfWeek = day === 6 ? 0 : day + 1;
      const startHh = String(Math.floor(rest.start / 60)).padStart(2, '0');
      const startMm = String(rest.start % 60).padStart(2, '0');
      const endHh = String(Math.floor(rest.end / 60)).padStart(2, '0');
      const endMm = String(rest.end % 60).padStart(2, '0');
      const normalizedHomework = Array.isArray(rest.homeworkList)
        ? rest.homeworkList.map((hw) => ({
            ...hw,
            startDate: lessonDate,
            dueDate: addDaysToDateKey(lessonDate, 3),
          }))
        : [];
      const candidate = structuredClone({
        ...rest,
        date: lessonDate,
        dayOfWeek,
        dayLabel: WEEKDAY_LABELS[dayOfWeek],
        timeRange: formatMinuteSlot(rest.start, rest.end),
        startsAt: `${lessonDate}T${startHh}:${startMm}:00+07:00`,
        endsAt: `${lessonDate}T${endHh}:${endMm}:00+07:00`,
        weekNumber: weekOffset + 1,
        homeworkList: normalizedHomework,
      });
      const key = `${candidate.tutorId}:${candidate.date}:${candidate.start}`;
      if (!slotKeys.has(key)) {
        lessons.push(candidate);
        ids.add(candidate.id);
        slotKeys.add(key);
      }
    }
    for (const course of canonicalFourWeekCourses.filter((c) => c.courseStatus !== 'completed')) {
      for (const courseLesson of course.lessons || []) {
        if (courseLesson.status === 'completed' || ids.has(courseLesson.id)) continue;
        const key = `${courseLesson.tutorId}:${courseLesson.date}:${courseLesson.start}`;
        if (slotKeys.has(key)) continue;
        lessons.push(structuredClone(courseLesson));
        ids.add(courseLesson.id);
        slotKeys.add(key);
      }
    }
  }
  lessons = reconcileDemoLessonStatuses(lessons, now);

  // Reconcile users
  const userMap = new Map((state.users || []).map((u) => [u.id, u]));
  for (const account of fixture.accounts || []) {
    if (!userMap.has(account.id)) {
      userMap.set(account.id, structuredClone(account));
    } else {
      const u = userMap.get(account.id);
      if (!u.status) u.status = account.status || 'active';
    }
  }

  // Reconcile reviews
  const reviewMap = new Map((state.reviews || []).map((r) => [r.id, r]));
  for (const review of fixture.reviews || []) {
    if (!reviewMap.has(review.id)) {
      reviewMap.set(review.id, structuredClone(review));
    }
  }

  // Reconcile issues
  const issueMap = new Map((state.issues || []).map((i) => [i.id, i]));
  for (const issue of fixture.issues || []) {
    if (!issueMap.has(issue.id)) {
      issueMap.set(issue.id, structuredClone(issue));
    }
  }

  // Reconcile profiles
  const profileMap = new Map((state.profiles || []).map((p) => [p.id, p]));
  const normalizePendingDocs = (docs) =>
    Array.isArray(docs)
      ? docs.map((doc) =>
          doc?.status === 'rejected'
            ? doc
            : { ...doc, status: 'pending', verified: false },
        )
      : docs;
  for (const profile of fixture.tutorProfiles || []) {
    if (!profileMap.has(profile.id)) {
      profileMap.set(profile.id, structuredClone(profile));
    } else {
      const p = profileMap.get(profile.id);
      if (!p.moderationStatus) p.moderationStatus = profile.moderationStatus || 'approved';
      if (!p.documents && profile.documents) p.documents = structuredClone(profile.documents);
      if (!p.verificationDocuments && profile.verificationDocuments) p.verificationDocuments = structuredClone(profile.verificationDocuments);
      if (!p.verificationDocs && profile.verificationDocs) p.verificationDocs = structuredClone(profile.verificationDocs);
      if (needsClassFlowV5 && p.moderationStatus === 'pending' && profile.moderationStatus === 'pending') {
        if (p.documents) p.documents = normalizePendingDocs(p.documents);
        if (p.verificationDocuments) p.verificationDocuments = normalizePendingDocs(p.verificationDocuments);
        if (p.verificationDocs) p.verificationDocs = normalizePendingDocs(p.verificationDocs);
      }
    }
  }

  // Symmetric wallets reconciliation: preserve runtime user tx, replace legacy colliding seed tx via walletSeedVersion
  const LEGACY_TUTOR_SEED_TX_IDS = new Set([
    'tx-t-001', 'tx-t-002', 'tx-t-003', 'tx-t-004', 'tx-t-005', 'tx-t-006',
    'tx-t-007', 'tx-t-008', 'tx-t-009', 'tx-t-010', 'tx-t-011', 'tx-ma-001',
  ]);
  const sortLedgerDesc = (list) =>
    [...list].sort((a, b) => {
      const ta = Date.parse(a.createdAt || '');
      const tb = Date.parse(b.createdAt || '');
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return tb - ta;
      return (
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
        String(a.id || '').localeCompare(String(b.id || ''))
      );
    });
  const mergedWallets = {};
  const existingWallets = state.wallets || structuredClone(defaultWallets);
  for (const [id, wallet] of Object.entries(existingWallets)) {
    const normalizedLedger = (wallet.ledger || []).map((tx) =>
      tx.type === 'payout_hold' && tx.status === 'pending'
        ? {
            ...tx,
            type: 'wallet_withdrawal',
            status: 'completed',
            description: 'Ghi nhận lệnh rút DEMO cũ theo cơ chế tự phục vụ; không chuyển khoản thật.',
          }
        : tx
    );
    const seedWallet = defaultWallets[id];
    if (
      seedWallet?.walletSeedVersion >= 2 &&
      Number(wallet.walletSeedVersion || 0) < seedWallet.walletSeedVersion
    ) {
      const seedLedgerIds = new Set((seedWallet.ledger || []).map((tx) => tx.id));
      const runtimeUserTx = normalizedLedger.filter(
        (tx) =>
          !LEGACY_TUTOR_SEED_TX_IDS.has(tx.id) &&
          !seedLedgerIds.has(tx.id) &&
          !String(tx.id || '').startsWith('tx-seed-v2-')
      );
      const combined = sortLedgerDesc([...runtimeUserTx, ...structuredClone(seedWallet.ledger || [])]);
      const reconciledAvailable =
        (Number(seedWallet.availableBalance) || 0) +
        runtimeUserTx.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
      mergedWallets[id] = {
        ...wallet,
        walletSeedVersion: seedWallet.walletSeedVersion,
        availableBalance: Math.max(0, reconciledAvailable),
        escrowBalance:
          id === 'demo-learner' && !runtimeUserTx.some((tx) => tx.type === 'escrow_hold')
            ? Number(seedWallet.escrowBalance) || 0
            : wallet.escrowBalance ?? seedWallet.escrowBalance ?? 0,
        ...((wallet.bankAccount || seedWallet.bankAccount)
          ? { bankAccount: wallet.bankAccount || seedWallet.bankAccount }
          : {}),
        ledger: combined,
      };
    } else if (seedWallet?.ledger?.length) {
      const seenTxIds = new Set(normalizedLedger.map((tx) => tx.id));
      const missingSeedTx = seedWallet.ledger.filter((tx) => !seenTxIds.has(tx.id));
      const combined = sortLedgerDesc([...normalizedLedger, ...structuredClone(missingSeedTx)]);
      mergedWallets[id] = {
        ...wallet,
        ...(seedWallet.walletSeedVersion ? { walletSeedVersion: seedWallet.walletSeedVersion } : {}),
        ...((wallet.bankAccount || seedWallet.bankAccount)
          ? { bankAccount: wallet.bankAccount || seedWallet.bankAccount }
          : {}),
        ledger: combined,
      };
    } else {
      mergedWallets[id] = { ...wallet, ledger: sortLedgerDesc(normalizedLedger) };
    }
  }
  for (const [id, seedWallet] of Object.entries(defaultWallets)) {
    if (!mergedWallets[id]) {
      const cloned = structuredClone(seedWallet);
      if (Array.isArray(cloned.ledger) && cloned.ledger.length > 1) {
        cloned.ledger = sortLedgerDesc(cloned.ledger);
      }
      mergedWallets[id] = cloned;
    }
  }

  // Gate 10 v5 wallet parity upgrade for post-106 8-session split (Oct 3 + Nov 5) without bumping walletSeedVersion
  if (needsClassFlowV5) {
    const maiAnhWallet = mergedWallets['user-tutor-active-2'];
    const defaultMaiAnh = defaultWallets['user-tutor-active-2'];
    if (
      maiAnhWallet &&
      defaultMaiAnh &&
      !maiAnhWallet.ledger.some((tx) => tx.id === 'tx-seed-v2-mai-anh-withdraw-2026-11')
    ) {
      const runtimeTx = (maiAnhWallet.ledger || []).filter(
        (tx) => !String(tx.id || '').startsWith('tx-seed-v2-mai-anh-'),
      );
      const combined = sortLedgerDesc([...runtimeTx, ...structuredClone(defaultMaiAnh.ledger)]);
      mergedWallets['user-tutor-active-2'] = {
        ...maiAnhWallet,
        availableBalance: combined.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0),
        ledger: combined,
      };
    }

    const learnerWallet = mergedWallets['demo-learner'];
    const defaultLearner = defaultWallets['demo-learner'];
    if (
      learnerWallet &&
      defaultLearner &&
      !learnerWallet.ledger.some((tx) => tx.id === 'tx-l-10-ly10')
    ) {
      const oldLy10 = learnerWallet.ledger.find((tx) => tx.id === 'tx-l-11-ly10');
      const oldDep11 = learnerWallet.ledger.find((tx) => tx.id === 'tx-l-11-dep');
      if (oldLy10?.amount === -1260000 && oldDep11?.amount === 5360000) {
        const seed11Dep = defaultLearner.ledger.find((tx) => tx.id === 'tx-l-11-dep');
        const seed11Ly10 = defaultLearner.ledger.find((tx) => tx.id === 'tx-l-11-ly10');
        const seed10Ly10 = defaultLearner.ledger.find((tx) => tx.id === 'tx-l-10-ly10');
        const upgradedLedger = learnerWallet.ledger.map((tx) => {
          if (tx.id === 'tx-l-11-dep' && seed11Dep) return structuredClone(seed11Dep);
          if (tx.id === 'tx-l-11-ly10' && seed11Ly10) return structuredClone(seed11Ly10);
          return tx;
        });
        if (seed10Ly10) upgradedLedger.push(structuredClone(seed10Ly10));
        mergedWallets['demo-learner'] = {
          ...learnerWallet,
          ledger: sortLedgerDesc(upgradedLedger),
        };
      }
    }
  }

  // Symmetric escrowTransactions reconciliation (append missing defaults at end so index 0 stays untouched)
  const existingEscrows = (state.escrowTransactions || []).map((escrow) => {
    if (
      needsClassFlowV2 &&
      escrow.id === 'escrow-001' &&
      Array.isArray(escrow.lessonIds) &&
      escrow.lessonIds.some((id) => id === 'sched-post104-11' || id === 'sched-post104-12')
    ) {
      return {
        ...escrow,
        lessonIds: ['course-4w-ielts-active-s09', 'course-4w-ielts-active-s10'],
      };
    }
    return escrow;
  });
  const seenEscrowIds = new Set(existingEscrows.map((e) => e.id));
  const missingEscrows = defaultEscrowTransactions.filter((e) => !seenEscrowIds.has(e.id));
  const reconciledEscrows = state.escrowTransactions
    ? [...existingEscrows, ...structuredClone(missingEscrows)]
    : structuredClone(defaultEscrowTransactions);

  // Symmetric fourWeekCourses reconciliation
  const existingCourses = Array.isArray(state.fourWeekCourses) ? state.fourWeekCourses : [];
  const upgradedCourses = existingCourses
    .filter((c) => c.id !== 'course-4w-math-sample' || !seedCourseMap.has('course-4w-ielts-active'))
    .map((c) => {
      const seedCourse = seedCourseMap.get(c.id);
      if (!seedCourse) return c;
      if (needsClassFlowV2) {
        if (
          c.id === 'course-4w-toan-upcoming' &&
          (c.classPostId === 'post-101' || c.requestId === 'demo-01')
        ) {
          return structuredClone(seedCourse);
        }
        if (
          c.id === 'course-4w-ielts-active' &&
          (!Array.isArray(c.lessons) || c.lessons[0]?.id !== 'history-2026-11-ielts-gb-01')
        ) {
          return structuredClone(seedCourse);
        }
        if (c.id === 'course-4w-lit-done' && !c.learnerConfirmedCompletedAt) {
          return structuredClone(seedCourse);
        }
      }
      if (!c.classPostId && seedCourse.classPostId) return structuredClone(seedCourse);
      return c;
    });
  const seenCourseIds = new Set(upgradedCourses.map((c) => c.id));
  const missingCourses = canonicalFourWeekCourses.filter((c) => !seenCourseIds.has(c.id));
  const baseCourses = existingCourses.length
    ? [...upgradedCourses, ...structuredClone(missingCourses)]
    : structuredClone(canonicalFourWeekCourses);
  const reconciledCourses = needsClassFlowV2 || needsClassFlowV4 || needsClassFlowV5
    ? syncFourWeekCoursesFull(baseCourses, lessons)
    : baseCourses;

  // Symmetric classPosts & requests reconciliation (Gate 10: clean open post-101 / demo-01 & guarantee post-104/105/106/107/108 links)
  const seedPostMap = new Map(defaultClassPosts.map((p) => [p.id, p]));
  let reconciledPosts = (state.classPosts || structuredClone(defaultClassPosts)).map((post) =>
    post.moderationStatus === 'pending' ? { ...post, moderationStatus: 'approved' } : post,
  );
  if (needsClassFlowV2 || needsClassFlowV3 || needsClassFlowV5) {
    reconciledPosts = reconciledPosts.map((post) => {
      if ((needsClassFlowV2 || needsClassFlowV3) && post.id === 'post-101' && post.status === 'open') {
        const cleaned = { ...post, tutorId: null };
        if (cleaned.requestId === 'demo-01') {
          delete cleaned.requestId;
        }
        return cleaned;
      }
      if ((needsClassFlowV2 || needsClassFlowV3) && post.id === 'post-104') {
        return {
          ...post,
          requestId: 'demo-02',
          tutorId: post.tutorId || 'quoc-bao',
          courseId: post.courseId || 'course-4w-ielts-active',
        };
      }
      if ((needsClassFlowV2 || needsClassFlowV3) && post.id === 'post-105') {
        const seed105 = seedPostMap.get('post-105');
        return {
          ...post,
          requestId: 'demo-03',
          tutorId: post.tutorId || 'ha-linh',
          courseId: post.courseId || 'course-4w-lit-done',
          learningGoal: seed105?.learningGoal || post.learningGoal,
          learnerConfirmedCompletedAt:
            post.learnerConfirmedCompletedAt || seed105?.learnerConfirmedCompletedAt || '2026-07-26T21:00:00+07:00',
        };
      }
      if (post.id === 'post-106') {
        const seed106 = seedPostMap.get('post-106');
        return {
          ...post,
          courseId: 'course-4w-ly10-done',
          durationWeeks: 4,
          sessionsPerWeek: 2,
          totalSessions: 8,
          weeklySlots: seed106?.weeklySlots ? structuredClone(seed106.weeklySlots) : post.weeklySlots,
          status: 'closed',
          createdAt: seed106?.createdAt || post.createdAt,
          learningGoal: seed106?.learningGoal || post.learningGoal,
          learnerConfirmedCompletedAt:
            post.learnerConfirmedCompletedAt || seed106?.learnerConfirmedCompletedAt || '2026-11-15T16:30:00+07:00',
        };
      }
      if (needsClassFlowV5 && post.id === 'post-108') {
        const seed108 = seedPostMap.get('post-108');
        return {
          ...post,
          courseId: 'course-toan-luyende',
          durationWeeks: 4,
          sessionsPerWeek: 3,
          totalSessions: 12,
          weeklySlots: seed108?.weeklySlots ? structuredClone(seed108.weeklySlots) : post.weeklySlots,
          learningGoal: seed108?.learningGoal || post.learningGoal,
        };
      }
      return post;
    });
    const seenPostIds = new Set(reconciledPosts.map((p) => p.id));
    for (const postId of ['post-104', 'post-105', 'post-106', 'post-107', 'post-108']) {
      if (!seenPostIds.has(postId) && seedPostMap.has(postId)) {
        reconciledPosts.push(structuredClone(seedPostMap.get(postId)));
        seenPostIds.add(postId);
      }
    }
  }

  let reconciledRequests = state.requests;
  if ((needsClassFlowV2 || needsClassFlowV3) && Array.isArray(state.requests)) {
    const seedDemo02 = canonicalDemoData.requests.find((r) => r.id === 'demo-02');
    const seedDemo03 = canonicalDemoData.requests.find((r) => r.id === 'demo-03');
    reconciledRequests = state.requests.map((req) => {
      if (req.id === 'demo-01' && req.status === 'pending') {
        return {
          ...req,
          classPostId: null,
          goal:
            req.goal === 'Củng cố kiến thức Toán lớp 8'
              ? 'Đăng ký trực tiếp khóa Toán 9 chuyên đề hàm số'
              : req.goal,
        };
      }
      if (req.id === 'demo-02' && seedDemo02) {
        return {
          ...req,
          classPostId: 'post-104',
          goal: req.goal === 'Luyện giao tiếp' ? seedDemo02.goal : req.goal,
          schedule: seedDemo02.schedule,
          sessionsPerWeek: seedDemo02.sessionsPerWeek,
          totalSessions: seedDemo02.totalSessions,
          weeklySlots: structuredClone(seedDemo02.weeklySlots),
        };
      }
      if (req.id === 'demo-03' && seedDemo03) {
        return {
          ...req,
          classPostId: 'post-105',
          goal: req.goal === 'Luyện viết' ? seedDemo03.goal : req.goal,
        };
      }
      return req;
    });
  }

  let reconciledTwoWayReviews = state.twoWayReviews || structuredClone(defaultTwoWayReviews);
  if (needsClassFlowV2) {
    const seenReviewIds = new Set(reconciledTwoWayReviews.map((r) => r.id));
    const missingSeedReviews = defaultTwoWayReviews.filter((r) => !seenReviewIds.has(r.id));
    if (missingSeedReviews.length) {
      reconciledTwoWayReviews = [...reconciledTwoWayReviews, ...structuredClone(missingSeedReviews)];
    }
  }

  // Symmetric tutorOfferings reconciliation
  const existingOfferings = Array.isArray(state.tutorOfferings) ? state.tutorOfferings : [];
  const seenOfferingIds = new Set(existingOfferings.map((o) => o.id));
  const missingOfferings = canonicalTutorOfferings.filter((o) => !seenOfferingIds.has(o.id));
  const reconciledOfferings = existingOfferings.length
    ? [...existingOfferings, ...structuredClone(missingOfferings)]
    : structuredClone(canonicalTutorOfferings);

  // Symmetric tutorRewardPools & charityFundPool reconciliation (Gate 10: upgrade V1.0 -> V2.0 without losing claimed history)
  const defaultRewardPools = createDefaultTutorRewardPools();
  const existingRewardPools = state.tutorRewardPools && typeof state.tutorRewardPools === 'object' ? state.tutorRewardPools : {};
  const reconciledRewardPools = {};
  for (const [poolKey, defaultPool] of Object.entries(defaultRewardPools)) {
    reconciledRewardPools[poolKey] = reconcileRewardPoolV2(existingRewardPools[poolKey], defaultPool);
  }
  for (const [poolKey, poolValue] of Object.entries(existingRewardPools)) {
    if (!reconciledRewardPools[poolKey] && poolValue && typeof poolValue === 'object') {
      reconciledRewardPools[poolKey] = reconcileRewardPoolV2(poolValue, null);
    }
  }
  const defaultCharityPool = createDefaultCharityFundPool();
  const existingCharityPool = state.charityFundPool && typeof state.charityFundPool === 'object' ? state.charityFundPool : null;
  const reconciledCharityFundPool = existingCharityPool
    ? {
        ...defaultCharityPool,
        ...existingCharityPool,
        entries: Array.isArray(existingCharityPool.entries) && existingCharityPool.entries.length
          ? existingCharityPool.entries
          : defaultCharityPool.entries,
      }
    : defaultCharityPool;

  // Saved availability predates newly reconciled history in older demo state.
  // Keep the free portions; occupied time must never remain bookable/rendered as free.
  return applyApprovedDemoCleanup({
    ...state,
    classFlowSeedVersion: CURRENT_CLASS_FLOW_SEED_VERSION,
    profiles: [...profileMap.values()],
    appeals: state.appeals || [],
    nextAppealNumber: state.nextAppealNumber || 1,
    users: [...userMap.values()],
    reviews: [...reviewMap.values()],
    issues: [...issueMap.values()],
    requests: reconciledRequests,
    lessons,
    availability: subtractLessons(state.availability || [], lessons),
    subjects: reconcileSubjectCatalog(state.subjects || structuredClone(defaultSubjects), defaultSubjects),
    locations: state.locations || structuredClone(defaultLocations),
    systemSettings: {
      platformFeePercent: state.systemSettings?.platformFeePercent ?? defaultSystemSettings.platformFeePercent,
      platformFeeBps:
        state.systemSettings?.platformFeeBps ??
        Math.round((state.systemSettings?.platformFeePercent ?? defaultSystemSettings.platformFeePercent) * 100),
      autoSuspendThreshold: state.systemSettings?.autoSuspendThreshold ?? defaultSystemSettings.autoSuspendThreshold,
    },
    auditLogs: state.auditLogs || structuredClone(defaultAuditLogs),
    notifications: state.notifications || structuredClone(defaultNotifications),
    wallets: mergedWallets,
    escrowTransactions: reconciledEscrows,
    // Previously saved DEMO posts waiting for obsolete pre-moderation become visible immediately.
    // Preserve Admin-hidden ('rejected') posts and explicit closed statuses.
    classPosts: reconciledPosts,
    proposals: state.proposals || structuredClone(defaultProposals),
    chatThreads: state.chatThreads || structuredClone(defaultChatThreads),
    messages: state.messages || structuredClone(defaultMessages),
    safetyLogs: state.safetyLogs || structuredClone(defaultSafetyLogs),
    twoWayReviews: reconciledTwoWayReviews,
    // Old pending DEMO records were blocked only by the obsolete Admin-approval UI.
    // They already debited available balance at creation. Migrate status only, never debit twice.
    payoutRequests: (state.payoutRequests || structuredClone(defaultPayoutRequests)).map((p) =>
      p.status === 'pending'
        ? {
            ...p,
            status: 'completed',
            transferMode: 'demo_simulation',
            processedAt: p.processedAt || p.requestedAt,
            adminNote: 'Chuyển đổi luồng rút DEMO tự phục vụ; không có chuyển khoản ngân hàng thật.',
          }
        : p
    ),
    fourWeekCourses: reconciledCourses,
    tutorOfferings: reconciledOfferings,
    tutorRewardPools: reconciledRewardPools,
    charityFundPool: reconciledCharityFundPool,
  });
}
export function restoreDemoState(storage, now = new Date()) {
  const current = read(storage, DOMAIN_STORAGE_KEY);
  if (current?.version === 1 && Array.isArray(current.profiles) && Array.isArray(current.requests)) return reconcileLessonSeed(current, now);
  const state = createDemoState(now);
  // Compatibility inputs below replace fresh arrays; apply their correction after migration.
  delete state.appliedDemoCleanups;
  const profile = read(storage, 'tnm.tutorProfile');
  const workspace = read(storage, 'tnm.tutor.workspace.v3') || (read(storage, 'tnm.tutor.workspace.v2') && migrateWorkspaceV2(read(storage, 'tnm.tutor.workspace.v2'), profile?.sessionMinutes));
  const learner = read(storage, 'tnm.learnerRequests') || [];
  const tutor = workspace?.requests || [...(read(storage, 'tnm.tutorRequests') || []), ...(read(storage, 'tnm.tutor.referenceRequests.v1') || [])];
  const merged = new Map(state.requests.map((r) => [r.id, r]));
  for (const item of learner) merged.set(item.id, normalizeRequest({ ...merged.get(item.id), ...item }, item.learnerId || 'demo-learner'));
  for (const item of tutor) merged.set(item.id, normalizeRequest({ ...merged.get(item.id), ...item, tutorId: item.tutorId || CANONICAL_TUTOR_ID }));
  state.requests = [...merged.values()];
  if (workspace) {
    state.lessons = (workspace.lessons || state.lessons).map((lesson) => ({ ...lesson, tutorId: lesson.tutorId || CANONICAL_TUTOR_ID }));
    state.availability = normalizeRanges(workspace.availability || state.availability);
    state.settings = workspace.settings || state.settings;
  } else {
    const checks = read(storage, 'tnm.tutor.scheduleChecks.v1');
    if (Array.isArray(checks)) {
      const dates = weekDates(0, now); const periods = { morning: [420, 720], afternoon: [720, 1020], evening: [1020, 1320] };
      state.availability = subtractLessons(checks.flatMap((key) => {
        const [period, day] = key.split('-'); const range = periods[period]; const date = dates[Number(day)];
        return range && date ? [{ id: 'daypart-' + key, tutorId: CANONICAL_TUTOR_ID, date: localDateKey(date), start: range[0], end: range[1] }] : [];
      }), state.lessons);
    }
  }
  state.savedByAccount['demo-learner'] = read(storage, 'tnm.savedTutors') || [];
  if (profile) {
    const target = state.profiles.find((t) => t.id === CANONICAL_TUTOR_ID);
    for (const [oldKey, newKey] of Object.entries({ name: 'name', subjects: 'subjects', levels: 'levels', area: 'location', fee: 'price', bio: 'intro' })) {
      if (profile[oldKey] === undefined || JSON.stringify(profile[oldKey]) === JSON.stringify(fixture.legacyTutorProfileDefaults[oldKey])) continue;
      target[newKey] = oldKey === 'subjects' ? String(profile[oldKey]).split(',').map((s) => s.trim()).filter(Boolean) : oldKey === 'fee' ? Number(profile[oldKey]) : profile[oldKey];
    }
    target.areas = [target.location];
    if (!workspace?.settings) state.settings[CANONICAL_TUTOR_ID] = { sessionMinutes: normalizeSessionMinutes(profile.sessionMinutes) };
  }
  return reconcileLessonSeed(state, now);
}
export function requestIsCompleted(state, request) {
  const lessons = state.lessons.filter((l) => l.requestId === request.id && l.status !== 'cancelled');
  return request.status === 'accepted' && (lessons.length ? lessons.every((l) => l.status === 'completed') : request.legacyLessonStatus === 'completed');
}
export function updateLearnerRequest(state, accountId, id, patch) {
  return { ...state, requests: state.requests.map((request) => {
    if (request.id !== id || request.learnerId !== accountId) return request;
    const next = { ...request };
    if (request.status === 'pending' && patch.status === 'cancelled') next.status = 'cancelled';
    if (requestIsCompleted(state, request) && patch.review) { next.review = patch.review; next.rating = patch.rating; }
    return next;
  }) };
}
function attachFourWeekCourseRecord(nextState, { courseId, requestId = null, classPostId = null, entity = {}, createdLessons = [], connectedAt = null }) {
  if (!nextState) return nextState;
  const binding = buildFourWeekBinding(entity, { connectedAt, completedCount: 0, fallbackProposals: createdLessons });
  const createdIdSet = new Set(createdLessons.map((l) => l.id));
  const tutorId = entity.tutorId || CANONICAL_TUTOR_ID;
  const tutorProfile = profileForTutor(nextState, tutorId);
  const updatedRequests = requestId
    ? (nextState.requests || []).map((r) => (r.id === requestId ? { ...r, ...binding } : r))
    : nextState.requests;
  const updatedPosts = classPostId
    ? (nextState.classPosts || []).map((p) => (p.id === classPostId ? { ...p, ...binding } : p))
    : nextState.classPosts;
  const updatedLessonsBase = createdIdSet.size
    ? (nextState.lessons || []).map((l) =>
        createdIdSet.has(l.id)
          ? {
              ...l,
              courseId,
              classPostId: classPostId || l.classPostId || null,
              durationWeeks: binding.durationWeeks,
              sessionsPerWeek: binding.sessionsPerWeek,
              totalSessions: binding.totalSessions,
              weeklySlots: binding.weeklySlots,
            }
          : l
      )
    : nextState.lessons || [];
  const existingCourses = nextState.fourWeekCourses || [];
  const shouldAddCourse = binding.totalSessions > 0 && connectedAt && !existingCourses.some((c) => c.id === courseId);
  const title = entity.subject || entity.title || 'Khóa học 4 tuần';
  const subject = entity.subject || '';
  const grade = entity.grade || entity.levels?.[0] || '';
  const tutorName = entity.tutorName || tutorProfile?.name || '';
  const learnerName = entity.learnerName || entity.learner || '';
  const fee = entity.sessionFee;
  const format = entity.format || entity.formats?.[0] || 'Tại nhà';
  const area = entity.area || entity.districtLabel || entity.location || 'TP.HCM';
  const generatedLessons = shouldAddCourse
    ? generateFourWeekCourseLessons({
        courseId,
        title,
        subject,
        grade,
        tutorId,
        tutorName,
        learnerId: entity.learnerId || null,
        learnerName,
        fee: fee ?? 0,
        connectedAt,
        weeklySlots: binding.weeklySlots,
        completedCount: 0,
        ongoingIndex: null,
        format,
        area,
      }).map((l) => ({
        ...l,
        requestId,
        classPostId,
        sessionFee: fee,
      }))
    : [];

  // Push missing 4-week schedule slots into state.lessons when connected via request acceptance
  let nextLessons = updatedLessonsBase;
  if (shouldAddCourse && generatedLessons.length && !entity.offerId) {
    const existingSlotKeys = new Set(
      updatedLessonsBase
        .filter((l) => l.status !== 'cancelled')
        .map((l) => `${l.tutorId}:${l.date}:${l.start}`)
    );
    const extraLessons = generatedLessons.filter(
      (l) => !existingSlotKeys.has(`${l.tutorId}:${l.date}:${l.start}`)
    );
    if (extraLessons.length) {
      nextLessons = [...updatedLessonsBase, ...extraLessons];
    }
  }

  const nextCourses = shouldAddCourse
    ? [
        ...existingCourses,
        {
          id: courseId,
          requestId,
          classPostId,
          title,
          subject,
          grade,
          tutorId,
          tutorAccountId: accountForTutor(nextState, tutorId),
          tutorName,
          learnerId: entity.learnerId || null,
          learnerName,
          fee: fee ?? entity.fee ?? entity.budgetAmount ?? null,
          format,
          area,
          ...binding,
          lessons: generatedLessons,
        },
      ]
    : existingCourses;
  return {
    ...nextState,
    requests: updatedRequests,
    classPosts: updatedPosts,
    lessons: nextLessons,
    fourWeekCourses: nextCourses,
  };
}
function demoRequestSnapshot(request) {
  return JSON.stringify({ offeringId: request.offeringId, tutorId: request.tutorId, learnerId: request.learnerId,
    fee: request.sessionFee, totalSessions: request.totalSessions, weeklySlots: request.weeklySlots,
    format: request.format });
}
export function decideRequest(state, id, status, tutorId, now = new Date()) {
  const request = state.requests.find((r) => r.id === id && r.tutorId === tutorId);
  if (!request || request.status !== 'pending') return { error: 'Yêu cầu này không còn chờ phản hồi hoặc không thuộc gia sư.' };
  if (status === 'accepted') {
    if (request.funding?.consentStatus === 'approved') return { state };
    const created = Date.parse(request.createdAt);
    const firstStart = Math.min(...(request.proposals || []).map(slot => Date.parse(slot.date + 'T00:00:00+07:00') + slot.start * 60000));
    const nowMs = now.getTime();
    if (!Number.isFinite(created) || !Number.isFinite(firstStart) || !Number.isFinite(nowMs) ||
        nowMs >= Math.min(created + 24 * 3600000, firstStart)) return { error: 'Yêu cầu đã hết hạn hoặc thiếu thời hạn chấp thuận.' };
    const fundingDeadline = Math.min(nowMs + 24 * 3600000, firstStart);
    return { state: { ...state, requests: state.requests.map(item => item.id === id ? { ...item,
      funding: { ...item.funding, consentStatus: 'approved', fundingStatus: 'unfunded',
        consentDeadline: new Date(Math.min(created + 24 * 3600000, firstStart)).toISOString(),
        fundingRequestedAt: now.toISOString(), fundingDeadline: new Date(fundingDeadline).toISOString(),
        contractSnapshot: demoRequestSnapshot(item) } } : item) } };
  }
  if (status !== 'rejected') return { error: 'Trạng thái không hợp lệ.' };
  let next = state;
  if (request.funding?.fundingStatus === 'reserved') {
    next = refundEscrowLesson(state, request.funding.escrowId, undefined, 'Yêu cầu bị từ chối');
    if (next === state) return { error: 'Chưa thể hoàn khoản giữ học phí.' };
  }
  return { state: { ...next, requests: next.requests.map(r => r.id === id ? { ...r, status,
    ...(r.funding?.fundingStatus === 'reserved' ? { funding: { ...r.funding, fundingStatus: 'refunded' } } : {}) } : r) } };
}
export const respondMatchRequest = decideRequest;
export const canCompleteLesson = (lesson) => ['confirmed', 'upcoming', 'ongoing'].includes(lesson?.status);
export function completeDomainLesson(state, tutorId, id) {
  const lesson = state.lessons.find(l => l.id === id && l.tutorId === tutorId && canCompleteLesson(l));
  if (!lesson) return state;
  const actorId = accountForTutor(state, tutorId);
  const actor = state.users.find(user => user.id === actorId && user.role === 'tutor');
  if (!actor) return state;
  return confirmSessionCompletion(state, actor, id).state || state;
}

export function approveTutor(state, tutorId) {
  if (!state?.profiles || !tutorId) return state;
  const target = state.profiles.find((p) => p.id === tutorId);
  if (!target) return state;

  const nowIso = new Date().toISOString();
  const updatedProfile = {
    ...target,
    moderationStatus: 'approved',
    status: 'approved',
    rejectionReason: null,
    approvedAt: target.approvedAt || nowIso,
    verified: hasUploadedStudentCard(target) || Boolean(target.verified),
  };

  const accountId = target.accountId || target.id;
  const updatedUsers = state.users
    ? state.users.map((u) => {
        if (u.id !== accountId && u.id !== tutorId) return u;
        return {
          ...u,
          status: 'active',
          suspendedAt: null,
          suspendReason: null,
        };
      })
    : state.users;

  return {
    ...state,
    profiles: state.profiles.map((p) => (p.id === tutorId ? updatedProfile : p)),
    ...(updatedUsers ? { users: updatedUsers } : {}),
  };
}

export function rejectTutor(state, tutorId, reason) {
  if (!state?.profiles || !tutorId) return state;
  const target = state.profiles.find((p) => p.id === tutorId);
  if (!target) return state;

  const rejectionReason = (reason && String(reason).trim()) || 'Hồ sơ chưa đạt yêu cầu';
  const updatedProfile = {
    ...target,
    moderationStatus: 'rejected',
    status: 'rejected',
    rejectionReason,
    rejectedAt: new Date().toISOString(),
  };

  return {
    ...state,
    profiles: state.profiles.map((p) => (p.id === tutorId ? updatedProfile : p)),
  };
}

export function setTutorSuspension(state, tutorId, isSuspended, reason) {
  if (!state?.profiles || !tutorId) return state;
  const target = state.profiles.find((p) => p.id === tutorId);
  if (!target) return state;

  const nowIso = new Date().toISOString();
  const nextModerationStatus = isSuspended
    ? 'suspended'
    : (target.previousModerationStatus || 'approved');
  const nextStatus = nextModerationStatus;

  const updatedProfile = {
    ...target,
    moderationStatus: nextModerationStatus,
    status: nextStatus,
    ...(isSuspended
      ? {
          previousModerationStatus: target.moderationStatus !== 'suspended'
            ? target.moderationStatus
            : (target.previousModerationStatus || 'approved'),
          suspendedAt: nowIso,
          suspendReason: reason?.trim() || target.suspendReason || null,
        }
      : {
          suspendedAt: null,
          suspendReason: null,
        }),
  };

  const accountId = target.accountId || target.id;
  const updatedUsers = state.users
    ? state.users.map((u) => {
        if (u.id !== accountId && u.id !== tutorId) return u;
        return {
          ...u,
          status: isSuspended ? 'suspended' : 'active',
          suspendedAt: isSuspended ? (u.suspendedAt || nowIso) : null,
          suspendReason: isSuspended ? reason?.trim() || u.suspendReason || null : null,
        };
      })
    : state.users;

  return {
    ...state,
    profiles: state.profiles.map((p) => (p.id === tutorId ? updatedProfile : p)),
    ...(updatedUsers ? { users: updatedUsers } : {}),
  };
}

export function setUserSuspension(state, userId, isSuspended, reason) {
  if (!userId) return state;
  const nowIso = new Date().toISOString();

  const updatedUsers = (state.users || []).map((u) => {
    if (u.id !== userId) return u;
    return {
      ...u,
      status: isSuspended ? 'suspended' : 'active',
      suspendedAt: isSuspended ? (u.suspendedAt || nowIso) : null,
      suspendReason: isSuspended ? reason?.trim() || u.suspendReason || null : null,
    };
  });

  const updatedProfiles = (state.profiles || []).map((p) => {
    if (p.accountId !== userId && p.id !== userId) return p;
    if (isSuspended) {
      return {
        ...p,
        moderationStatus: 'suspended',
        status: 'suspended',
        previousModerationStatus: p.moderationStatus !== 'suspended'
          ? p.moderationStatus
          : (p.previousModerationStatus || 'approved'),
        suspendedAt: nowIso,
      };
    }
    return {
      ...p,
      moderationStatus: p.previousModerationStatus || 'approved',
      status: p.previousModerationStatus || 'approved',
      suspendedAt: null,
      suspendReason: null,
    };
  });

  return {
    ...state,
    users: updatedUsers,
    profiles: updatedProfiles,
  };
}

export function moderateReview(state, reviewId, decision) {
  if (!state?.reviews || !reviewId) return state;
  const target = state.reviews.find((r) => r.id === reviewId);
  if (!target) return state;

  const isApproved = decision === 'approved';
  const nextModerationStatus = isApproved ? 'approved' : (decision === 'rejected' ? 'rejected' : 'hidden');
  const nextVisibility = isApproved ? 'public' : 'hidden';
  const nextStatus = nextModerationStatus;

  const updatedReview = {
    ...target,
    moderationStatus: nextModerationStatus,
    status: nextStatus,
    visibility: nextVisibility,
    moderatedAt: new Date().toISOString(),
  };

  return {
    ...state,
    reviews: state.reviews.map((r) => (r.id === reviewId ? updatedReview : r)),
  };
}

export function updateIssueStatus(state, issueId, status, resolutionNote) {
  if (!state?.issues || !issueId) return state;
  const target = state.issues.find((i) => i.id === issueId);
  if (!target) return state;

  const nowIso = new Date().toISOString();
  const isResolved = status === 'resolved';

  const updatedIssue = {
    ...target,
    status,
    ...(resolutionNote !== undefined ? { resolutionNote: String(resolutionNote).trim() } : {}),
    resolvedAt: isResolved ? (target.resolvedAt || nowIso) : null,
    updatedAt: nowIso,
    ...(isResolved && !target.resolvedBy ? { resolvedBy: 'Quản trị viên' } : {}),
  };

  return {
    ...state,
    issues: state.issues.map((i) => (i.id === issueId ? updatedIssue : i)),
  };
}

export function warnUserIssue(state, issueId, warningReason) {
  if (!state?.issues || !issueId) return state;
  const targetIssue = state.issues.find((i) => i.id === issueId);
  if (!targetIssue) return state;

  const nowIso = new Date().toISOString();
  const reasonText = String(warningReason || '').trim() || 'Vi phạm chính sách thỏa thuận buổi học';

  // Find target user
  const targetUserId = targetIssue.targetUser?.id || targetIssue.targetUserId || targetIssue.relatedTutorId || targetIssue.tutorId;
  const users = state.users || [];
  const profiles = state.profiles || [];

  const existingUser = users.find((u) => u.id === targetUserId || (u.tutorProfileId && u.tutorProfileId === targetUserId));

  let updatedUsers = users;
  let updatedProfiles = profiles;

  if (existingUser) {
    const currentWarnings = existingUser.warnings || [];
    const newWarning = {
      id: `warn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      issueId,
      reason: reasonText,
      warnedAt: nowIso,
      warnedBy: 'Quản trị viên',
    };
    const nextWarningCount = (existingUser.warningCount || currentWarnings.length || 0) + 1;
    // Rule: quá 3 lần sẽ bị khóa (tức lần vi phạm thứ 4 trở đi: nextWarningCount > 3)
    const shouldSuspend = nextWarningCount > (state.systemSettings?.autoSuspendThreshold ?? 3);

    const updatedUser = {
      ...existingUser,
      warningCount: nextWarningCount,
      warnings: [...currentWarnings, newWarning],
      ...(shouldSuspend
        ? {
            status: 'suspended',
            suspendedReason: 'Tài khoản của bạn đã bị tạm khóa bởi Quản trị viên do vượt quá 3 lần bị cảnh cáo tranh chấp.',
            suspendedAt: nowIso,
          }
        : {}),
    };

    updatedUsers = users.map((u) => (u.id === existingUser.id ? updatedUser : u));

    if (shouldSuspend && (existingUser.role === 'tutor' || existingUser.tutorProfileId)) {
      const profileId = existingUser.tutorProfileId || existingUser.id;
      updatedProfiles = profiles.map((p) =>
        p.id === profileId
          ? {
              ...p,
              moderationStatus: 'suspended',
              status: 'suspended',
              suspendedReason: updatedUser.suspendedReason,
              suspendedAt: nowIso,
            }
          : p
      );
    }
  }

  const updatedIssue = {
    ...targetIssue,
    status: 'resolved',
    resolutionAction: 'warning_issued',
    resolutionNote: reasonText,
    resolvedAt: nowIso,
    updatedAt: nowIso,
    resolvedBy: 'Quản trị viên',
    warnedUserId: existingUser?.id || targetUserId,
  };

  return {
    ...state,
    users: updatedUsers,
    profiles: updatedProfiles,
    issues: state.issues.map((i) => (i.id === issueId ? updatedIssue : i)),
  };
}

export function dismissIssue(state, issueId, rejectionReason) {
  if (!state?.issues || !issueId) return state;
  const targetIssue = state.issues.find((i) => i.id === issueId);
  if (!targetIssue) return state;

  const nowIso = new Date().toISOString();
  const reasonText = String(rejectionReason || '').trim() || 'Chưa đủ chứng cứ xác thực khiếu nại';

  const updatedIssue = {
    ...targetIssue,
    status: 'dismissed',
    resolutionAction: 'dismissed_unverified',
    resolutionNote: reasonText,
    reporterNotice: reasonText,
    resolvedAt: nowIso,
    dismissedAt: nowIso,
    updatedAt: nowIso,
    resolvedBy: 'Quản trị viên',
  };

  return {
    ...state,
    issues: state.issues.map((i) => (i.id === issueId ? updatedIssue : i)),
  };
}

// ===========================================================================
// OMNICHANNEL DOMAIN REDUCERS
// ===========================================================================

// Catalog: Subjects
export function addDomainSubject(state, subjectData) {
  if (!state || !subjectData?.name?.trim()) return state;
  const name = subjectData.name.trim();
  const id = subjectData.id || `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const newSubject = {
    id,
    name,
    category: subjectData.category?.trim() || 'Khác',
    isActive: subjectData.isActive ?? true,
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    subjects: [...(state.subjects || []), newSubject],
  };
}

export function updateDomainSubject(state, subjectId, patch) {
  if (!state?.subjects || !subjectId) return state;
  return {
    ...state,
    subjects: state.subjects.map((sub) => (sub.id === subjectId ? { ...sub, ...patch } : sub)),
  };
}

export function toggleDomainSubjectStatus(state, subjectId) {
  if (!state?.subjects || !subjectId) return state;
  return {
    ...state,
    subjects: state.subjects.map((sub) => (sub.id === subjectId ? { ...sub, isActive: !sub.isActive } : sub)),
  };
}

// Catalog: Locations
export function addDomainLocation(state, locationData) {
  if (!state || !locationData?.name?.trim()) return state;
  const name = locationData.name.trim();
  const id = locationData.id || `loc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const newLocation = {
    id,
    name,
    city: locationData.city?.trim() || 'TP. Hồ Chí Minh',
    district: locationData.district?.trim() || name,
    isActive: locationData.isActive ?? true,
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    locations: [...(state.locations || []), newLocation],
  };
}

export function updateDomainLocation(state, locationId, patch) {
  if (!state?.locations || !locationId) return state;
  return {
    ...state,
    locations: state.locations.map((loc) => (loc.id === locationId ? { ...loc, ...patch } : loc)),
  };
}

export function toggleDomainLocationStatus(state, locationId) {
  if (!state?.locations || !locationId) return state;
  return {
    ...state,
    locations: state.locations.map((loc) => (loc.id === locationId ? { ...loc, isActive: !loc.isActive } : loc)),
  };
}

// System Settings & Audit Logs
export function updateDomainSystemSettings(state, patch) {
  if (!state || !patch) return state;
  const hasPercent = patch.platformFeePercent !== undefined;
  const hasBps = patch.platformFeeBps !== undefined;
  if (hasPercent && !Number.isFinite(patch.platformFeePercent)) return state;
  if (hasBps && !Number.isFinite(patch.platformFeeBps)) return state;

  const platformFeePercent = hasPercent
    ? patch.platformFeePercent
    : hasBps
      ? patch.platformFeeBps / 100
      : (state.systemSettings?.platformFeePercent ?? 10);
  const platformFeeBps = hasPercent
    ? Math.round(platformFeePercent * 100)
    : hasBps
      ? Math.round(patch.platformFeeBps)
      : (state.systemSettings?.platformFeeBps ?? Math.round(platformFeePercent * 100));

  const settings = {
    platformFeePercent,
    platformFeeBps,
    autoSuspendThreshold: patch.autoSuspendThreshold ?? state.systemSettings?.autoSuspendThreshold ?? 3,
  };
  if (
    !Number.isFinite(settings.platformFeePercent) ||
    settings.platformFeePercent < 0 ||
    settings.platformFeePercent > 50 ||
    !Number.isFinite(settings.platformFeeBps) ||
    settings.platformFeeBps < 0 ||
    settings.platformFeeBps > 5000 ||
    !Number.isInteger(settings.autoSuspendThreshold) ||
    settings.autoSuspendThreshold < 1 ||
    settings.autoSuspendThreshold > 10
  ) {
    return state;
  }
  return { ...state, systemSettings: settings };
}

export function recordAuditLog(state, logData) {
  if (!state || !logData) return state;
  const newLog = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    actorId: logData.actorId || 'system',
    actorName: logData.actorName || 'Hệ thống',
    role: logData.role || 'admin',
    action: logData.action || 'GENERAL_ACTION',
    targetType: logData.targetType || 'unknown',
    targetId: logData.targetId || null,
    details: logData.details || '',
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    auditLogs: [newLog, ...(state.auditLogs || [])],
  };
}

// Notifications
export function addDomainNotification(state, notifData) {
  if (!state || !notifData?.recipientId) return state;
  const newNotif = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    recipientId: notifData.recipientId,
    type: notifData.type || 'info',
    title: notifData.title || 'Thông báo',
    message: notifData.message || '',
    link: notifData.link || null,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    notifications: [newNotif, ...(state.notifications || [])],
  };
}

export function markNotificationRead(state, notifId) {
  if (!state?.notifications || !notifId) return state;
  return {
    ...state,
    notifications: state.notifications.map((n) => (n.id === notifId ? { ...n, isRead: true } : n)),
  };
}

export function markAllNotificationsRead(state, recipientId) {
  if (!state?.notifications) return state;
  return {
    ...state,
    notifications: state.notifications.map((n) => (!recipientId || n.recipientId === recipientId ? { ...n, isRead: true } : n)),
  };
}

// Wallets & Escrow
export function depositToWallet(state, accountId, amount, paymentMethod = 'vietqr') {
  if (!state || !accountId || !Number.isSafeInteger(Number(amount)) || Number(amount) <= 0) return state;
  const currentWallets = state.wallets || {};
  const currentWallet = currentWallets[accountId] || { accountId, availableBalance: 0, escrowBalance: 0, ledger: [] };
  const tx = {
    id: `tx-dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: `deposit_${paymentMethod}`,
    amount: Number(amount),
    description: `Nạp tiền vào ví qua ${paymentMethod.toUpperCase()}`,
    status: 'completed',
    createdAt: new Date().toISOString(),
  };
  const updatedWallet = {
    ...currentWallet,
    availableBalance: (currentWallet.availableBalance || 0) + Number(amount),
    ledger: [tx, ...(currentWallet.ledger || [])],
  };
  return {
    ...state,
    wallets: {
      ...currentWallets,
      [accountId]: updatedWallet,
    },
  };
}

export function holdEscrowDeposit(state, { learnerId, tutorId, amount, classPostId, lessonId, lessonIds, subject, sessionCount, feePerSession }) {
  if (!state || !learnerId || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return { error: 'Dữ liệu cọc không hợp lệ.' };
  if (lessonIds !== undefined) {
    const ids = Array.isArray(lessonIds) ? lessonIds : [];
    const lessons = ids.map(id => (state.lessons || []).find(lesson => lesson.id === id));
    if (!Number.isInteger(sessionCount) || sessionCount < 1 || ids.length !== sessionCount ||
        new Set(ids).size !== ids.length || !Number.isSafeInteger(feePerSession) || feePerSession <= 0 ||
        Number(amount) !== sessionCount * feePerSession || lessons.some(lesson => !lesson ||
          lesson.learnerId !== learnerId || accountForTutor(state, lesson.tutorId) !== accountForTutor(state, tutorId) ||
          lesson.sessionFee !== feePerSession || lesson.totalSessions !== sessionCount ||
          !lesson.courseId || lesson.courseId !== lessons[0]?.courseId ||
          (classPostId && lesson.classPostId !== classPostId)) ||
        (state.escrowTransactions || []).some(escrow => escrow.status === 'held' &&
          ids.some(id => escrow.lessonId === id || escrow.lessonIds?.includes(id)))) {
      return { error: 'Không đủ thông tin lớp và học phí để giữ ký quỹ.' };
    }
  }
  const currentWallets = state.wallets || {};
  const learnerWallet = currentWallets[learnerId] || { accountId: learnerId, availableBalance: 0, escrowBalance: 0, ledger: [] };
  if ((learnerWallet.availableBalance || 0) < amount) {
    return { error: 'Số dư khả dụng trong ví không đủ. Vui lòng nạp thêm tiền qua VietQR.' };
  }
  const escrowId = `escrow-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const tx = {
    id: `tx-esc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'escrow_hold',
    amount: -Number(amount),
    description: `Tạm giữ cọc Escrow cho ${subject || 'buổi học'}`,
    refId: escrowId,
    status: 'held',
    createdAt: nowIso,
  };
  const updatedLearnerWallet = {
    ...learnerWallet,
    availableBalance: learnerWallet.availableBalance - Number(amount),
    escrowBalance: (learnerWallet.escrowBalance || 0) + Number(amount),
    ledger: [tx, ...(learnerWallet.ledger || [])],
  };
  const newEscrow = {
    id: escrowId,
    classPostId: classPostId || null,
    lessonId: lessonId || null,
    ...(lessonIds ? { lessonIds: [...lessonIds] } : {}),
    learnerId,
    tutorId,
    subject: subject || 'Buổi học',
    amount: Number(amount),
    sessionCount: sessionCount || 1,
    feePerSession: feePerSession || Number(amount),
    platformFeePercent: state.systemSettings?.platformFeePercent ?? null,
    status: 'held',
    heldAt: nowIso,
    disbursedAt: null,
    refundedAt: null,
  };
  return {
    state: {
      ...state,
      wallets: {
        ...currentWallets,
        [learnerId]: updatedLearnerWallet,
      },
      escrowTransactions: [newEscrow, ...(state.escrowTransactions || [])],
    },
    escrowId,
  };
}

// Closeout is intentionally conservative for old Demo records: a legacy hold
// without a complete class binding, dated materials and fee snapshot cannot
// establish the conditions for release.
export function disburseEscrowLesson(state, escrowId, now = new Date()) {
  const escrow = (state.escrowTransactions || []).find(item => item.id === escrowId && item.status === 'held');
  const nowMs = now instanceof Date ? now.getTime() : NaN;
  if (!escrow || !Number.isFinite(nowMs) || !Number.isInteger(escrow.sessionCount) || escrow.sessionCount < 1 ||
      !Array.isArray(escrow.lessonIds) || escrow.lessonIds.length !== escrow.sessionCount ||
      new Set(escrow.lessonIds).size !== escrow.sessionCount || !Number.isSafeInteger(escrow.feePerSession) ||
      escrow.feePerSession <= 0 || escrow.amount !== escrow.feePerSession * escrow.sessionCount ||
      !Number.isFinite(escrow.platformFeePercent) || escrow.platformFeePercent < 0 || escrow.platformFeePercent > 100 ||
      (escrow.settlements || []).length || (state.wallets?.[escrow.learnerId]?.escrowBalance || 0) < escrow.amount ||
      !(state.wallets?.[escrow.learnerId]?.ledger || []).some(tx => tx.type === 'escrow_hold' && tx.refId === escrowId && tx.amount === -escrow.amount)) return state;

  const lessons = escrow.lessonIds.map(id => (state.lessons || []).find(item => item.id === id));
  if (lessons.some(item => !item)) return state;
  lessons.sort((a, b) => a.sessionIndex - b.sessionIndex);
  const courseId = lessons[0].courseId;
  if (!courseId || (state.lessons || []).filter(item => item.courseId === courseId).length !== escrow.sessionCount ||
      !Number.isFinite(Date.parse(escrow.heldAt)) || lessons.some((lesson, index) => {
    const window = learnerCompletionWindow(state, lesson);
    const confirmation = Date.parse(lesson.learnerConfirmedCompletedAt);
    const start = Date.parse(lesson.date + 'T00:00:00+07:00') + lesson.start * 60000;
    const materials = lesson.materials || [];
    const nextStart = index + 1 < lessons.length
      ? Date.parse(lessons[index + 1].date + 'T00:00:00+07:00') + lessons[index + 1].start * 60000
      : window?.opensAt + 24 * 3600000;
    return lesson.courseId !== courseId || lesson.sessionIndex !== index + 1 || lesson.totalSessions !== escrow.sessionCount ||
      lesson.learnerId !== escrow.learnerId || accountForTutor(state, lesson.tutorId) !== accountForTutor(state, escrow.tutorId) ||
      lesson.sessionFee !== escrow.feePerSession || lesson.status !== 'completed' || !lesson.learnerConfirmed ||
      !window || !Number.isFinite(start) || Date.parse(escrow.heldAt) >= start || !Number.isFinite(nextStart) || nowMs < nextStart ||
      !Number.isFinite(confirmation) || confirmation < window.opensAt || confirmation >= window.deadline ||
      !materials.some(file => file.kind === 'main' && validLocalFile(file) &&
        file.uploadedBy === accountForTutor(state, escrow.tutorId) && Date.parse(file.readyAt) < start) ||
      materials.some(file => !['main', 'supplement'].includes(file.kind) || !validLocalFile(file) ||
        file.uploadedBy !== accountForTutor(state, escrow.tutorId) || !Number.isFinite(Date.parse(file.readyAt)) ||
        Date.parse(file.readyAt) >= (file.kind === 'main' ? start : nextStart));
  })) return state;

  // Disputes are linked through the issue in the Demo store. Unknown or open
  // disputes fail closed instead of inventing a resolution or penalty.
  const issues = (state.issues || []).filter(issue => issue.relatedClassPostId === escrow.classPostId && escrow.classPostId ||
    issue.classPostId === escrow.classPostId && escrow.classPostId ||
    escrow.lessonIds.includes(issue.lessonId) || escrow.lessonIds.includes(issue.relatedLessonId));
  if (issues.length || (state.appeals || []).some(appeal => issues.some(issue => issue.id === appeal.issueId))) return state;

  if (!escrow.classCloseoutAt) {
    const stamp = now.toISOString();
    return { ...state, escrowTransactions: state.escrowTransactions.map(item =>
      item.id === escrowId ? { ...item, classCloseoutAt: stamp } : item),
      fourWeekCourses: (state.fourWeekCourses || []).map(course =>
        course.id === courseId && !course.classCloseoutAt ? { ...course, classCloseoutAt: stamp } : course) };
  }
  const closeout = Date.parse(escrow.classCloseoutAt);
  if (!Number.isFinite(closeout) || nowMs < closeout + 24 * 3600000) return state;
  return settleEscrow(state, escrowId, { now });
}

// Reserve and schedule are separate Demo transitions. Neither treats Tutor
// consent as a booking; all financial mutations remain in the local store.
export function fundDemoDirectRequest(state, actor, requestId, now = new Date()) {
  const request = (state.requests || []).find(item => item.id === requestId && item.learnerId === actor?.id);
  if (!request || actor?.role !== 'learner' || actor.status === 'suspended' || actor.appealOnly) return { error: 'Không thể giữ học phí cho yêu cầu này.' };
  if (['reserved', 'bound'].includes(request.funding?.fundingStatus)) return { ok: true, state, escrowId: request.funding.escrowId };
  const deadline = Date.parse(request.funding?.fundingDeadline);
  if (request.status !== 'pending' || request.funding?.consentStatus !== 'approved' ||
      !Number.isFinite(deadline) || !Number.isFinite(now.getTime()) || now.getTime() >= deadline ||
      !request.funding.contractSnapshot || request.funding.contractSnapshot !== demoRequestSnapshot(request)) return { error: 'Chưa có chấp thuận hoặc thời hạn giữ học phí hợp lệ.' };
  const offering = (state.tutorOfferings || []).find(item => item.id === request.offeringId && item.tutorId === request.tutorId);
  const offeredSlots = (offering?.weeklySlots || []).map(slot => normalizeSlotEntry(slot));
  if (!offering || offering.published === false || (offering.moderationStatus || 'approved') !== 'approved' ||
      Number(offering.price) !== request.sessionFee || !(request.weeklySlots || []).every(slot =>
        offeredSlots.some(offered => offered.dayOfWeek === slot.dayOfWeek && offered.start === slot.start && offered.end === slot.end))) {
    return { error: 'Điều kiện lớp đã thay đổi. Vui lòng tạo yêu cầu mới.' };
  }
  const count = request.weeklySlots?.length * 4;
  const fee = request.sessionFee;
  if (!request.offeringId || !Number.isSafeInteger(count) || count < 4 || request.totalSessions !== count ||
      !Number.isSafeInteger(fee) || fee <= 0 || !Number.isSafeInteger(fee * count)) return { error: 'Chưa đủ thông tin học phí và lịch của lớp.' };
  const held = holdEscrowDeposit(state, { learnerId: actor.id, tutorId: request.tutorId, amount: fee * count,
    subject: request.subject, sessionCount: count, feePerSession: fee });
  if (!held.state) return held;
  const funding = { ...request.funding, fundingStatus: 'reserved', escrowId: held.escrowId,
    reservedAt: now.toISOString(), batchReadyAt: new Date(now.getTime() + 1000).toISOString() };
  return { ok: true, escrowId: held.escrowId, state: { ...held.state,
    requests: held.state.requests.map(item => item.id === requestId ? { ...item, funding } : item),
    escrowTransactions: held.state.escrowTransactions.map(item => item.id === held.escrowId ? { ...item, requestId } : item) } };
}

export function processDemoSchedulingBatches(state, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : NaN;
  if (!Number.isFinite(nowMs)) return state;
  return (state.requests || []).filter(request => request.status === 'pending' && request.funding?.fundingStatus === 'reserved' &&
      Number.isFinite(Date.parse(request.funding.batchReadyAt)) && Date.parse(request.funding.batchReadyAt) <= nowMs)
    .reduce((current, pending) => {
      const request = current.requests.find(item => item.id === pending.id);
      const escrow = current.escrowTransactions.find(item => item.id === request.funding.escrowId && item.requestId === request.id && item.status === 'held');
      const slots = request.weeklySlots || [], count = slots.length * 4, fee = request.sessionFee;
      const expired = !Number.isFinite(Date.parse(request.funding.fundingDeadline)) || nowMs >= Date.parse(request.funding.fundingDeadline);
      const changed = !request.funding.contractSnapshot || request.funding.contractSnapshot !== demoRequestSnapshot(request);
      if (escrow && (expired || changed)) {
        const refunded = refundEscrowLesson(current, escrow.id, escrow.amount, expired ? 'Yêu cầu hết hạn' : 'Điều kiện lớp đã thay đổi');
        if (refunded === current) return current;
        return { ...refunded, requests: refunded.requests.map(item => item.id === request.id ? { ...item,
          status: expired ? 'expired' : 'schedule_conflict', funding: { ...item.funding, fundingStatus: 'refunded' } } : item) };
      }
      // Competing candidates require the optimizer; this Demo reducer must not
      // greedily select one or treat missing travel calculations as feasible.
      if (current.requests.filter(item => item.tutorId === request.tutorId && item.status === 'pending' && item.funding?.fundingStatus === 'reserved').length !== 1 ||
          !/online|trực tuyến/i.test(request.format || '')) return current;
      if (!escrow || !count || request.totalSessions !== count || escrow.sessionCount !== count ||
          escrow.learnerId !== request.learnerId || escrow.tutorId !== request.tutorId ||
          escrow.amount !== count * fee || escrow.feePerSession !== fee || (escrow.settlements || []).length ||
          !(current.wallets?.[request.learnerId]?.ledger || []).some(tx => tx.type === 'escrow_hold' && tx.refId === escrow.id && tx.amount === -escrow.amount)) return current;
      const today = new Date(nowMs + 7 * 3600000).toISOString().slice(0, 10);
      const day = new Date(today + 'T00:00:00Z').getUTCDay();
      const sessions = [];
      for (const slot of slots) {
        if (!Number.isInteger(slot.dayOfWeek) || slot.dayOfWeek < 0 || slot.dayOfWeek > 6 || !Number.isInteger(slot.start) ||
            !Number.isInteger(slot.end) || slot.start < 0 || slot.end > 1440 || slot.start >= slot.end) return current;
        let date = addDaysToDateKey(today, (slot.dayOfWeek - day + 7) % 7);
        if (Date.parse(date + 'T00:00:00+07:00') + slot.start * 60000 <= nowMs) date = addDaysToDateKey(date, 7);
        for (let week = 0; week < 4; week++) sessions.push({ date: addDaysToDateKey(date, week * 7), start: slot.start, end: slot.end });
      }
      sessions.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
      const overlaps = (a, b) => a.date === b.date && a.start < b.end && b.start < a.end;
      // Even online lessons can require travel when the participant changes
      // location. Without verified routing, any same-day commitment is unknown.
      if (sessions.some(lesson => current.lessons.some(item => item.status !== 'cancelled' && item.date === lesson.date &&
        (item.learnerId === request.learnerId || accountForTutor(current, item.tutorId) === accountForTutor(current, request.tutorId))))) return current;
      const conflicted = sessions.some((lesson, index) => sessions.slice(0, index).some(item => overlaps(item, lesson)) ||
        current.lessons.some(item => item.status !== 'cancelled' &&
          (item.learnerId === request.learnerId || accountForTutor(current, item.tutorId) === accountForTutor(current, request.tutorId)) && overlaps(item, lesson)));
      // An overlapping first candidate may still have a later feasible start.
      // Leave it pending until a solver can establish the final outcome.
      if (conflicted) return current;
      const courseId = 'course-' + request.id;
      if ((current.fourWeekCourses || []).some(course => course.id === courseId)) return current;
      const lessons = sessions.map((slot, index) => ({ ...slot, id: courseId + '-lesson-' + (index + 1),
        courseId, requestId: request.id, tutorId: request.tutorId, learnerId: request.learnerId, learner: request.learner,
        subject: request.subject, sessionFee: fee, sessionIndex: index + 1, totalSessions: count,
        durationWeeks: 4, sessionsPerWeek: slots.length, weeklySlots: structuredClone(slots),
        format: request.format, place: request.area, status: 'confirmed', escrowId: escrow.id }));
      const course = { id: courseId, requestId: request.id, tutorId: request.tutorId, learnerId: request.learnerId,
        weeklySlots: structuredClone(slots), totalSessions: count, durationWeeks: 4, sessionsPerWeek: slots.length,
        completedSessions: 0, courseStatus: 'upcoming', lessons: structuredClone(lessons) };
      return { ...current, lessons: [...current.lessons, ...lessons],
        availability: subtractLessons(current.availability, lessons), fourWeekCourses: [...(current.fourWeekCourses || []), course],
        requests: current.requests.map(item => item.id === request.id ? { ...item, status: 'accepted', courseId,
          funding: { ...item.funding, fundingStatus: 'bound' } } : item),
        escrowTransactions: current.escrowTransactions.map(item => item.id === escrow.id ? { ...item, lessonIds: lessons.map(lesson => lesson.id) } : item) };
    }, state);
}

export function refundEscrowLesson(state, escrowId, refundAmount, reason) {
  const escrow = state.escrowTransactions.find(e => e.id === escrowId && e.status === 'held');
  if (!escrow || !Number.isFinite(escrow.amount) || escrow.amount <= 0) return state;
  const amount = refundAmount == null ? escrow.amount : Number(refundAmount);
  if (!Number.isFinite(amount) || amount < 0 || amount > escrow.amount) return state;
  return settleEscrow(state, escrowId, { refundRatio: amount / escrow.amount, reason });
}

// Self-service DEMO withdrawal. The record never represents a bank transfer.
// It may use ONLY availableBalance; held escrow is never withdrawable.
export function requestWalletWithdrawal(state, { accountId, ownerName, amount, bankName, accountNumber, accountHolder } = {}) {
  const value = Number(amount);
  if (!state || !accountId || !Number.isSafeInteger(value) || value <= 0) {
    return { error: 'Số tiền rút phải là số nguyên VNĐ lớn hơn 0.' };
  }
  if (!String(bankName || '').trim() || !/^\d{6,20}$/.test(String(accountNumber || '').trim()) ||
      !String(accountHolder || '').trim()) {
    return { error: 'Vui lòng nhập đủ tên ngân hàng, số tài khoản 6–20 chữ số và tên chủ tài khoản.' };
  }
  const wallets = state.wallets || {};
  const wallet = wallets[accountId] || { accountId, availableBalance: 0, escrowBalance: 0, ledger: [] };
  if (value > (wallet.availableBalance || 0)) {
    return { error: 'Số dư khả dụng không đủ; tiền đang ký quỹ không thể rút.' };
  }
  const nowIso = new Date().toISOString();
  const payoutId = `payout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tx = {
    id: `tx-withdraw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: 'wallet_withdrawal',
    amount: -value,
    description: `Rút ví DEMO về STK ••••${String(accountNumber).slice(-4)} (${bankName}) — không chuyển tiền thật`,
    refId: payoutId,
    status: 'completed',
    createdAt: nowIso,
  };
  const request = {
    id: payoutId,
    accountId,
    tutorId: accountId, // Legacy history compatibility only; permits learner accounts too.
    tutorName: ownerName || 'Người dùng',
    bankName: String(bankName).trim(),
    accountNumber: String(accountNumber).trim(),
    accountHolder: String(accountHolder).trim(),
    amount: value,
    status: 'completed',
    transferMode: 'demo_simulation',
    requestedAt: nowIso,
    processedAt: nowIso,
    adminNote: '',
  };
  return {
    payoutId,
    state: {
      ...state,
      wallets: {
        ...wallets,
        [accountId]: { ...wallet, availableBalance: wallet.availableBalance - value,
          bankAccount: { bankName: request.bankName, accountNumber: request.accountNumber, accountHolder: request.accountHolder },
          ledger: [tx, ...(wallet.ledger || [])] },
      },
      payoutRequests: [request, ...(state.payoutRequests || [])],
    },
  };
}

export function requestTutorPayout(state, { tutorId, tutorName, ...values }) {
  return requestWalletWithdrawal(state, { accountId: tutorId, ownerName: tutorName, ...values });
}

// Compatibility with legacy pending *DEMO* records only. Not called by the UI;
// no new payout is created with pending status or Admin approval.
export function processPayoutRequest(state, payoutId, decision, adminNote = '') {
  if (!state?.payoutRequests || !payoutId || !['approved', 'rejected'].includes(decision)) return state;
  const target = state.payoutRequests.find(p => p.id === payoutId && p.status === 'pending');
  if (!target) return state;
  const accountId = target.accountId || target.tutorId;
  const nowIso = new Date().toISOString();
  let wallets = state.wallets || {};
  if (decision === 'rejected') {
    const wallet = wallets[accountId] || { accountId, availableBalance: 0, escrowBalance: 0, ledger: [] };
    wallets = { ...wallets, [accountId]: {
      ...wallet, availableBalance: (wallet.availableBalance || 0) + target.amount,
      ledger: [{ id: `tx-return-${Date.now()}`, type: 'payout_rejected_refund', amount: target.amount,
        description: `Hoàn khoản giữ từ lệnh rút DEMO cũ: ${adminNote}`, refId: payoutId,
        status: 'completed', createdAt: nowIso }, ...(wallet.ledger || [])],
    } };
  }
  return {
    ...state, wallets,
    payoutRequests: state.payoutRequests.map(p => p.id === payoutId
      ? { ...p, status: decision, transferMode: 'demo_simulation', processedAt: nowIso, adminNote: adminNote.trim() }
      : p),
  };
}

// Marketplace & Bidding
export function createClassPost(state, learnerUser, postData) {
  if (!state || learnerUser?.role !== 'learner' || !postData?.subject) return { error: 'Dữ liệu bài đăng lớp học không hợp lệ.' };
  const postId = `post-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const fourWeek = buildFourWeekBinding(postData, { fallbackProposals: postData.proposals || [] });
  const newPost = {
    id: postId,
    learnerId: learnerUser.id,
    learnerName: learnerUser.fullName || 'Học viên',
    learnerInitials: postData.learnerInitials || deriveInitialsLocal(learnerUser.fullName || 'Học viên'),
    districtLabel: postData.districtLabel || postData.location || '',
    subject: postData.subject,
    grade: postData.grade || '',
    format: postData.format || 'offline',
    location: postData.location || '',
    address: postData.address || '',
    scheduleDesc: postData.scheduleDesc || 'Thương lượng',
    budgetMode: postData.budgetMode || 'fixed',
    budgetAmount: postData.budgetMode === 'negotiable' || postData.budgetAmount == null || postData.budgetAmount === '' ? null : Number(postData.budgetAmount),
    minBudget: postData.budgetMode !== 'range' || postData.minBudget == null || postData.minBudget === '' ? null : Number(postData.minBudget),
    maxBudget: !['range', 'max'].includes(postData.budgetMode) || postData.maxBudget == null || postData.maxBudget === '' ? null : Number(postData.maxBudget),
    trialLessonRequested: Boolean(postData.trialLessonRequested),
    learningGoal: postData.learningGoal || '',
    proposals: structuredClone(postData.proposals || []),
    ...fourWeek,
    status: 'open',
    // No pre-publication Admin approval: new classes are visible immediately.
    moderationStatus: 'approved',
    trialMinutes: postData.trialLessonRequested ? 45 : null,
    createdAt: nowIso,
    proposalCount: 0,
  };
  return {
    state: {
      ...state,
      classPosts: [newPost, ...(state.classPosts || [])],
    },
    postId,
  };
}

export function updateClassPostStatus(state, postId, status) {
  if (!state?.classPosts || !postId) return state;
  return {
    ...state,
    classPosts: state.classPosts.map((cp) => (cp.id === postId ? { ...cp, status } : cp)),
  };
}

export function moderateClassPost(state, postId, moderationStatus) {
  if (!state?.classPosts || !postId) return state;
  return {
    ...state,
    classPosts: state.classPosts.map((cp) => (cp.id === postId ? { ...cp, moderationStatus } : cp)),
  };
}

export function submitTutorProposal(state, tutorUser, proposalData) {
  if (!state || !tutorUser || !proposalData?.classPostId) return { error: 'Dữ liệu ứng tuyển không hợp lệ.' };
  const profile = profileForTutor(state, tutorUser.id);
  if (tutorUser.role !== 'tutor' || !profile) return { error: 'Đăng nhập gia sư có hồ sơ hợp lệ.' };
  const post = (state.classPosts || []).find((cp) => cp.id === proposalData.classPostId);
  if (!post || post.status !== 'open' || post.moderationStatus === 'rejected') return { error: 'Lớp đã bị ẩn, đã đóng hoặc không tìm thấy.' };
  const existingProp = (state.proposals || []).find((p) => p.classPostId === post.id && accountForTutor(state, p.tutorId) === tutorUser.id && p.status !== 'withdrawn');
  if (existingProp) return { error: 'Bạn đã nộp đơn ứng tuyển cho lớp học này rồi.' };

  const propId = `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const proposedFee = Number(proposalData.proposedFee);
  if (!Number.isFinite(proposedFee) || proposedFee <= 0) return { error: 'Học phí đề xuất cần là số dương.' };
  const tier = selectTutorTier(state, profile.id);
  const platformFeeRate = tier.feePercent;
  const platformFee = Math.round((proposedFee * platformFeeRate) / 100);
  const netPayout = proposedFee - platformFee;

  const newProposal = {
    id: propId,
    classPostId: post.id,
    tutorId: tutorUser.id,
    tutorName: profile.name,
    tutorUniversity: profile.university || '',
    tutorRating: profile.rating,
    tutorPunctualityRate: profile.punctualityRate,
    hasStudentBadge: profile.verified === true,
    tier: tier.tier,
    proposedFee,
    platformFee,
    netPayout,
    coverNote: proposalData.coverNote || '',
    status: 'pending',
    createdAt: nowIso,
  };

  const updatedClassPosts = state.classPosts.map((cp) =>
    cp.id === post.id ? { ...cp, proposalCount: (cp.proposalCount || 0) + 1 } : cp
  );

  return {
    state: {
      ...state,
      classPosts: updatedClassPosts,
      proposals: [newProposal, ...(state.proposals || [])],
    },
    proposalId: propId,
  };
}

export function selectTutorProposal(state, learnerId, proposalId) {
  const proposal = state.proposals.find(p => p.id === proposalId && p.status === 'pending');
  const post = state.classPosts.find(p => p.id === proposal?.classPostId && p.learnerId === learnerId && p.status === 'open' && p.moderationStatus !== 'rejected');
  if (!post) return { error: 'Only the owner of an approved open class may choose a candidate.' };
  const user = state.users.find(u => u.id === learnerId) || { id: learnerId, fullName: post.learnerName, role: 'learner' };
  const conversation = openDomainConversation(state, { ...user, role: 'learner' }, proposal.tutorId, post.id);
  if (conversation.error) return conversation;
  const selectedBinding = buildFourWeekBinding({
    ...post,
    ...proposal,
    weeklySlots: proposal.weeklySlots?.length ? proposal.weeklySlots : post.weeklySlots,
  });
  return { threadId: conversation.threadId, state: { ...conversation.state,
    proposals: state.proposals.map(p => p.classPostId === post.id ? { ...p, status: p.id === proposalId ? 'selected' : p.status } : p),
    classPosts: state.classPosts.map(p => p.id === post.id
      ? {
          ...p,
          status: 'awaiting_deposit',
          selectedProposalId: proposalId,
          ...(selectedBinding.totalSessions > 0 ? selectedBinding : { durationWeeks: p.durationWeeks || 4 }),
        }
      : p),
  } };
}

// Direct Chat & In-Chat Commerce
export function sendChatMessage(state, threadId, senderUser, text) {
  if (!state || !threadId || !senderUser || !text?.trim()) return state;
  if (!threadHasUser(state.chatThreads.find(t => t.id === threadId), senderUser.id)) return state;
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const trimmed = text.trim();
  const newMsg = {
    id: msgId,
    threadId,
    senderId: senderUser.id,
    senderName: senderUser.fullName || 'Người dùng',
    senderRole: senderUser.role,
    text: trimmed,
    type: 'text',
    offerData: null,
    createdAt: nowIso,
  };

  const updatedThreads = (state.chatThreads || []).map((th) => {
    if (th.id !== threadId) return th;
    return {
      ...th,
      lastMessageText: trimmed,
      lastMessageAt: nowIso,
    };
  });

  return {
    ...state,
    messages: [...(state.messages || []), newMsg],
    chatThreads: updatedThreads,
  };
}

export function sendInChatOffer(state, threadId, tutorUser, offerData) {
  if (!state || !threadId || !tutorUser || !offerData?.subject) return state;
  const thread = state.chatThreads.find(t => t.id === threadId);
  if (tutorUser.role !== 'tutor' || thread?.tutorId !== tutorUser.id) return state;
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const offerId = `offer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const fee = Number(offerData.sessionFee);
  const count = Number(offerData.sessionsCount);
  if (!Number.isFinite(fee) || fee <= 0 || !Number.isInteger(count) || count < 1) return state;
  const total = fee * count;

  const newMsg = {
    id: msgId,
    threadId,
    senderId: tutorUser.id,
    senderName: tutorUser.fullName || 'Gia sư',
    senderRole: 'tutor',
    text: `Đề xuất học phí: ${offerData.subject} (${fee.toLocaleString('vi-VN')} đ/buổi)`,
    type: 'custom_offer',
    offerData: {
      id: offerId,
      subject: offerData.subject,
      grade: offerData.grade || 'Toàn khối',
      sessionsCount: count,
      sessionFee: fee,
      totalAmount: total,
      scheduleSummary: offerData.scheduleSummary || 'Thỏa thuận trong chat',
      proposals: structuredClone(offerData.proposals || []),
      format: offerData.format || '',
      area: offerData.area || '',
      status: 'pending',
    },
    createdAt: nowIso,
  };

  const updatedThreads = (state.chatThreads || []).map((th) => {
    if (th.id !== threadId) return th;
    return {
      ...th,
      lastMessageText: `Đề xuất học phí mới: ${total.toLocaleString('vi-VN')} đ`,
      lastMessageAt: nowIso,
    };
  });

  return {
    ...state,
    messages: [...(state.messages || []), newMsg],
    chatThreads: updatedThreads,
  };
}

export function respondInChatOffer(state, messageId, decision, learnerUser, selection, now = new Date()) {
  const res = acceptDomainOffer(state, messageId, decision, learnerUser, selection, now);
  if (!res?.state) return state;
  if (decision !== 'accepted' || !res.requestId) return res.state;
  const acceptedReq = (res.state.requests || []).find((r) => r.id === res.requestId);
  if (!acceptedReq) return res.state;
  const matchedPost = acceptedReq.classPostId
    ? (res.state.classPosts || []).find((p) => p.id === acceptedReq.classPostId)
    : null;
  const createdLessons = (res.state.lessons || []).filter((l) => (res.lessonIds || []).includes(l.id));
  const effectiveNow = Number.isFinite(now?.getTime?.()) ? now : new Date();
  const connectedAt = localDateKey(effectiveNow);
  const mergedEntity = {
    ...matchedPost,
    ...acceptedReq,
    weeklySlots: acceptedReq.weeklySlots?.length ? acceptedReq.weeklySlots : matchedPost?.weeklySlots,
  };
  return attachFourWeekCourseRecord(res.state, {
    courseId: `course-${res.requestId}`,
    requestId: res.requestId,
    classPostId: acceptedReq.classPostId || null,
    entity: mergedEntity,
    createdLessons,
    connectedAt,
  });
}

// Safety Shield
export function recordSafetyEvent(state, { lessonId, tutorId, action, note, location }) {
  if (!state) return state;
  const eventId = `safe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const newEvent = {
    id: eventId,
    lessonId: lessonId || null,
    tutorId: tutorId || null,
    action: action || 'checkin',
    timestamp: nowIso,
    location: location || '',
    note: note || '',
  };
  return {
    ...state,
    safetyLogs: [newEvent, ...(state.safetyLogs || [])],
  };
}

export function triggerLessonSOS(state, { lessonId, tutorId, note, emergencyContact }) {
  if (!state) return state;
  const nowIso = new Date().toISOString();
  const eventId = `safe-sos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const newEvent = {
    id: eventId,
    lessonId: lessonId || null,
    tutorId: tutorId || null,
    action: 'sos',
    timestamp: nowIso,
    location: 'Tín hiệu nội bộ demo; không truy cập GPS hoặc gửi SMS',
    note: note || 'BÁO ĐỘNG SOS KHẨN CẤP ĐÃ KÍCH HOẠT',
    emergencyContact: emergencyContact || 'Hotline 113',
  };

  const adminAlert = {
    id: `notif-sos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    recipientId: 'demo-admin',
    type: 'sos_alert',
    title: 'BÁO ĐỘNG SOS KHẨN CẤP TỪ GIA SƯ',
    message: `Gia sư ${tutorId} vừa kích hoạt tín hiệu SOS tại buổi dạy ${lessonId || 'trực tiếp'}.`,
    link: '/admin/dashboard',
    isRead: false,
    createdAt: nowIso,
  };

  return {
    ...state,
    safetyLogs: [newEvent, ...(state.safetyLogs || [])],
    notifications: [adminAlert, ...(state.notifications || [])],
  };
}

// Cancellation with Progressive Penalty
export function cancelDomainLessonWithPenalty(state, lessonId, cancelledByRole, hoursBeforeLesson, reason, actor, now = new Date()) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!lesson || !canCompleteLesson(lesson) || !['learner', 'tutor'].includes(cancelledByRole)) return state;
  if (actor && (actor.role !== cancelledByRole || (actor.role === 'learner' ? lesson.learnerId !== actor.id : accountForTutor(state, lesson.tutorId) !== actor.id))) return state;
  const start = new Date(lesson.date + 'T00:00:00'); start.setMinutes(lesson.start);
  const hours = actor ? (start.getTime() - now.getTime()) / 3600000 : hoursBeforeLesson;
  if (!Number.isFinite(hours) || hours < 0) return state;
  const escrow = linkedEscrow(state, lessonId);
  const refundRatio = cancelledByRole === 'tutor' || hours >= 24 ? 1 : hours >= 2 ? .5 : 0;
  let next = escrow ? settleEscrow(state, escrow.id, { lessonId, refundRatio, compensation: true, reason, now }) : state;
  if (cancelledByRole === 'tutor' && hours < 24) {
    const accountId = accountForTutor(state, lesson.tutorId);
    const warning = { id: 'warning-' + lessonId, reason: reason || 'Cancelled lesson', warnedAt: now.toISOString(), warnedBy: 'system' };
    next = { ...next, users: next.users.map(u => u.id === accountId ? { ...u, warningCount: (u.warningCount || 0) + 1, warnings: [...(u.warnings || []), warning], ...(hours < 2 || (u.warningCount || 0) + 1 > (state.systemSettings?.autoSuspendThreshold ?? 3) ? { status: 'suspended' } : {}) } : u) };
  }
  next = { ...next, lessons: next.lessons.map(l => l.id === lessonId ? { ...l, status: 'cancelled', cancelledAt: now.toISOString(), cancelledByRole, cancelReason: reason || '' } : l) };
  if (hours >= 2) next.availability = normalizeRanges([...next.availability, { id: 'restored-' + lessonId, tutorId: lesson.tutorId, date: lesson.date, start: lesson.start, end: lesson.end }]);
  return next;
}

// Attendance resolution is a confirmed local demo action, distinct from a future cancellation.
export function markDomainLearnerNoShow(state, lessonId, actor, { confirmed = false, reason = '' } = {}, now = new Date()) {
  const lesson = state.lessons.find(l => l.id === lessonId);
  if (!confirmed || actor?.role !== 'tutor' || actor.appealOnly || !lesson || !canCompleteLesson(lesson)
    || accountForTutor(state, lesson.tutorId) !== actor.id) return { error: 'Xác nhận buổi học thuộc gia sư và vẫn đang diễn ra hoặc sắp diễn ra.' };
  const start = new Date(lesson.date + 'T00:00:00'); start.setMinutes(lesson.start);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(now.getTime()) || now < start) return { error: 'Chỉ ghi nhận người học vắng mặt sau giờ bắt đầu thực tế.' };
  const escrow = linkedEscrow(state, lessonId);
  let next = escrow ? settleEscrow(state, escrow.id, { lessonId, refundRatio: 0, compensation: true, reason: reason.trim() || 'Người học vắng mặt (demo)', now }) : state;
  const settled = next !== state;
  next = { ...next, lessons: next.lessons.map(l => l.id === lessonId ? { ...l, status: 'cancelled', cancelledAt: now.toISOString(), cancelledByRole: 'learner', cancellationCode: 'learner_no_show', cancelReason: reason.trim() || 'Người học vắng mặt (demo)' } : l) };
  return { ok: true, state: next, settled };
}

// Two-Way Reviews
export function submitTutorReviewOfLearner(state, { lessonId, tutorId, learnerId, studentAttitudeRating, punctualityRating, comment }) {
  if (!state || !lessonId || !tutorId) return state;
  const reviewId = `tw-rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const newReview = {
    id: reviewId,
    lessonId,
    tutorId,
    learnerId: learnerId || 'demo-learner',
    reviewerRole: 'tutor',
    studentAttitudeRating: studentAttitudeRating || 5,
    punctualityRating: punctualityRating || 5,
    comment: comment?.trim() || '',
    createdAt: nowIso,
  };
  return {
    ...state,
    twoWayReviews: [newReview, ...(state.twoWayReviews || [])],
  };
}

export function selectClassFourWeekSummary(entity = {}, connectedAt = null) {
  const effectiveConnectedAt = connectedAt || entity?.connectedAt || null;
  const binding = buildFourWeekBinding(entity, { connectedAt: effectiveConnectedAt });
  const totalSessions = Number(entity?.totalSessions || binding.totalSessions || 0);
  const completedSessions = Number.isFinite(entity?.completedSessions) ? entity.completedSessions : 0;
  return {
    durationWeeks: 4,
    sessionsPerWeek: Number(entity?.sessionsPerWeek || binding.sessionsPerWeek || 0),
    totalSessions,
    weeklySlots: binding.weeklySlots,
    connectedAt: binding.connectedAt || entity?.connectedAt || null,
    connectedDayLabel: binding.connectedDayLabel || entity?.connectedDayLabel || null,
    firstSessionDate: binding.firstSessionDate || entity?.firstSessionDate || null,
    firstSessionDayLabel: binding.firstSessionDayLabel || entity?.firstSessionDayLabel || null,
    lastSessionDate: binding.lastSessionDate || entity?.lastSessionDate || null,
    completedSessions,
    courseStatus: entity?.courseStatus || resolveFourWeekCourseStatus(completedSessions, totalSessions),
  };
}

export function selectFourWeekCourses(state, { tutorId, learnerId } = {}) {
  const baseCourses = state?.fourWeekCourses || canonicalFourWeekCourses;
  const liveLessons = state?.lessons || [];
  return baseCourses
    .filter((course) => {
      if (tutorId && course.tutorId !== tutorId && course.tutorAccountId !== tutorId) return false;
      if (learnerId && course.learnerId !== learnerId) return false;
      return true;
    })
    .map((course) => {
      const courseLessons = Array.isArray(course.lessons) ? course.lessons : [];
      const matchingLiveLessons = liveLessons.filter(
        (l) => l.courseId === course.id
      );
      const totalSessions = Number(course.totalSessions || courseLessons.length || 0);
      const completedInSeed = courseLessons.filter((l) => l.status === 'completed').length;
      const completedLive = matchingLiveLessons.filter((l) => l.status === 'completed').length;
      const completedSessions = Math.min(
        totalSessions,
        Math.max(Number(course.completedSessions || 0), completedInSeed, completedLive)
      );
      const courseStatus = resolveFourWeekCourseStatus(completedSessions, totalSessions);
      const normalizedLessons = completedLive > completedInSeed && courseLessons.length
        ? courseLessons.map((lesson, idx) =>
            idx < completedLive && lesson.status !== 'completed'
              ? { ...lesson, status: 'completed' }
              : lesson
          )
        : courseLessons;
      return {
        ...course,
        durationWeeks: 4,
        totalSessions,
        completedSessions,
        courseStatus,
        progressPercent: totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0,
        lessons: normalizedLessons,
      };
    });
}

// Unified Tutor Offerings (connected across TutorPostClass -> TutorClasses -> LearnerSearch)
export function createDomainOffering(state, actor, payload = {}) {
  if (!state || !actor || actor.role !== 'tutor') {
    return { error: 'Đăng nhập tài khoản gia sư để tạo lớp mở mới.' };
  }
  const profile = profileForTutor(state, actor.id);
  const tutorId = profile?.id || actor.tutorProfileId || CANONICAL_TUTOR_ID;
  const tutorAccountId = accountForTutor(state, tutorId) || actor.id;
  const slots = Array.isArray(payload.schedule?.slots)
    ? payload.schedule.slots.map((slot) =>
        normalizeSlotEntry({
          weekday: slot.weekday,
          startsAt: slot.startsAt,
          duration: payload.sessionMinutes || 45,
        })
      )
    : Array.isArray(payload.weeklySlots)
      ? payload.weeklySlots.map(normalizeSlotEntry)
      : [];
  const durationWeeks = 4;
  const sessionsPerWeek = slots.length || 2;
  const totalSessions = durationWeeks * sessionsPerWeek;
  const fee = Number(payload.feePerSessionMinor ?? payload.price ?? profile?.price ?? 200000);
  if (!Number.isFinite(fee) || fee <= 0) return { error: 'Học phí lớp mở phải là số dương.' };
  const subjectName = payload.subjectName || payload.subject || 'Toán';
  const formats = Array.isArray(payload.teachingFormats)
    ? payload.teachingFormats.map((f) => (f === 'online' || f === 'ONLINE' ? 'Online' : 'Tại nhà'))
    : Array.isArray(payload.formats) && payload.formats.length
      ? payload.formats
      : ['Online'];
  const id = `cls-offering-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const offering = {
    id,
    tutorId,
    tutorAccountId,
    accountId: tutorAccountId,
    name: actor.fullName || profile?.name || 'Gia sư',
    initials: deriveInitialsLocal(actor.fullName || profile?.name || 'GS'),
    avatarTone: profile?.avatarTone || 'coral',
    image: profile?.image || `/learner-demo/${tutorId}.jpg`,
    university: profile?.university || 'Đại học',
    title: payload.title?.trim() || `${subjectName} · Khóa 4 tuần`,
    classTitle: payload.title?.trim() || `${subjectName} · Khóa 4 tuần`,
    subject: subjectName,
    subjects: [subjectName],
    level: payload.level || profile?.levels?.[0] || 'THCS & THPT',
    levels: Array.isArray(payload.levels) && payload.levels.length ? payload.levels : profile?.levels || ['THCS', 'THPT'],
    scheduleSummary: slots.length
      ? `${slots.map((s) => `${s.dayLabel} (${s.timeRange})`).join(' · ')} · ${payload.sessionMinutes || 45} phút/buổi`
      : 'Theo lịch khóa 4 tuần',
    durationWeeks,
    sessionsPerWeek,
    totalSessions,
    weeklySlots: slots,
    sessionMinutes: Number(payload.sessionMinutes) || 45,
    availability: profile?.availability || ['Buổi tối'],
    format: formats[0],
    formats,
    location: payload.location || profile?.location || 'TP.HCM',
    price: fee,
    feePerSessionMinor: String(fee),
    rating: profile?.rating ?? null,
    reviews: profile?.reviews ?? 0,
    featured: false,
    verified: Boolean(profile?.verified),
    published: payload.published !== false,
    moderationStatus: 'approved',
    intro: payload.description?.trim() || 'Khóa học 4 tuần bám sát mục tiêu học viên.',
    description: payload.description?.trim() || 'Khóa học 4 tuần bám sát mục tiêu học viên.',
    createdAt: new Date().toISOString(),
  };
  return {
    ok: true,
    offeringId: id,
    state: {
      ...state,
      tutorOfferings: [offering, ...(state.tutorOfferings || [])],
    },
  };
}

export function deleteDomainOffering(state, actor, id) {
  if (!state || !actor || actor.role !== 'tutor' || !id) return { error: 'Không thể lưu trữ lớp này.' };
  const target = (state.tutorOfferings || []).find((o) => o.id === id);
  if (!target || (target.tutorAccountId !== actor.id && target.accountId !== actor.id && target.tutorId !== actor.tutorProfileId)) {
    return { error: 'Bạn chỉ có thể lưu trữ lớp do chính bạn tạo.' };
  }
  return {
    ok: true,
    state: {
      ...state,
      tutorOfferings: (state.tutorOfferings || []).filter((o) => o.id !== id),
    },
  };
}

export function updateDomainOffering(state, actor, id, patch = {}) {
  if (!state || !actor || actor.role !== 'tutor' || !id) return { error: 'Không thể cập nhật gói môn này.' };
  const target = (state.tutorOfferings || []).find((o) => o.id === id);
  if (!target || (target.tutorAccountId !== actor.id && target.accountId !== actor.id && target.tutorId !== actor.tutorProfileId)) {
    return { error: 'Bạn chỉ có thể cập nhật gói môn của chính bạn.' };
  }
  const formats = Array.isArray(patch.teachingFormats)
    ? patch.teachingFormats.map((f) => (/online/i.test(f) ? 'Online' : 'Tại nhà'))
    : patch.formats || target.formats;
  const published = 'published' in patch ? Boolean(patch.published) : target.published !== false;
  const next = {
    ...target,
    ...(patch.title ? { title: patch.title.trim(), classTitle: patch.title.trim() } : {}),
    ...(patch.subjectName ? { subject: patch.subjectName, subjects: [patch.subjectName] } : {}),
    ...(patch.description !== undefined ? { description: patch.description, intro: patch.description } : {}),
    ...(patch.feePerSessionMinor !== undefined ? { price: Number(patch.feePerSessionMinor), feePerSessionMinor: String(patch.feePerSessionMinor) } : {}),
    ...(patch.sessionMinutes !== undefined ? { sessionMinutes: Number(patch.sessionMinutes) || target.sessionMinutes } : {}),
    ...(Array.isArray(patch.levels) ? { levels: patch.levels, level: patch.levels.join(', ') } : {}),
    ...(formats ? { formats, format: formats[0] || target.format } : {}),
    published,
    status: published ? 'active' : 'archived',
    updatedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    data: next,
    state: {
      ...state,
      tutorOfferings: (state.tutorOfferings || []).map((o) => (o.id === id ? next : o)),
    },
  };
}

export function claimTutorRewardCycle(state, actor, options = {}) {
  const result = claimTutorRewardCycleState(state, actor, options);
  if (!result?.ok || !result.state) return result;
  if (result.idempotent || !result.notification) return result;
  return {
    ...result,
    state: addDomainNotification(result.state, result.notification),
  };
}
