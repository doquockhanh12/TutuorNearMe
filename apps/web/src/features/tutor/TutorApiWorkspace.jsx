import { apiClient } from '../../api/client.js';
import { tutorPages, calendarSlot, offeringView, retryOperation } from '../../api/tutor.js';
import { currentWeek, financeView } from '../../api/page.js';
import { hasRequestFunding } from '../../api/payments.js';
import { acceptTutorRequest } from '../../api/requests.js';
import { catalogSearchIntent } from '../../api/search-query.js';

const feeNumber = value => {
  const amount = Number(value);
  return Number.isSafeInteger(amount) ? amount : null;
};
const formatLabel = value => value === 'online' ? 'Online' : 'Tại nhà';

export async function loadTutorDomain(user, options = {}) {
  const path = options.path || '/tutor/dashboard', queries = options.queries || {};
  const dashboard = path === '/tutor/dashboard', profilePage = path === '/tutor/profile';
  const timeline = path === '/tutor/timetable', classes = path.startsWith('/tutor/classes');
  const classTab = queries.view?.tab || 'all';
  const classList = path === '/tutor/classes' && classTab !== 'created';
  const marketplace = path === '/tutor/find-students';
  const requestWorkspace = path === '/tutor/requests' || path.startsWith('/tutor/requests/');
  const postClass = path === '/tutor/post-class';
  const applicationTab = marketplace && new URLSearchParams(options.search).get('tab') === 'applications';
  const applicationQuery = classList
    ? { ...queries.applications, status: 'submitted' }
    : queries.applications;
  const classSearch = queries.classes ?? catalogSearchIntent(options.search);
  const income = financeView(path, options.search) === 'income';
  const blank = { ok: true, data: [] };
  const single = async endpoint => { const result = await apiClient(endpoint); return result.ok ? { ...result, data: [result.data] } : result; };
  const availabilityWindow = options.availabilityWindow || (timeline && queries.lessons?.from && queries.lessons?.to
    ? { from: queries.lessons.from, to: queries.lessons.to } : currentWeek());
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const nextMonth = new Date(month); nextMonth.setMonth(nextMonth.getMonth() + 1);
  const lessonParams = income ? { status: 'completed', from: month.toISOString(), to: new Date(nextMonth - 1).toISOString(), summary: 'income' }
    : timeline ? availabilityWindow : classes && path !== '/tutor/classes' ? { relationshipId: path.split('/').at(-1), order: 'asc' }
    : dashboard ? { from: new Date().toISOString(), order: 'asc', limit: 5, summary: 'income' } : {};
  const results = await Promise.all([
    profilePage || dashboard || postClass ? apiClient('/api/tutors/me/profile') : { ok: true, data: null },
    /^\/tutor\/requests\//.test(path) ? single(`/api/requests/${path.split('/').at(-1)}`) : path === '/tutor/requests' || dashboard || classList ? tutorPages('/api/requests', { ...(dashboard || classes ? { status: 'pending', limit: 5 } : {}), ...queries.requests }) : blank,
    timeline || classList || classes && path !== '/tutor/classes' || income || dashboard || profilePage
      ? tutorPages('/api/lessons', { ...lessonParams, ...queries.lessons }, { signal: options.lessonSignal }) : blank,
    marketplace && !applicationTab && classSearch ? tutorPages('/api/classes', classSearch) : blank,
    applicationTab || classList ? tutorPages('/api/tutors/me/applications', applicationQuery) : blank, blank,
    { ok: true, data: { slots: [] } },
    marketplace || profilePage || postClass ? apiClient('/api/catalog/disciplines') : blank,
    marketplace || profilePage || postClass ? apiClient('/api/catalog/education-levels') : blank,
    profilePage || postClass ? apiClient('/api/catalog/skill-levels') : blank,
    classList && ['teaching', 'history'].includes(classTab) ? tutorPages('/api/lessons', { page: 1 }) : blank,
  ]);
  const [profileResult, requestResult, lessonResult, classResult, applicationResult, offeringsResult, slotsResult, disciplinesResult, levelsResult, skillLevelsResult, classSummaryResult] = results;
  const profile = profileResult.ok ? profileResult.data : null;
  const tutorId = profile?.id || user.tutorId;
  const subjects = disciplinesResult.ok ? disciplinesResult.data : [];
  const educationLevels = levelsResult.ok ? levelsResult.data.filter(level => level.is_selectable) : [];
  const subject = id => subjects.find(item => item.id === id)?.name || '';
  const requests = (requestResult.ok ? requestResult.data : []).map(row => ({ ...row, tutorId: row.tutor_id,
    learnerId: row.learner_id, learner: row.users?.display_name || 'Người học', subject: row.disciplines?.name || '',
    area: '', mode: formatLabel(row.request_formats?.[0]?.format), sessionFee: feeNumber(row.fee_per_session_minor),
    feePerSessionMinor: row.fee_per_session_minor, received: row.created_at,
    proposals: (row.request_schedule_slots || []).map(slot => calendarSlot(slot, row.tutor_id)),
    note: row.goal || '', notes: row.goal || '', goal: row.goal || '', duration: row.request_schedule_slots?.[0] ? Math.round((new Date(row.request_schedule_slots[0].ends_at)-new Date(row.request_schedule_slots[0].starts_at))/60000) : null }));
  const mapLesson = row => ({ ...row, ...calendarSlot(row, row.tutor_id),
    requestId: row.request_id, learnerId: row.learner_id, learner: row.users?.display_name || 'Người học',
    subject: row.learning_title_snapshot || row.subjects?.name || row.disciplines?.name || 'Buổi học',
    sessionFee: feeNumber(row.fee_per_session_minor), feePerSessionMinor: row.fee_per_session_minor,
    status: row.status === 'scheduled' ? 'confirmed' : row.status, format: formatLabel(row.format),
    place: row.format === 'online' ? 'Online' : typeof row.address_snapshot === 'string' ? row.address_snapshot : '',
    meetingUrl: row.meeting_url, notes: '', notesRevision: null });
  const lessons = (lessonResult.ok ? lessonResult.data : []).map(mapLesson);
  const classSummaryLessons = classList && ['teaching', 'history'].includes(classTab)
    ? (classSummaryResult.ok ? classSummaryResult.data.map(mapLesson) : null) : lessons;
  const applicationRows = applicationResult.ok ? applicationResult.data : [];
  const applications = classList
    ? applicationRows.filter(row => row.status === 'submitted' && row.classPost?.status !== 'matched')
    : applicationRows;
  const rawClasses = [...(classResult.ok ? classResult.data : []), ...applications.flatMap(row => row.classPost ? [row.classPost] : [])];
  const classPosts = rawClasses.map(row => ({ ...row, subject: row.disciplines?.name || subject(row.discipline_id),
    grade: (row.class_post_education_levels || []).map(level => level.education_levels.name).join(', '),
    learningGoal: row.learning_goal, budgetMode: 'fixed', budgetAmount: feeNumber(row.feePerSessionMinor),
    feePerSessionMinor: row.feePerSessionMinor, format: formatLabel(row.format), location: '',
    moderationStatus: row.moderation_status, createdAt: row.created_at, scheduleDesc: (row.class_post_schedule_slots || []).map(slot => `${new Date(slot.starts_at).toLocaleString('vi-VN')}–${new Date(slot.ends_at).toLocaleTimeString('vi-VN')}`).join('; '),
    slots: (row.class_post_schedule_slots || []).map(slot => calendarSlot(slot, tutorId)),
    totalSessions: row.schedule?.totalLessons ?? row.class_post_schedule_slots?.length,
    sessionMinutes: row.session_minutes }));
  const proposals = applications.map(row => ({ ...row,
    tutorId: user.id, classPostId: row.class_post_id, coverNote: row.cover_note,
    proposedFee: feeNumber(row.proposed_fee_minor), submittedAt: row.submitted_at,
    status: row.status === 'submitted' ? 'pending' : row.status }));
  const meta = { requests: requestResult.meta, lessons: lessonResult.meta, classes: classResult.meta, applications: applicationResult.meta };
  return { tutorId, skillLevels: skillLevelsResult.ok ? skillLevelsResult.data : [], tutorProfileRaw: profile, subjects, educationLevels, classPosts, proposals, requests, lessons, classSummaryLessons, listMeta: meta, incomeSummary: lessonResult.summary,
    tutorProfileLoadError: profileResult.ok ? null : { status: profileResult.status, requestId: profileResult.requestId },
    calendarLoadError: timeline && !lessonResult.ok ? { message: lessonResult.error, requestId: lessonResult.requestId } : null,
    requestLoadError: requestResult.ok ? null : { status: requestResult.status, requestId: requestResult.requestId },
    classListError: classResult.ok ? null : { message: classResult.error, requestId: classResult.requestId },
    applicationListError: applicationResult.ok ? null : { message: applicationResult.error, requestId: applicationResult.requestId },
    tutorOfferings: (offeringsResult.ok ? offeringsResult.data : []).map(offeringView),
    availabilityMeta: { ...availabilityWindow, revision: slotsResult.data?.availability_revision },
    availability: (slotsResult.ok ? slotsResult.data.slots : []).filter(slot => slot.status === 'available').map(slot => calendarSlot(slot, tutorId)),
    profiles: profile ? [{ id: tutorId, accountId: user.id, name: profile.users_tutor_profiles_user_idTousers?.display_name || user.fullName,
      subjects: profile.tutor_subjects.map(item => item.subjects.name), levels: profile.tutor_levels.map(item => item.education_levels.name),
      location: profile.user_addresses?.[0]?.address_line || profile.user_addresses?.address_line || '', intro: profile.bio || '',
      university: profile.university || '', approach: profile.teaching_approach || '',
      moderationStatus: profile.moderation_status, identityVerificationStatus: (user.identityStatus || user.kycStatus || user.identityVerificationStatus), verified: (user.identityStatus || user.kycStatus || user.identityVerificationStatus) === 'verified',
      formats: profile.tutor_formats.map(item => formatLabel(item.format)), availability: [], sessionMinutes: profile.session_minutes }] : [],
    settings: profile ? { [tutorId]: { sessionMinutes: profile.session_minutes } } : {},
    loadErrors: results.filter(result => result !== classResult && result !== applicationResult && result !== classSummaryResult && (!timeline || result !== lessonResult) && (!(profilePage || postClass) || result !== profileResult) &&
      (!requestWorkspace || result !== requestResult) && !result.ok).map(result => ({
      status: result.status, error: result.error, requestId: result.requestId,
    })) };
}

export function createTutorActions({ user, refresh, getState }) {
  const operation = retryOperation();
  const mutateEndpoint = async (endpoint, payload = {}, method = 'POST') => {
    const result = await apiClient(endpoint, { method, body: payload });
    if (result.ok) await refresh({ availabilityWindow: getState().availabilityMeta });
    return result;
  };
  const patchProfile = async payload => {
    const result = await mutateEndpoint('/api/tutors/me/profile', payload, 'PATCH');
    if (result.ok) return result;
    const message = result.status === 400 ? 'Vui lòng kiểm tra lại thông tin hồ sơ đã nhập.'
      : result.status === 403 ? 'Tài khoản hiện chưa thể cập nhật hồ sơ.'
      : 'Chưa lưu được hồ sơ. Vui lòng thử lại.';
    return { ...result, error: result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message };
  };
  return {
    changeAvailabilityWindow: (from, to) => refresh({ availabilityWindow: { from, to } }),
    consentRequest: id => operation('consent-request', { id }, async operationId => {
      const result = await acceptTutorRequest(id, operationId);
      if (result.ok) await refresh();
      return result;
    }),
    decide: async (id, status) => {
      const request = getState().requests.find(item => item.id === id);
      if (status === 'accepted' && !hasRequestFunding(request)) return 'Người học chưa giữ đủ học phí cho toàn bộ yêu cầu. Chưa thể nhận yêu cầu.';
      const result = status === 'accepted'
        ? await operation('accept-request', { id }, operationId => mutateEndpoint(`/api/requests/${encodeURIComponent(id)}/accept`, { operationId }))
        : await mutateEndpoint(`/api/requests/${encodeURIComponent(id)}/reject`);
      return result.ok ? status === 'accepted' ? result.data : '' : result.error;
    },
    saveAvailability: async () => 'Thiết lập lịch đề xuất riêng trong từng gói môn dạy.',
    saveTutorProfile: async changes => {
      const { bio, levels, addressLine, formats, maxTravelDistanceMeters } = changes;
      const payload = {
        ...(bio !== undefined ? { bio } : {}),
        ...(addressLine !== undefined ? { addressLine } : {}),
        ...(formats !== undefined ? { formats } : {}),
        ...(maxTravelDistanceMeters !== undefined ? { maxTravelDistanceMeters } : {}),
        ...(levels !== undefined ? {
          educationLevelIds: getState().educationLevels.filter(level => levels.includes(level.name)).map(level => level.id),
        } : {}),
      };
      return Object.keys(payload).length ? patchProfile(payload) : { ok: true };
    },
    saveTutorOccupation: patchProfile,
    setSessionMinutes: async () => ({ error: 'Thời lượng thuộc từng gói môn dạy.' }),
    submitProposal: async values => operation('apply', values, operationId => mutateEndpoint(`/api/classes/${encodeURIComponent(values.classPostId)}/applications`, { operationId, coverNote: values.coverNote })),
    withdrawProposal: async id => {
      const proposal = getState().proposals.find(item => item.id === id);
      return proposal ? mutateEndpoint(`/api/classes/${encodeURIComponent(proposal.classPostId)}/applications/${encodeURIComponent(id)}/withdraw`) : { error: 'Không tìm thấy ứng tuyển.' };
    },
    loadLessonNotes: async (id, signal) => apiClient(`/api/lessons/${id}/notes`, { signal }),
    saveLessonNotes: async (id, privateNote, expectedRevision) => {
      if (expectedRevision === undefined || expectedRevision === null) return { error: 'Chưa tải phiên bản ghi chú. Đóng và mở lại buổi học.' };
      return operation(`notes:${id}`, { privateNote, expectedRevision }, operationId => mutateEndpoint(`/api/lessons/${encodeURIComponent(id)}/notes`, { operationId, privateNote, expectedRevision }, 'PATCH'));
    },
    saveLessonMeetingUrl: (id, meetingUrl) => operation(`meeting-url:${id}`, { meetingUrl }, operationId => mutateEndpoint(`/api/lessons/${encodeURIComponent(id)}/meeting-url`, { operationId, meetingUrl }, 'PATCH')),
    completeLesson: async (id,input) => operation(`complete:${id}`, input, operationId => mutateEndpoint(`/api/lessons/${encodeURIComponent(id)}/completion-submit`, { ...input,operationId })),
  };
}
