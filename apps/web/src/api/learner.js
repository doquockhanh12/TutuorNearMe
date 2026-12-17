import { apiClient } from './client.js';
import { contextError, contextSnapshot, snapshotCurrent } from './session-context.js';
import { apiPage } from './page.js';
import { learnerLessonSlot, learnerTimetableWeek } from '../features/scheduling/learnerTimetable.js';
import { weeklyScheduleError } from '../features/scheduling/weeklySchedule.js';
import { financialError } from './payments.js';
import { catalogSearchIntent } from './search-query.js';

function learnerReadError(result) {
  const message = result.error || 'Không tải được dữ liệu máy chủ.';
  const detail = result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message;
  return Object.assign(new Error(detail), { status: result.status, code: result.code ?? result.data?.code });
}

export async function learnerRead(path) {
  const result = await apiClient(`/api${path}`);
  if (!result.ok) throw learnerReadError(result);
  return result.data;
}

export async function learnerPage(path, params = {}, options) {
  const result = await apiPage(`/api${path}`, params, options);
  if (!result.ok) throw learnerReadError(result);
  return result;
}
export async function learnerPages(path, params = {}) { return (await learnerPage(path, params)).data; }

export const displayMoneyNumber = value => /^-?\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
export const formatName = value => value === 'online' ? 'Trực tuyến' : value === 'in_person' ? 'Tại nhà' : value;
export function mapSlot(row) {
  const start = new Date(row.starts_at || row.startsAt), end = new Date(row.ends_at || row.endsAt);
  return { id: row.id, date: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
    start: start.getHours() * 60 + start.getMinutes(), end: start.getHours() * 60 + start.getMinutes() + (end.getTime() - start.getTime()) / 60000, startsAt: start.toISOString(), endsAt: end.toISOString() };
}
export function mapTutor(row) {
  const offerings = (row.tutor_offerings || []).map(item => ({ id: item.id, title: item.title, description: item.description,
    disciplineId: item.discipline_id, subject: item.disciplines?.name, sessionMinutes: item.session_minutes,
    feePerSessionMinor: item.class_listing_prices?.fee_per_session_minor ?? item.feePerSessionMinor,
    formats: (item.tutor_offering_formats || []).map(value => formatName(value.format)),
    levels: (item.tutor_offering_education_levels || []).map(value => value.education_levels.name) }));
  const name = row.users_tutor_profiles_user_idTousers?.display_name || row.name || '';
  const prices = offerings.map(item => displayMoneyNumber(item.feePerSessionMinor)).filter(item => item !== null);
  return { id: row.offeringId || row.id, tutorId: row.id, offeringId: row.offeringId, accountId: row.users_tutor_profiles_user_idTousers?.id, name, initials: name.split(' ').slice(-2).map(word => word[0]).join(''),
    subjects: [...new Set(offerings.map(item => item.subject).filter(Boolean))], levels: [...new Set(offerings.flatMap(item => item.levels))],
    formats: [...new Set(offerings.flatMap(item => item.formats))], price: prices.length ? Math.min(...prices) : null,
    offerings, distanceKm: row.distanceKm ?? null, travelMinutes: row.travelMinutes ?? null, distanceStatus: row.distanceStatus,
    intro: row.bio || '', university: row.university || '', major: row.major || '', experience: row.experience_months,
    teachingApproach: row.teaching_approach || '', availability: [], areas: [], location: '', image: null,
    moderationStatus: 'approved', apiRecord: true };
}
export function mapRequest(row) {
  const proposals = (row.request_schedule_slots || []).map(mapSlot);
  return { id: row.id, tutorId: row.tutor_id, learnerId: row.learner_id, offeringId: row.offering_id, sourceType: row.source_type,
    offeringTitle: row.offering_title,
    subject: row.disciplines?.name || '', subjects: (row.request_subjects || []).map(item => item.subjects.name),
    levels: (row.request_levels || []).map(item => item.education_levels.name),
    tutorName: row.tutor_profiles?.users_tutor_profiles_user_idTousers?.display_name,
    learnerName: row.users?.display_name, goal: row.goal || '', status: row.status, proposals,
    formats: (row.request_formats || []).map(item => formatName(item.format)),
    format: (row.request_formats || []).map(item => formatName(item.format)).join(', '),
    schedule: proposals.map(item => `${item.date} ${String(Math.floor(item.start / 60)).padStart(2, '0')}:${String(item.start % 60).padStart(2, '0')}`).join(' · '),
    feePerSessionMinor: row.fee_per_session_minor, sessionFee: displayMoneyNumber(row.fee_per_session_minor), funding: row.funding, completed: Boolean(row.completed), apiRecord: true };
}
export function mapLesson(row) {
  return { ...learnerLessonSlot(row), tutorId: row.tutor_id, learnerId: row.learner_id, requestId: row.request_id,
    subject: row.subjects?.name || row.disciplines?.name || row.learning_title_snapshot || '',
    tutorName: row.tutor_profiles?.users_tutor_profiles_user_idTousers?.display_name,
    learnerName: row.users?.display_name, status: row.status === 'scheduled' ? 'confirmed' : row.status,
    sessionFee: displayMoneyNumber(row.fee_per_session_minor), feePerSessionMinor: row.fee_per_session_minor,
    format: row.format === 'in_person' ? 'offline' : row.format, meeting: row.meeting_url, materials: [], submissions: [], apiRecord: true };
}

async function learnerClassLessons(requestId, classPostId) {
  const lessonsById = new Map();
  for (let page = 1; ; page += 1) {
    const result = await learnerPage('/lessons', { requestId, page, limit: 50, order: 'asc' });
    const { meta } = result;
    if (meta?.page !== page || typeof meta.hasMore !== 'boolean' || (meta.hasMore && !result.data.length)) {
      throw learnerReadError({ status: 502, code: 'INVALID_RESPONSE', error: 'Không tải được đầy đủ danh sách buổi học.' });
    }
    for (const row of result.data) {
      if (!lessonsById.has(row.id)) lessonsById.set(row.id, { ...mapLesson(row), classPostId });
    }
    if (!meta.hasMore) return [...lessonsById.values()];
  }
}

// Cards are ordered posts first, then direct classes. The posts API has no total.
// Only pages beyond the last post need to find where the direct classes start.
async function directClassOffset(query, page, limit) {
  let low = 1, high = page - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const result = await learnerPage('/classes', { ...query, page: middle, limit });
    if (result.meta.hasMore) low = middle + 1;
    else if (!result.data.length) high = middle - 1;
    else return (page - middle) * limit - result.data.length;
  }
  return (page - 1) * limit;
}

async function directClassPage(user, query, posts, meta) {
  const { page = 1, limit = 20 } = meta;
  const capacity = limit - posts.length;
  const requests = [];
  if (query.status === 'open' || meta.hasMore) return { requests, hasMore: meta.hasMore };
  const completion = query.status === 'matched' ? 'incomplete'
    : query.status === 'closed' || query.statuses?.includes('closed') ? 'completed' : undefined;
  let skip = posts.length ? 0 : await directClassOffset(query, page, limit);
  const seen = new Set(posts.map(post => post.requestId));
  // The request endpoint also returns class applications. Count only direct
  // courses and look ahead by one eligible row to avoid empty trailing pages.
  for (let current = 1; ; current += 1) {
    const result = await apiPage('/api/requests', {
      status: 'accepted', completion, q: query.q, page: current, limit: 50,
    });
    if (!result.ok) return { requests: [], hasMore: false, error: { status: result.status, requestId: result.requestId } };
    if (result.meta?.page !== current || typeof result.meta.hasMore !== 'boolean' || (result.meta.hasMore && !result.data.length)) {
      return { requests: [], hasMore: false, error: { status: 502 } };
    }
    for (const row of result.data) {
      if (!row.id || row.learner_id !== user.id || row.status !== 'accepted' || row.source_type !== 'direct' || seen.has(row.id)) continue;
      if (completion && Boolean(row.completed) !== (completion === 'completed')) continue;
      seen.add(row.id);
      if (skip > 0) { skip -= 1; continue; }
      if (requests.length === capacity) return { requests, hasMore: true };
      requests.push(mapRequest(row));
    }
    if (!result.meta.hasMore) return { requests, hasMore: false };
  }
}

async function directClassesWithLessons(user, query, posts, meta) {
  const result = await directClassPage(user, query, posts, meta);
  const loaded = await Promise.allSettled(result.requests.map(async request => {
    const lessons = await learnerClassLessons(request.id);
    return { request, lessons: lessons.filter(lesson => lesson.learnerId === user.id && lesson.requestId === request.id) };
  }));
  // A partial lesson list would understate progress. Keep the other cards available for review.
  const courses = [];
  let error = result.error ?? null;
  for (const item of loaded) {
    if (item.status === 'fulfilled') courses.push(item.value);
    else error ??= { status: item.reason.status, requestId: item.reason.requestId };
  }
  return { courses, error, hasMore: result.hasMore };
}

export function mapClass(row, user, subjects = []) {
  return { id: row.id, requestId: row.request_id || null, learnerId: user.id, subject: row.disciplines?.name || subjects.find(item => item.id === row.discipline_id)?.name || row.title,
    title: row.title, grade: (row.class_post_education_levels || []).map(item => item.education_levels.name).join(', '),
    format: row.format === 'in_person' ? 'offline' : row.format, learningGoal: row.learning_goal,
    distanceKm: row.distanceKm ?? null, travelMinutes: row.travelMinutes ?? null, distanceStatus: row.distanceStatus,
    budgetMode: 'fixed', budgetAmount: displayMoneyNumber(row.feePerSessionMinor), feePerSessionMinor: row.feePerSessionMinor,
    proposals: (row.class_post_schedule_slots || []).map(mapSlot),
    schedule: row.schedule || null, sessionMinutes: row.session_minutes ?? null,
    createdAt: row.created_at || null, expiresAt: row.expires_at || null,
    availabilityWarnings: row.availabilityWarnings || [],
    scheduleDesc: (row.class_post_schedule_slots || []).map(item => new Date(item.starts_at).toLocaleString('vi-VN')).join(' · '),
    moderationStatus: row.moderation_status, editRevision: row.editRevision, status: row.status, apiRecord: true };
}
export function mapApplication(row) {
  return { id: row.id, classPostId: row.class_post_id, tutorId: row.tutor_id, status: row.status === 'submitted' ? 'pending' : row.status,
    proposedFee: displayMoneyNumber(row.proposed_fee_minor), feePerSessionMinor: row.proposed_fee_minor, coverNote: row.cover_note,
    tutorName: row.tutor_profiles?.users_tutor_profiles_user_idTousers?.display_name || '', tutorUniversity: row.tutor_profiles?.university || '', apiRecord: true };
}

export async function loadLearnerDomain(user, { path = '/learner/dashboard', search = '', queries = {}, lessonSignal } = {}) {
  const state = { profiles: [], classPosts: [], requests: [], lessons: [], proposals: [], listMeta: {} };
  const dashboard = path === '/learner/dashboard';
  const discovery = path === '/learner/search' || path === '/learner/map';
  const catalog = discovery || /post-class|^\/tutors\//.test(path);
  if (catalog) [state.subjects, state.educationLevels] = await Promise.all([learnerRead('/catalog/disciplines'), learnerRead('/catalog/education-levels')]);
  if (path === '/learner/profile') state.educationLevels = await learnerRead('/catalog/education-levels');
  if (path === '/learner/post-class') state.skillLevels = await learnerRead('/catalog/skill-levels');
  if (/dashboard|post-class|^\/learner\/profile$|^\/tutors\//.test(path)) state.learnerProfile = await learnerRead('/learners/me/profile');
  const list = async (key, endpoint, mapper, defaults = {}, options) => {
    const result = await learnerPage(endpoint, { ...defaults, ...queries[key] }, options);
    state[key] = result.data.map(mapper); state.listMeta[key] = result.meta;
  };
  const tutorSearch = queries.tutors ?? catalogSearchIntent(search);
  if (discovery) {
    state.tutorSearchError = null;
    if (tutorSearch) {
      const result = await apiPage('/api/tutors', tutorSearch);
      if (result.ok) {
        state.profiles = result.data.map(mapTutor);
        state.listMeta.profiles = result.meta;
        state.listMeta.tutors = result.meta;
        const offeringIds = state.profiles.flatMap(row => row.offerings.map(item => item.id)).join(',');
        const saved = offeringIds ? await learnerPage('/users/me/saved-offerings', { offeringIds, ...queries.saved })
          : { data: [], meta: { page: 1, limit: 20, hasMore: false } };
        state.savedByAccount = { [user.id]: saved.data.map(row => row.offeringId) };
        state.listMeta.saved = saved.meta;
      } else {
        state.tutorSearchError = { requestId: result.requestId };
      }
    }
  }
  if (dashboard) {
    const [saved, suggestions, recentRequests] = await Promise.all([
      apiPage('/api/users/me/saved-offerings', queries.saved),
      apiPage('/api/tutors', { limit: 3 }),
      apiPage('/api/requests', { limit: 3 }),
    ]);
    state.savedOfferings = saved.ok ? saved.data : [];
    state.savedOfferingSourceError = saved.ok ? null : { requestId: saved.requestId };
    state.savedByAccount = { [user.id]: state.savedOfferings.map(row => row.offeringId) };
    state.listMeta.saved = saved.meta;
    state.dashboardSuggestions = suggestions.ok ? suggestions.data.map(mapTutor).flatMap(profile =>
      profile.offerings.map(offering => ({ ...offering, tutorId: profile.tutorId, name: profile.name }))).slice(0, 3) : [];
    state.dashboardSuggestionError = suggestions.ok ? null : { requestId: suggestions.requestId };
    state.dashboardRecentRequests = recentRequests.ok ? recentRequests.data.map(mapRequest) : [];
    state.dashboardRecentRequestError = recentRequests.ok ? null : { requestId: recentRequests.requestId };
  }
  if (/^\/tutors\//.test(path)) { const saved = await learnerPage('/users/me/saved-offerings', { offeringIds: new URLSearchParams(search).get('offering') || undefined }); state.savedByAccount = { [user.id]: saved.data.map(row=>row.offeringId) }; }
  if (dashboard || path === '/learner/my-classes') {
    const classQuery = dashboard ? { status: 'matched' } : queries.classes;
    await list('classPosts', '/classes', row => mapClass(row, user, state.subjects), classQuery);
    const linked = state.classPosts.filter(post => post.status !== 'open' && post.requestId).map(async post => {
      const [request, lessons] = await Promise.all([
        learnerRead(`/requests/${encodeURIComponent(post.requestId)}`),
        learnerClassLessons(post.requestId, post.id),
      ]);
      return { request: mapRequest(request), lessons };
    });
    const [linkedClasses, direct] = await Promise.all([
      Promise.all(linked),
      dashboard ? null : directClassesWithLessons(user, classQuery ?? {}, state.classPosts, state.listMeta.classPosts),
    ]);
    state.listMeta.classes = state.listMeta.classPosts;
    if (direct) {
      state.listMeta.classes = { ...state.listMeta.classPosts, hasMore: direct.hasMore };
      state.requestLoadError = direct.error;
      linkedClasses.push(...direct.courses);
    }
    state.requests = linkedClasses.map(item => item.request);
    state.lessons = linkedClasses.flatMap(item => item.lessons);
  }
  if (path.startsWith('/learner/classes/')) {
    const id = path.split('/').at(-1);
    const readOptional = target => learnerRead(target).catch(error => {
      if (error.status !== 404) throw error;
      return null;
    });
    const requestFirst = new URLSearchParams(search).get('source') === 'request';
    const directRequest = requestFirst ? await readOptional(`/requests/${encodeURIComponent(id)}`) : null;
    const row = directRequest ? null : await readOptional(`/classes/${encodeURIComponent(id)}`);
    if (row) state.classPosts = [mapClass(row, user)];
    const requestId = row ? row.request_id : id;
    if (row && requestId) {
      const [request, lessons] = await Promise.all([
        learnerRead(`/requests/${encodeURIComponent(requestId)}`),
        learnerClassLessons(requestId, row.id),
      ]);
      state.requests = [mapRequest(request)];
      state.lessons = lessons;
    } else if (!row && requestId) {
      const request = directRequest || (!requestFirst ? await readOptional(`/requests/${encodeURIComponent(requestId)}`) : null);
      if (request) {
        state.requests = [mapRequest(request)];
        state.lessons = await learnerClassLessons(requestId);
      }
    }
  }
  if (path === '/requests' || /^\/requests\/(?!new$)/.test(path)) {
    const isList = path === '/requests';
    const result = isList ? await apiPage('/api/requests', queries.requests)
      : await apiClient(`/api/requests/${encodeURIComponent(path.split('/').at(-1))}`);
    state.requestLoadError = result.ok ? null : { status: result.status, requestId: result.requestId };
    if (result.ok) {
      state.requests = (isList ? result.data : [result.data]).map(mapRequest);
      if (isList) state.listMeta.requests = result.meta;
      else if (result.data.status === 'accepted') state.lessons = await learnerClassLessons(result.data.id);
    }
  }
  if (path === '/learner/schedule') {
    const { from, to } = learnerTimetableWeek();
    const result = await apiPage('/api/lessons', { from, to, order: 'asc', ...queries.lessons }, { signal: lessonSignal });
    state.calendarLoadError = result.ok ? null : { message: result.error, requestId: result.requestId };
    if (result.ok) {
      state.lessons = result.data.map(mapLesson);
      state.listMeta.lessons = result.meta;
    }
  }
  return state;
}

const toApiFormat = value => ['online', 'Trực tuyến'].includes(value) ? 'online' : 'in_person';
export function classPayload(input, state) {
  const discipline = state.subjects.find(row => row.name === input.subject);
  const isTalent = discipline?.level_scheme === 'skill';
  const level = (state.educationLevels || []).find(row => {
    if (row.is_selectable === false) return false;
    if (row.name === input.grade) return true;
    if (input.grade?.startsWith('Đại học ') && row.name === input.grade.replace('Đại học ', '')) return true;
    return false;
  });
  if (!discipline || (!isTalent && !level)) throw new Error('Chọn môn và cấp học hợp lệ trong danh mục máy chủ.');
  const minutes = Number(input.sessionMinutes);
  const scheduleError = weeklyScheduleError(input.schedule, minutes);
  if (scheduleError) throw new Error(scheduleError);
  const addressId = state.learnerProfile?.default_address_id;
  if (toApiFormat(input.format) === 'in_person' && !addressId) throw new Error('Lưu địa chỉ trong hồ sơ trước khi đăng lớp trực tiếp.');
  return { operationId: input.operationId, disciplineId: discipline.id, educationLevelIds: isTalent ? [] : [level.id], title: input.title || `${input.subject} – ${input.grade}`,
    learningGoal: input.learningGoal, feePerSessionMinor: String(input.budgetAmount), sessionMinutes: minutes,
    format: toApiFormat(input.format), ...(addressId && toApiFormat(input.format) === 'in_person' ? { addressId } : {}),
    schedule: input.schedule, skillLevelIds: isTalent ? input.skillLevelIds || [] : [],
    ...(input.studentDeclaration ? { studentDeclaration: input.studentDeclaration } : {}) };
}

async function pendingClassPost(accountId, { operationId, ...payload }) {
  const fallback = { operationId, acknowledge() {} };
  try {
    // The key fingerprints the normalized request without keeping the form data in storage.
    const bytes = new TextEncoder().encode(JSON.stringify([accountId, payload]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const key = 'tnm.class-post.' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    const read = () => JSON.parse(localStorage.getItem(key));
    const claim = () => {
      const previous = read();
      const now = Date.now();
      if (previous?.expiresAt > now && /^[a-f0-9-]{36}$/i.test(previous.operationId)) return previous.operationId;
      localStorage.setItem(key, JSON.stringify({ operationId, expiresAt: now + 24 * 60 * 60 * 1000 }));
      return operationId;
    };
    const claimed = navigator.locks ? await navigator.locks.request(key, claim) : claim();
    return {
      operationId: claimed,
      acknowledge() {
        try {
          if (read()?.operationId === claimed) localStorage.removeItem(key);
        } catch { /* An acknowledged post still succeeded. */ }
      },
    };
  } catch {
    return fallback;
  }
}

export function createLearnerActions({ user, getState, refresh }) {
  const operations = new Map();
  const mutate = async (path, body, method = 'POST', headers) => {
    const result = await apiClient(`/api${path}`, { method, body, headers });
    if (!result.ok) return result;
    await refresh(); return { ...result.data, ok: true };
  };
  const guarded = action => async (...args) => { try { return await action(...args); } catch (error) { return { ok: false, error: error.message }; } };
  const payment = async (key, path, input = {}) => {
    if (!operations.has(key)) operations.set(key, crypto.randomUUID());
    const result = await mutate(path, { ...input, operationId: operations.get(key) });
    if (result.ok) operations.delete(key);
    return result.ok ? result : { ...result, error: financialError(result) };
  };
  return {
    postClass: guarded(async input => {
      const snapshot = contextSnapshot();
      const body = classPayload(input, getState());
      const pending = await pendingClassPost(user.id, body);
      if (!snapshotCurrent(snapshot)) return contextError();
      const result = await mutate('/classes', { ...body, operationId: pending.operationId });
      if (!result.ok) return result;
      if (result.id) pending.acknowledge();
      return { ...result, postId: result.id };
    }),
    createRequest: guarded(async input => {
      const state = getState();
      if (!input.offeringId) throw new Error('Chọn một lớp do gia sư công bố.');
      const scheduleSlotIds = input.proposals.map(row => row.id);
      if (!scheduleSlotIds.length || scheduleSlotIds.some(id => !id)) throw new Error('Chọn lịch đề xuất của lớp từ máy chủ.');
      const format = toApiFormat(input.formats[0]);
      const addressId = state.learnerProfile?.default_address_id;
      if (format === 'in_person' && !addressId) throw new Error('Cập nhật địa chỉ trong hồ sơ trước khi gửi yêu cầu trực tiếp.');
      return mutate('/requests', { operationId: input.operationId, offeringId: input.offeringId, scheduleSlotIds, format, goal: input.goal, ...(format === 'in_person' ? { addressId } : {}) });
    }),
    fundRequest: guarded(async (id, input) => {
      if (!getState().requests.some(row => row.id === id && row.learnerId === user.id)) throw new Error('Không tìm thấy yêu cầu thuộc tài khoản.');
      if (input?.paymentConsent !== true) throw new Error('Cần xác nhận giữ toàn bộ học phí.');
      return payment(`fund:${id}`, `/requests/${id}/fund`);
    }),
    selectProposal: guarded(async (id, classId, input) => {
      const state = getState(), selectedClassId = classId || state.proposals.find(item => item.id === id)?.classPostId;
      if (!state.classPosts.some(row => row.id === selectedClassId && row.learnerId === user.id)) throw new Error('Không tìm thấy lớp thuộc tài khoản.');
      if (input?.paymentConsent !== true) throw new Error('Cần xác nhận giữ toàn bộ học phí trước khi chọn gia sư.');
      return payment(`application:${id}`, `/classes/${selectedClassId}/applications/${id}/accept`, { paymentConsent: true });
    }),
    rejectProposal: guarded(async (id, classId) => {
      const state = getState(), selectedClassId = classId || state.proposals.find(item => item.id === id)?.classPostId;
      if (!state.classPosts.some(row => row.id === selectedClassId && row.learnerId === user.id)) throw new Error('Không tìm thấy lớp thuộc tài khoản.');
      return mutate(`/classes/${selectedClassId}/applications/${id}/reject`, {});
    }),
    cancelRequest: guarded(id => mutate(`/requests/${id}/cancel`, {})),
    cancelClass: guarded(id => mutate(`/classes/${id}`, undefined, 'DELETE')),
    editClass: guarded((id, input, editRevision) => mutate(`/classes/${id}`, input, 'PATCH',
      editRevision ? { 'X-Class-Revision': editRevision } : undefined)),
    setSaved: guarded(async update => {
      const previous = getState().savedByAccount[user.id] || [], next = typeof update === 'function' ? update(previous) : update;
      for (const id of new Set([...previous, ...next])) { if (previous.includes(id) === next.includes(id)) continue; const result = await apiClient(`/api/users/me/saved-offerings/${id}`, { method: next.includes(id) ? 'PUT' : 'DELETE', body: {} }); if (!result.ok) return result; }
      await refresh(); return { ok: true };
    }),
    submitLearnerReview: guarded((id, input) => mutate(`/lessons/${id}/review`, { operationId: input.operationId, rating: input.rating, ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}) })),
  };
}
