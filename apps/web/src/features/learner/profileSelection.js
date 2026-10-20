import { isValidProposal, localDateKey, mergeAdjacentRanges, normalizeSessionMinutes } from '../../data/tutorSchedule.js';

// Offer complete sessions anchored to the beginning of each saved free range.
export function bookableSessions(ranges, duration) {
  const minutes = normalizeSessionMinutes(duration);
  return mergeAdjacentRanges(ranges).flatMap((range) => {
    const sessions = [];
    for (let start = range.start; start + minutes <= range.end; start += minutes) {
      const proposal = { date: range.date, start, end: start + minutes };
      if (isValidProposal(proposal, [range], minutes)) sessions.push(proposal);
    }
    return sessions;
  });
}

export { isValidProposal, proposalLabel, proposalLabel as concreteScheduleLabel } from '../../data/tutorSchedule.js';
export function removeSelectedProposal(proposals, target) {
  if (target.id) return proposals.filter(proposal => proposal.id !== target.id);
  return proposals.filter((proposal) => proposal.date !== target.date || proposal.start !== target.start || proposal.end !== target.end);
}

export function offeringProposalRanges(schedule, dates) {
  return (schedule?.weeklySlots || []).flatMap(slot => {
    const date = dates.find(value => (value.getDay() || 7) === slot.weekday);
    const start = Number(slot.startsAt.slice(0, 2)) * 60 + Number(slot.startsAt.slice(3));
    return date ? [{ id: slot.id, date: localDateKey(date), start, end: start + slot.sessionMinutes,
      weekday: slot.weekday, timezone: schedule.timezone }] : [];
  });
}
