export type TutorTier = 0 | 1 | 2 | 3;
export interface TutorRankState {
  tier: TutorTier;
  qualifiedWeeksSinceTierChange: number;
  evaluatedPeriods: Array<{ id: string; assessment: string }>;
  evaluatedCourseIds: string[];
}
export interface TutorCoursePeriod {
  id: string;
  contractWeeks: 4;
  courses: Array<{
    id: string;
    finalized: boolean;
    friendlyBadge: boolean;
    orderlyBadge: boolean;
    dedicatedBadge: boolean;
  }>;
}

// Only server-derived, closed four-week cohorts may reach this policy; cohort boundaries are not chosen here.
export function advanceTutorRank(state: TutorRankState, period: TutorCoursePeriod) {
  if (!Number.isInteger(state.tier) || state.tier < 0 || state.tier > 3
    || !Number.isSafeInteger(state.qualifiedWeeksSinceTierChange) || state.qualifiedWeeksSinceTierChange < 0
    || state.qualifiedWeeksSinceTierChange % 4 !== 0
    || new Set(state.evaluatedPeriods.map(row => row.id)).size !== state.evaluatedPeriods.length
    || new Set(state.evaluatedCourseIds).size !== state.evaluatedCourseIds.length) {
    throw new RangeError('Invalid tutor rank history');
  }
  if (!period.id.trim() || period.contractWeeks !== 4 || period.courses.length === 0
    || new Set(period.courses.map(course => course.id)).size !== period.courses.length
    || period.courses.some(course => !course.id.trim() || course.finalized !== true
      || [course.friendlyBadge, course.orderlyBadge, course.dedicatedBadge].some(value => typeof value !== 'boolean'))) {
    throw new RangeError('Finalized four-week course assessments required');
  }
  const courses = [...period.courses].sort((a, b) => a.id.localeCompare(b.id));
  const assessment = JSON.stringify(courses.map(course => [course.id, course.friendlyBadge, course.orderlyBadge, course.dedicatedBadge]));
  const previous = state.evaluatedPeriods.find(row => row.id === period.id);
  if (previous) {
    if (previous.assessment !== assessment) throw new RangeError('Conflicting course period replay');
    return { state, change: null };
  }
  if (courses.some(course => state.evaluatedCourseIds.includes(course.id))) throw new RangeError('Course already evaluated');
  const qualified = courses.every(course => course.friendlyBadge && course.orderlyBadge && course.dedicatedBadge);
  const progress = state.qualifiedWeeksSinceTierChange;
  const demote = !qualified && progress === 0 && state.tier > 0;
  const weeks = qualified ? progress + 4 : 0;
  if (!Number.isSafeInteger(weeks)) throw new RangeError('Tutor rank progress overflow');
  const promote = qualified && state.tier < 3 && weeks >= [8, 16, 24][state.tier]!;
  return {
    state: {
      tier: (state.tier + (promote ? 1 : demote ? -1 : 0)) as TutorTier,
      qualifiedWeeksSinceTierChange: promote ? 0 : weeks,
      evaluatedPeriods: [...state.evaluatedPeriods, { id: period.id, assessment }],
      evaluatedCourseIds: [...state.evaluatedCourseIds, ...courses.map(course => course.id)],
    },
    change: promote ? 'promoted' as const : demote ? 'demoted' as const : !qualified && progress > 0 ? 'streak_reset' as const : null,
  };
}

function money(value: string) {
  if (!/^(0|[1-9]\d*)$/.test(value)) throw new RangeError('Canonical nonnegative integer money required');
  return BigInt(value);
}

// Dates are server business-calendar dates; income cutoff and funding are deliberately not inferred here.
export function nextAnnualRewardReviewDate(qualifiedOn: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(qualifiedOn)) throw new RangeError('Calendar date required');
  const date = new Date(`${qualifiedOn}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== qualifiedOn) throw new RangeError('Invalid calendar date');
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2199) throw new RangeError('Unsupported reward year');
  return ['01-01', '03-01', '06-01', '09-01'].map(day => `${year}-${day}`).find(day => day >= qualifiedOn) ?? `${year + 1}-01-01`;
}

// Fractional minor units remain exact and unposted; neither rounding nor a funding source is implied.
export function teachingCycleTutorReward(eligibleIncomeMinor: string) {
  return { numeratorMinor: (money(eligibleIncomeMinor) * 20n).toString(), denominator: '100', rateBps: 2000, payable: false };
}

export function verifiedNoShowPenalty(eligibleTutorIncomeMinor: string, verifiedCount: number, previouslyPostedMinor = '0') {
  if (!Number.isSafeInteger(verifiedCount) || verifiedCount < 0) throw new RangeError('Verified no-show count required');
  const income = money(eligibleTutorIncomeMinor);
  const rateBps = verifiedCount >= 5 ? 5000 : verifiedCount >= 3 ? 1000 : 0;
  const incrementalRateBps = verifiedCount === 3 ? 1000 : verifiedCount === 5 ? 4000 : 0;
  const total = income * BigInt(rateBps), incremental = income * BigInt(incrementalRateBps);
  const paid = money(previouslyPostedMinor) * 10000n;
  const outstanding = total > paid ? total - paid : 0n;
  return { totalRateBps: rateBps, incrementalRateBps,
    totalNumeratorMinor: total.toString(), incrementalNumeratorMinor: incremental.toString(),
    totalExactAmountMinor: total % 10000n === 0n ? (total / 10000n).toString() : null,
    incrementalExactAmountMinor: incremental % 10000n === 0n ? (incremental / 10000n).toString() : null,
    outstandingNumeratorMinor: outstanding.toString(),
    outstandingExactAmountMinor: outstanding % 10000n === 0n ? (outstanding / 10000n).toString() : null,
    reconciliationRequired: paid > total,
    beneficiary: 'course_learner' as const, denominator: '10000', payable: false };
}
