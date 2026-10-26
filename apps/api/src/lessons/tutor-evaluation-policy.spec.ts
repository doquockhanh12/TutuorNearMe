import { describe, expect, it } from 'vitest';
import { advanceTutorRank, teachingCycleTutorReward, nextAnnualRewardReviewDate, verifiedNoShowPenalty, type TutorRankState, type TutorCoursePeriod, type TutorTier } from './tutor-evaluation-policy.js';

const initial = (tier: TutorTier = 0, progress = 0): TutorRankState => ({
  tier, qualifiedWeeksSinceTierChange: progress, evaluatedPeriods: [], evaluatedCourseIds: [],
});
const period = (id: string, qualified = true): TutorCoursePeriod => ({
  id, contractWeeks: 4, courses: [{ id: id + '-course', finalized: true, friendlyBadge: qualified, orderlyBadge: true, dedicatedBadge: true }],
});
const periods = (state: TutorRankState, n: number, prefix: string) => {
  for (let i = 0; i < n; i++) state = advanceTutorRank(state, period(prefix + '-' + i)).state;
  return state;
};

describe('Approved four-week course rank policy and exact unposted money', () => {
  it('promotes at 8/24/48 qualified weeks in four-week increments without changing the original history', () => {
    const original = initial();
    let state = periods(original, 1, 'first');
    expect(state).toMatchObject({ tier: 0, qualifiedWeeksSinceTierChange: 4 });
    state = periods(state, 1, 'elite');
    expect(state).toMatchObject({ tier: 1, qualifiedWeeksSinceTierChange: 0 });
    state = periods(state, 3, 'inspiring-progress');
    expect(state).toMatchObject({ tier: 1, qualifiedWeeksSinceTierChange: 12 });
    state = periods(state, 1, 'inspiring');
    expect(state).toMatchObject({ tier: 2, qualifiedWeeksSinceTierChange: 0 });
    state = periods(state, 5, 'year-progress');
    expect(state).toMatchObject({ tier: 2, qualifiedWeeksSinceTierChange: 20 });
    state = periods(state, 1, 'year');
    expect(state).toMatchObject({ tier: 3, qualifiedWeeksSinceTierChange: 0 });
    expect(original).toEqual(initial());
    expect(state.evaluatedPeriods).toHaveLength(12);
  });
  for (const tier of [1, 2, 3] as const) {
    it('resets progress before demoting tier ' + tier + ' on the next failed period', () => {
      const first = advanceTutorRank(initial(tier, 4), period('first-failure', false));
      expect(first).toMatchObject({ change: 'streak_reset', state: { tier, qualifiedWeeksSinceTierChange: 0 } });
      const second = advanceTutorRank(first.state, period('second-failure', false));
      expect(second).toMatchObject({ change: 'demoted', state: { tier: tier - 1, qualifiedWeeksSinceTierChange: 0 } });
      expect(advanceTutorRank(second.state, period('second-failure', false)).state).toBe(second.state);
    });
  }
  it('counts several concurrent courses as four weeks and fails the whole period if any badge is missing', () => {
    const concurrent = period('concurrent');
    concurrent.courses.push({ ...concurrent.courses[0]!, id: 'second-course' });
    const qualified = advanceTutorRank(initial(), concurrent);
    expect(qualified.state.qualifiedWeeksSinceTierChange).toBe(4);
    for (const badge of ['friendlyBadge', 'orderlyBadge', 'dedicatedBadge'] as const) {
      const failed = structuredClone(concurrent);
      failed.courses[1]![badge] = false;
      expect(advanceTutorRank(initial(2, 4), failed)).toMatchObject({ change: 'streak_reset', state: { tier: 2, qualifiedWeeksSinceTierChange: 0 } });
    }
  });
  it('requires all course assessments finalized and an explicit full four-week contract', () => {
    const unfinished = period('unfinished');
    unfinished.courses[0]!.finalized = false;
    expect(() => advanceTutorRank(initial(), unfinished)).toThrow('Finalized four-week');
    expect(() => advanceTutorRank(initial(), { ...period('empty'), courses: [] })).toThrow();
    const invalid = { ...period('invalid'), contractWeeks: 3 };
    // Runtime input may violate the declared internal type.
    expect(() => advanceTutorRank(initial(), invalid as TutorCoursePeriod)).toThrow();
    expect(() => advanceTutorRank(initial(0, 1), period('weekly'))).toThrow('Invalid tutor rank');
  });
  it('rejects conflicting replays, duplicate courses and recounting a course under another period', () => {
    const event = period('same');
    event.courses.push({ ...event.courses[0]!, id: 'another-course' });
    const state = advanceTutorRank(initial(), event).state;
    expect(advanceTutorRank(state, { ...event, courses: [...event.courses].reverse() }).state).toBe(state);
    expect(() => advanceTutorRank(state, { ...event, courses: event.courses.map(row => ({ ...row, friendlyBadge: false })) })).toThrow('Conflicting');
    expect(() => advanceTutorRank(state, { ...event, id: 'recount' })).toThrow('already evaluated');
    expect(() => advanceTutorRank(initial(), { ...event, courses: [event.courses[0]!, event.courses[0]!] })).toThrow();
  });
  it('requires another 16/24 qualified weeks after demotion and never demotes below zero', () => {
    let state = advanceTutorRank(initial(3), period('failed-year', false)).state;
    expect(state.tier).toBe(2);
    state = periods(state, 5, 'return-year');
    expect(state.tier).toBe(2);
    state = periods(state, 1, 'last-year');
    expect(state.tier).toBe(3);
    state = advanceTutorRank(initial(2), period('failed-inspiring', false)).state;
    expect(periods(state, 3, 'return-inspiring').tier).toBe(1);
    expect(periods(state, 4, 'return-inspiring').tier).toBe(2);
    expect(advanceTutorRank(initial(), period('no-tier', false)).state.tier).toBe(0);
  });
  it.each([
    ['2026-01-01', '2026-01-01'], ['2026-01-02', '2026-03-01'],
    ['2026-03-01', '2026-03-01'], ['2026-03-02', '2026-06-01'],
    ['2026-06-02', '2026-09-01'], ['2026-09-02', '2027-01-01'],
    ['2026-12-31', '2027-01-01'], ['2028-02-29', '2028-03-01'],
  ])('schedules qualification on %s at the next approved review %s', (qualifiedOn, expected) => {
    expect(nextAnnualRewardReviewDate(qualifiedOn)).toBe(expected);
  });
  it('rejects invalid calendar dates instead of normalizing them', () => {
    for (const date of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-1-1', '2026-01-01T12:00Z', '1999-01-01']) {
      expect(() => nextAnnualRewardReviewDate(date)).toThrow();
    }
  });
  it('quotes exact penalties to the course Learner as 10% then another 40%, never 60%', () => {
    expect(verifiedNoShowPenalty('1000000', 2)).toMatchObject({ totalRateBps: 0, incrementalRateBps: 0, totalExactAmountMinor: '0' });
    expect(verifiedNoShowPenalty('1000000', 3)).toMatchObject({ totalRateBps: 1000, incrementalRateBps: 1000, totalExactAmountMinor: '100000', beneficiary: 'course_learner' });
    expect(verifiedNoShowPenalty('1000000', 4)).toMatchObject({ totalRateBps: 1000, incrementalRateBps: 0 });
    expect(verifiedNoShowPenalty('1000000', 5)).toMatchObject({ totalRateBps: 5000, incrementalRateBps: 4000, totalExactAmountMinor: '500000', incrementalExactAmountMinor: '400000', payable: false });
    expect(verifiedNoShowPenalty('1000000', 6).incrementalRateBps).toBe(0);
  });
  it('keeps fractional money exact beyond safe integers without rounding or pretending it was paid', () => {
    expect(teachingCycleTutorReward('90071992547409931')).toEqual({ numeratorMinor: '1801439850948198620', denominator: '100', rateBps: 2000, payable: false });
    expect(verifiedNoShowPenalty('1', 3)).toMatchObject({ totalNumeratorMinor: '1000', totalExactAmountMinor: null, incrementalExactAmountMinor: null, denominator: '10000', payable: false });
    expect(verifiedNoShowPenalty('90071992547409930', 3).totalExactAmountMinor).toBe('9007199254740993');
    for (const value of ['-1', '01', '1.5', '1e5']) expect(() => teachingCycleTutorReward(value)).toThrow();
  });
  it('reconciles target penalty against prior postings after skipped thresholds or changed teaching income', () => {
    expect(verifiedNoShowPenalty('1000000', 4, '0')).toMatchObject({ outstandingExactAmountMinor: '100000', reconciliationRequired: false });
    expect(verifiedNoShowPenalty('1200000', 6, '100000')).toMatchObject({ outstandingExactAmountMinor: '500000' });
    expect(verifiedNoShowPenalty('1200000', 6, '600000')).toMatchObject({ outstandingExactAmountMinor: '0' });
    expect(verifiedNoShowPenalty('1000000', 2, '100000')).toMatchObject({ outstandingExactAmountMinor: '0', reconciliationRequired: true, payable: false });
    expect(() => verifiedNoShowPenalty('100', 3, '-1')).toThrow();
  });
});
