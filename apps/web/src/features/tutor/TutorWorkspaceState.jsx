import { isApiMode } from '../../api/mode.js';
import { offeringProposalRanges } from '../learner/profileSelection.js';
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
  const sessionMinutes = tutor?.selectedOffering?.sessionMinutes || tutor?.offerings?.[0]?.sessionMinutes || null;
  return { ranges: offeringProposalRanges(tutor?.selectedOffering?.schedule || tutor?.schedule, dates), loading: false, error: '', lessons: [], sessionMinutes };
}
export function useTutorProposalValidation(tutor) {
  if (isApiMode()) return { sessionMinutes: tutor?.selectedOffering?.sessionMinutes || tutor?.offerings?.[0]?.sessionMinutes,
    validProposal: (proposal, selected = []) => Boolean(proposal.id) && !selected.some(row => row.id === proposal.id) };
  const state = useDemoDomain();
  const sessionMinutes = tutor.selectedOffering?.sessionMinutes ?? selectPublicTutorSchedule(state, tutor, weekDates(), tutor.sessionMinutes).sessionMinutes;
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
