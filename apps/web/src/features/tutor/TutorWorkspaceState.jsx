import { useEffect, useState } from 'react';
import { isApiMode } from '../../api/mode.js';
import { apiClient } from '../../api/client.js';
import { mapSlot } from '../../api/learner.js';
import { normalizeSessionMinutes, selectPublicTutorSchedule, weekDates, isValidProposal, availabilityLabels, rangesSummary } from '../../data/tutorSchedule.js';
import useDemoDomain, { DemoDomainProvider } from '../domain/DemoDomainContext.jsx';
import { useMemo } from 'react';
import { isFutureSession } from '../../data/tutorSchedule.js';
export const TutorWorkspaceProvider = DemoDomainProvider;
export default function useTutorWorkspace() {
  const state = useDemoDomain();
  const requests = useMemo(() => state.requests.filter((r) => r.tutorId === state.tutorId), [state.requests, state.tutorId]);
  const lessons = useMemo(() => state.lessons.filter((l) => l.tutorId === state.tutorId), [state.lessons, state.tutorId]);
  const availability = useMemo(() => state.availability.filter((r) => r.tutorId === state.tutorId), [state.availability, state.tutorId]);
  return { ...state, requests, lessons, availability,
    sessionMinutes: state.sessionMinutes };
}
export function usePublicTutorSchedule(tutor, dates = weekDates()) {
  if (isApiMode()) return useApiPublicTutorSchedule(tutor, dates);
  return selectPublicTutorSchedule(useDemoDomain(), tutor, dates, tutor.sessionMinutes);
}
function useApiPublicTutorSchedule(tutor, dates) {
  const [result, setResult] = useState({ ranges: [], loading: true, error: '' });
  const from = new Date(dates[0]); from.setHours(0, 0, 0, 0);
  const to = new Date(dates[dates.length - 1]); to.setHours(0, 0, 0, 0); to.setDate(to.getDate() + 1);
  const start = from.toISOString(), end = to.toISOString();
  useEffect(() => {
    let active = true; setResult({ ranges: [], loading: true, error: '' });
    if (!tutor?.id) return () => { active = false; };
    apiClient(`/api/tutors/${tutor.id}/availability?${new URLSearchParams({ from: start, to: end })}`).then(response => {
      if (active) setResult({ ranges: response.ok ? response.data.slots.map(row => ({ ...mapSlot(row), tutorId: tutor.id })) : [], loading: false, error: response.error || '' });
    });
    return () => { active = false; };
  }, [tutor?.id, start, end]);
  return { ...result, lessons: [], sessionMinutes: tutor?.selectedOffering?.sessionMinutes || tutor?.offerings?.[0]?.sessionMinutes || null };
}
export function useTutorProposalValidation(tutor) {
  if (isApiMode()) return { sessionMinutes: tutor?.selectedOffering?.sessionMinutes || tutor?.offerings?.[0]?.sessionMinutes,
    validProposal: (proposal, selected = []) => Boolean(proposal.id) && !selected.some(row => row.id === proposal.id) };
  const state = useDemoDomain();
  const sessionMinutes = selectPublicTutorSchedule(state, tutor, weekDates(), tutor.sessionMinutes).sessionMinutes;
  return { sessionMinutes, validProposal: (proposal, selected = []) => isFutureSession(proposal) && isValidProposal(proposal,
    selectPublicTutorSchedule(state, tutor, weekDates(0, new Date(proposal.date + 'T12:00:00')), tutor.sessionMinutes).ranges, sessionMinutes, selected) };
}
export function useScheduledTutors() {
  const state = useDemoDomain();
  if (isApiMode()) return state.profiles;
  return useMemo(() => {
    return (state.profiles || [])
      .filter((tutor) => (tutor.moderationStatus || 'approved') === 'approved')
      .map((tutor) => {
        const { ranges, sessionMinutes } = selectPublicTutorSchedule(state, tutor, weekDates(), tutor.sessionMinutes);
        return { ...tutor, sessionMinutes, availability: availabilityLabels(ranges), scheduleSummary: rangesSummary(ranges) };
      });
  }, [state]);
}
