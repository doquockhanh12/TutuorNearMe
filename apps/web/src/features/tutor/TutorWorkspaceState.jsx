import { createContext, useContext, useEffect, useState } from 'react';
import { initialRequests } from '../../data/tutorDashboard.js';
import { dashboardRequests } from '../../data/tutorDashboardReference.js';
import { tutorProfiles } from '../../data/tutorProfiles.js';
import { tutors } from '../../data/tutors.js';
import { acceptanceResult, seedLessons, proposedLessons, weekDates, localDateKey, CANONICAL_TUTOR_ID, migrateWorkspaceV2, normalizeRanges, normalizeSessionMinutes, isValidAvailability, isValidProposal, subtractLessons, overlaps, selectPublicTutorSchedule, availabilityLabels, rangesSummary } from '../../data/tutorSchedule.js';

const Context = createContext(null);
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } }
function initialState() {
  const current = read('tnm.tutor.workspace.v3', null);
  const duration = normalizeSessionMinutes(read('tnm.tutorProfile', {}).sessionMinutes);
  if (current && Array.isArray(current.availability) && Array.isArray(current.lessons) && Array.isArray(current.requests)) {
    return { ...current, version: 3, lessons: current.lessons.map((lesson) => ({ ...lesson, tutorId: lesson.tutorId || CANONICAL_TUTOR_ID })), availability: normalizeRanges(current.availability), settings: { ...current.settings, [CANONICAL_TUTOR_ID]: { sessionMinutes: normalizeSessionMinutes(current.settings?.[CANONICAL_TUTOR_ID]?.sessionMinutes ?? duration) } } };
  }
  const legacy = read('tnm.tutor.workspace.v2', null);
  if (legacy) return migrateWorkspaceV2(legacy, duration);
  const originals = read('tnm.tutorRequests', initialRequests);
  const references = read('tnm.tutor.referenceRequests.v1', dashboardRequests);
  const requests = [...initialRequests.map((item) => ({ ...item, status: originals.find((old) => old.id === item.id)?.status || item.status })), ...dashboardRequests.map((item) => ({ ...item, status: references.find((old) => old.id === item.id)?.status || item.status }))];
  const dates = weekDates();
  const lessons = seedLessons(dates);
  requests.filter((request) => request.status === 'accepted').forEach((request) => {
    proposedLessons(request, dates).forEach((lesson) => { if (!lessons.some((item) => overlaps(item, lesson))) lessons.push(lesson); });
  });
  const periods = { morning: [420, 720], afternoon: [720, 1020], evening: [1020, 1320] };
  const availability = read('tnm.tutor.scheduleChecks.v1', []).flatMap((key) => {
    const [period, day] = key.split('-');
    const range = periods[period]; const date = dates[Number(day)];
    if (!range || !date) return [];
    return [{ id: 'daypart-' + key, tutorId: CANONICAL_TUTOR_ID, date: localDateKey(date), start: range[0], end: range[1] }];
  });
  return { version: 3, requests, lessons, availability: subtractLessons(availability, lessons), settings: { [CANONICAL_TUTOR_ID]: { sessionMinutes: duration } } };
}
export function TutorWorkspaceProvider({ children }) {
  const [state, setState] = useState(initialState);
  useEffect(() => { try { localStorage.setItem('tnm.tutor.workspace.v3', JSON.stringify(state)); } catch { /* Browser storage may be unavailable. */ } }, [state]);
  const decide = (id, status) => {
    if (status === 'accepted') {
      const result = acceptanceResult(state, id);
      if (result.error) return result.error;
      setState(result.state);
      return '';
    }
    setState((current) => ({ ...current, requests: current.requests.map((request) => request.id === id && request.status === 'pending' ? { ...request, status } : request) }));
    return '';
  };
  const saveAvailability = (ranges, duration) => {
    const next = normalizeRanges(ranges);
    if (next.length !== ranges.length || next.some((range) => {
      const unchanged = state.availability.some((old) => old.id === range.id && old.date === range.date && old.start === range.start && old.end === range.end);
      return (!unchanged && !isValidAvailability(range, next, state.lessons, range.id)) || next.some((other) => other !== range && overlaps(other, range)) || state.lessons.some((lesson) => lesson.status !== 'cancelled' && overlaps(lesson, range));
    })) return 'Không thể lưu: khoảng thời gian không hợp lệ hoặc trùng lịch. Lịch nháp được giữ để bạn chỉnh sửa.';
    setState((current) => ({ ...current, availability: next, settings: duration === undefined ? current.settings : { ...current.settings, [CANONICAL_TUTOR_ID]: { sessionMinutes: normalizeSessionMinutes(duration) } } }));
    return '';
  };
  const setSessionMinutes = (duration) => setState((current) => ({ ...current, settings: { ...current.settings, [CANONICAL_TUTOR_ID]: { sessionMinutes: normalizeSessionMinutes(duration) } } }));
  const completeLesson = (id) => setState((current) => ({ ...current, lessons: current.lessons.map((lesson) => lesson.id === id ? { ...lesson, status: 'completed' } : lesson) }));
  const saveLessonNotes = (id, notes) => setState((current) => ({ ...current, lessons: current.lessons.map((lesson) => lesson.id === id ? { ...lesson, notes } : lesson) }));
  return <Context.Provider value={{ ...state, sessionMinutes: normalizeSessionMinutes(state.settings?.[CANONICAL_TUTOR_ID]?.sessionMinutes), decide, saveAvailability, setSessionMinutes, completeLesson, saveLessonNotes }}>{children}</Context.Provider>;
}
function useContextState() { const value = useContext(Context); if (!value) throw new Error('Scheduling workspace provider missing'); return value; }
export default function useTutorWorkspace() { return useContextState(); }
// Public hooks deliberately project only bookable scheduling information.
export function usePublicTutorSchedule(tutor, dates = weekDates()) {
  return selectPublicTutorSchedule(useContextState(), tutor, dates, tutorProfiles[tutor.id]?.duration);
}
export function useTutorProposalValidation(tutor) {
  const state = useContextState();
  const sessionMinutes = selectPublicTutorSchedule(state, tutor, weekDates(), tutorProfiles[tutor.id]?.duration).sessionMinutes;
  return { sessionMinutes, validProposal: (proposal, selected = []) => isValidProposal(proposal, selectPublicTutorSchedule(state, tutor, weekDates(0, new Date(proposal.date + 'T12:00:00')), tutorProfiles[tutor.id]?.duration).ranges, sessionMinutes, selected) };
}
export function useScheduledTutors() {
  const state = useContextState();
  return tutors.map((tutor) => {
    const { ranges, sessionMinutes } = selectPublicTutorSchedule(state, tutor, weekDates(), tutorProfiles[tutor.id]?.duration);
    return { ...tutor, sessionMinutes, availability: availabilityLabels(ranges), scheduleSummary: rangesSummary(ranges) };
  });
}
