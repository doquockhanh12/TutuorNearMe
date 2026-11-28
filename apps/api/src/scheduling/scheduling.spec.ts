import { describe, expect, it } from 'vitest';
import { assertMicrobatchReady, expandFourWeekSchedule, microbatchForArrival, SchedulingError, solveSchedulingBatch, type SchedulingCandidate, type SchedulingSession } from './scheduling.js';

const date = (value: string) => new Date(value);
const slot = (start: string, end: string, locationId: string | null = 'site-a'): SchedulingSession => ({ startsAt: date(start), endsAt: date(end), locationId });
const session = (hour: number, locationId: string | null = 'site-a') => slot(`2030-01-07T${String(hour).padStart(2, '0')}:00:00Z`, `2030-01-07T${String(hour + 1).padStart(2, '0')}:00:00Z`, locationId);
const candidate = (id: string, income: bigint, sessions = [session(9)], learnerId = `learner-${id}`): SchedulingCandidate => ({ id, learnerId, expectedTutorNetIncome: income, sessions });
const solve = (candidates: SchedulingCandidate[], overrides: Partial<Parameters<typeof solveSchedulingBatch>[0]> = {}) => solveSchedulingBatch({ candidates, tutorCommitments: [], learnerCommitments: {}, travelSeconds: () => undefined, ...overrides });
const expectCode = (run: () => unknown, code: SchedulingError['code']) => {
  try { run(); throw new Error('Expected failure'); } catch (error) { expect(error).toBeInstanceOf(SchedulingError); expect((error as SchedulingError).code).toBe(code); }
};

describe('four-week recurrence', () => {
  it('uses nearest future local weekly occurrence and returns exactly four weeks per slot', () => {
    const result = expandFourWeekSchedule({ timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [
      { weekday: 1, startsAt: '09:00', sessionMinutes: 60, sourceId: 'monday' },
      { weekday: 3, startsAt: '09:00', sessionMinutes: 60, sourceId: 'wednesday' },
    ] }, date('2030-01-07T02:00:00Z'));
    expect(result).toHaveLength(8);
    expect(result[0].startsAt.toISOString()).toBe('2030-01-09T02:00:00.000Z');
    expect(result.filter(item => item.sourceId === 'monday').map(item => item.startsAt.toISOString())).toEqual([
      '2030-01-14T02:00:00.000Z', '2030-01-21T02:00:00.000Z', '2030-01-28T02:00:00.000Z', '2030-02-04T02:00:00.000Z',
    ]);
  });

  it('preserves local time across DST rather than adding 168 UTC hours', () => {
    const result = expandFourWeekSchedule({ timezone: 'America/New_York', weeklySlots: [{ weekday: 1, startsAt: '09:00', sessionMinutes: 60 }] }, date('2026-03-01T00:00:00Z'));
    expect(result.map(item => item.startsAt.toISOString())).toEqual([
      '2026-03-02T14:00:00.000Z', '2026-03-09T13:00:00.000Z', '2026-03-16T13:00:00.000Z', '2026-03-23T13:00:00.000Z',
    ]);
  });

  it.each([
    ['2026-03-01T00:00:00Z', '02:30'],
    ['2026-10-25T00:00:00Z', '01:30'],
  ])('fails closed on nonexistent or ambiguous local recurrence (%s)', (now, startsAt) => {
    expectCode(() => expandFourWeekSchedule({ timezone: 'America/New_York', weeklySlots: [{ weekday: 7, startsAt, sessionMinutes: 60 }] }, date(now)), 'INVALID_SCHEDULE');
  });

  it('rejects duplicate/overlapping weekly templates and invalid timezone', () => {
    const weeklySlots = [{ weekday: 1, startsAt: '09:00', sessionMinutes: 60 }];
    expectCode(() => expandFourWeekSchedule({ timezone: 'Asia/Ho_Chi_Minh', weeklySlots: [...weeklySlots, ...weeklySlots] }, date('2030-01-01T00:00:00Z')), 'INVALID_SCHEDULE');
    expectCode(() => expandFourWeekSchedule({ timezone: 'invented/zone', weeklySlots }, date('2030-01-01T00:00:00Z')), 'INVALID_SCHEDULE');
  });
});

describe('fixed tutor microbatches', () => {
  it('keeps five same-window arrivals together without extending the close', () => {
    const initial = microbatchForArrival(new Date(10_000), null);
    for (const offset of [1, 100, 500, 999]) {
      const next = microbatchForArrival(new Date(10_000 + offset), initial);
      expect(next.joinsExisting).toBe(true);
      expect(next.closesAt.getTime()).toBe(11_000);
    }
  });

  it('uses the half-open 999/1000 millisecond boundary', () => {
    const batch = microbatchForArrival(new Date(10_000), null);
    expect(microbatchForArrival(new Date(10_999), batch).joinsExisting).toBe(true);
    const following = microbatchForArrival(new Date(11_000), batch);
    expect(following.joinsExisting).toBe(false);
    expect(following.openedAt.getTime()).toBe(11_000);
    expect(following.closesAt.getTime()).toBe(12_000);
  });

  it('waits for close and enforces FCFS across batches', () => {
    const batch = microbatchForArrival(new Date(10_000), null);
    expectCode(() => assertMicrobatchReady(batch, new Date(10_999), false), 'BATCH_NOT_READY');
    expectCode(() => assertMicrobatchReady(batch, new Date(12_000), true), 'BATCH_OUT_OF_ORDER');
    expect(() => assertMicrobatchReady(batch, new Date(11_000), false)).not.toThrow();
  });
});

describe('exact bounded batch scheduling', () => {
  it('accepts a single feasible request', () => {
    const result = solve([candidate('a', 100n)]);
    expect(result.winnerIds).toEqual(['a']);
    expect(result.totalExpectedTutorNetIncome).toBe(100n);
    expect(result.provenOptimal).toBe(true);
  });

  it('optimizes five simultaneous candidates as one set with deterministic ties', () => {
    const candidates = ['e', 'd', 'c', 'b', 'a'].map(id => candidate(id, 100n));
    expect(solve(candidates).winnerIds).toEqual(['a']);
    expect(solve([...candidates].reverse()).winnerIds).toEqual(['a']);
  });

  it('proves a medium batch optimum across six independent conflict groups', () => {
    const candidates = Array.from({ length: 6 }, (_, group) => Array.from({ length: 4 }, (_, rank) =>
      candidate(`g${group}-${rank}`, BigInt((rank + 1) * 100 + group), [session(9 + group)]))).flat();
    const result = solve(candidates, { timeoutMs: 5000 });
    expect(result.winnerIds).toEqual(['g0-3', 'g1-3', 'g2-3', 'g3-3', 'g4-3', 'g5-3']);
    expect(result.totalExpectedTutorNetIncome).toBe(2415n);
    expect(result.provenOptimal).toBe(true);
  });

  it('maximizes exact net income instead of accepted request count or gross fee', () => {
    const expensive = candidate('a', 90071992547409930n, [slot('2030-01-07T09:00:00Z', '2030-01-07T11:00:00Z')]);
    const cheap1 = candidate('b', 40035996273704965n, [session(9)]);
    const cheap2 = candidate('c', 40035996273704965n, [session(10)]);
    expect(solve([cheap1, cheap2, expensive]).winnerIds).toEqual(['a']);
    expect(solve([cheap1, cheap2, { ...expensive, expectedTutorNetIncome: 70071992547409930n }]).winnerIds).toEqual(['b', 'c']);
  });

  it('checks conflicts against tutor and learner commitments in the fourth week', () => {
    const sessions = expandFourWeekSchedule({ timezone: 'UTC', weeklySlots: [{ weekday: 1, startsAt: '09:00', sessionMinutes: 60 }] }, date('2030-01-01T00:00:00Z')).map(item => ({ ...item, locationId: 'site-a' }));
    const item = candidate('a', 100n, sessions);
    expect(solve([item], { tutorCommitments: [sessions[3]] }).winnerIds).toEqual([]);
    expect(solve([item], { learnerCommitments: { 'learner-a': [sessions[3]] } }).winnerIds).toEqual([]);
    const competitor = candidate('b', 200n, [sessions[3]]);
    expect(solve([item, competitor]).winnerIds).toEqual(['b']);
  });

  it('uses trusted directional travel and checks exact end+travel boundary', () => {
    const a = candidate('a', 100n, [session(9, 'a')]);
    const b = candidate('b', 200n, [session(11, 'b')]);
    expect(solve([a, b], { travelSeconds: (from, to) => from === 'a' && to === 'b' ? 3600 : undefined }).winnerIds).toEqual(['a', 'b']);
    expect(solve([a, b], { travelSeconds: () => 3601 }).winnerIds).toEqual(['b']);
  });

  it('checks the fourth week travel transition before selecting a full class', () => {
    const sessions = expandFourWeekSchedule({ timezone: 'UTC', weeklySlots: [{ weekday: 1, startsAt: '09:00', sessionMinutes: 60 }] }, date('2030-01-01T00:00:00Z')).map(item => ({ ...item, locationId: 'a' }));
    const last = sessions[3];
    const commitment = { startsAt: new Date(last.endsAt.getTime() + 3_600_000), endsAt: new Date(last.endsAt.getTime() + 7_200_000), locationId: 'b' };
    expect(solve([candidate('a', 100n, sessions)], { tutorCommitments: [commitment], travelSeconds: () => 3601 }).winnerIds).toEqual([]);
  });

  it('fails closed for missing routes or unknown physical locations', () => {
    expectCode(() => solve([candidate('a', 100n, [session(9, 'a')]), candidate('b', 200n, [session(11, 'b')])]), 'TRAVEL_DATA_UNAVAILABLE');
    expectCode(() => solve([candidate('a', 100n, [session(9, null)]), candidate('b', 200n, [session(11, null)])], { travelSeconds: () => 0 }), 'TRAVEL_DATA_UNAVAILABLE');
  });

  it.each([
    ['online to online', true, true],
    ['home to online', false, true],
    ['online to home', true, false],
  ])('requires a 15-minute Tutor gap for %s without routing', (_label, fromOnline, toOnline) => {
    const end = date('2030-01-07T10:00:00Z');
    const before = { startsAt: date('2030-01-07T09:00:00Z'), endsAt: end,
      locationId: fromOnline ? null : 'home-a', online: fromOnline };
    for (const [gap, accepted] of [[899_999, false], [900_000, true], [900_001, true]] as const) {
      const after = { startsAt: new Date(end.getTime() + gap), endsAt: new Date(end.getTime() + gap + 3_600_000),
        locationId: toOnline ? null : 'home-b', online: toOnline };
      const routes: string[] = [];
      const result = solve([candidate('after', 100n, [after])], { tutorCommitments: [before],
        travelSeconds: (from, to) => { routes.push(`${from}->${to}`); return undefined; } });
      expect(result.winnerIds).toEqual(accepted ? ['after'] : []);
      expect(routes).toEqual([]);
    }
  });

  it('routes consecutive home lessons using actual directional travel, without a blanket 15-minute gap', () => {
    const a = candidate('a', 10n, [slot('2030-01-07T09:00:00Z', '2030-01-07T10:00:00Z', 'a')]);
    const b = candidate('b', 20n, [slot('2030-01-07T10:10:00Z', '2030-01-07T11:10:00Z', 'b')]);
    expect(solve([a, b], { travelSeconds: () => 600 }).winnerIds).toEqual(['a', 'b']);
    expect(solve([a, b], { travelSeconds: () => 601 }).winnerIds).toEqual(['b']);
  });

  it('does not route across an intervening online lesson', () => {
    const a = candidate('a', 10n, [slot('2030-01-07T09:00:00Z', '2030-01-07T10:00:00Z', 'a')]);
    const online = candidate('b', 10n, [{ ...slot('2030-01-07T10:15:00Z', '2030-01-07T11:00:00Z', null), online: true }]);
    const c = candidate('c', 10n, [slot('2030-01-07T11:15:00Z', '2030-01-07T12:00:00Z', 'c')]);
    const routes: string[] = [];
    expect(solve([a, online, c], { travelSeconds: (from, to) => { routes.push(`${from}->${to}`); return undefined; } }).winnerIds)
      .toEqual(['a', 'b', 'c']);
    expect(routes).toEqual([]);
  });

  it('preserves unrelated existing travel edges when inserting a feasible lesson', () => {
    const commitments = [session(8, 'a'), session(12, 'a'), session(16, 'b'), session(18, 'c')];
    const inserted = candidate('new', 100n, [session(10, 'a')]);
    const routes: string[] = [];
    const result = solve([inserted], { tutorCommitments: commitments, travelSeconds: (from, to) => { routes.push(`${from}->${to}`); return undefined; } });
    expect(result.winnerIds).toEqual(['new']);
    expect(routes).toEqual([]);
    expect(commitments.map(slot => slot.locationId)).toEqual(['a', 'a', 'b', 'c']);
  });

  it.each(['before', 'after'])('still fails closed for an unknown %s insertion route', side => {
    const commitments = [session(8, side === 'before' ? 'b' : 'a'), session(12, side === 'after' ? 'b' : 'a'), session(16, 'c')];
    expectCode(() => solve([candidate('new', 100n, [session(10, 'a')])], { tutorCommitments: commitments }), 'TRAVEL_DATA_UNAVAILABLE');
  });

  it('evaluates consecutive travel without assuming a metric matrix', () => {
    const a = candidate('a', 10n, [session(9, 'a')]);
    const b = candidate('b', 10n, [session(11, 'b')]);
    const c = candidate('c', 10n, [session(13, 'c')]);
    expect(solve([a, b, c], { travelSeconds: (from, to) => from === 'a' && to === 'c' ? 24 * 3600 : 1 }).winnerIds).toEqual(['a', 'b', 'c']);
  });

  it('retries a technical interruption before a complete feasible plan has been found', () => {
    const candidates = [candidate('a', 100n), candidate('b', 200n)];
    let tick = 0;
    expectCode(() => solve(candidates, { now: () => tick++, timeoutMs: 2 }), 'SCHEDULING_TIMEOUT');
    expectCode(() => solve(candidates, { maxNodes: 1 }), 'SCHEDULING_RESOURCE_LIMIT');
    expectCode(() => solve(candidates, { maxCandidates: 1 }), 'SCHEDULING_RESOURCE_LIMIT');
    expect(solve(candidates).winnerIds).toEqual(['b']);
    expect(solve(candidates).winnerIds).toEqual(['b']);
  });

  it('retains the verified incumbent if the time or node budget expires before proving optimality', () => {
    const candidates = [candidate('a', 100n), candidate('b', 200n)];
    let tick = 0;
    for (const limits of [{ maxNodes: 6 }, { timeoutMs: 7, now: () => tick++ }]) {
      expect(solve(candidates, limits)).toMatchObject({
        winnerIds: ['a'], totalExpectedTutorNetIncome: 100n, provenOptimal: false,
      });
    }
  });

  it('keeps a feasible class with zero expected income at a 100% platform fee', () => {
    expect(solve([candidate('a', 0n)])).toMatchObject({
      winnerIds: ['a'], totalExpectedTutorNetIncome: 0n, provenOptimal: true,
    });
  });

  it('does not mutate immutable snapshots', () => {
    const item = candidate('a', 100n);
    Object.freeze(item.sessions); Object.freeze(item);
    expect(() => solve(Object.freeze([item]) as unknown as SchedulingCandidate[])).not.toThrow();
  });

  it('allows a learner zero gap on either side but rejects real overlaps without routing the learner', () => {
    const item = candidate('a', 100n, [session(11, 'B')], 'learner');
    for (const neighbor of [session(10, 'A'), session(12, 'C')]) {
      const routes: string[] = [];
      const travelSeconds = (from: string, to: string) => { routes.push(`${from}->${to}`); return undefined; };
      expect(solve([item], { learnerCommitments: { learner: [neighbor] }, travelSeconds }).winnerIds).toEqual(['a']);
      expect(routes).toEqual([]);
    }
    for (const overlap of [slot('2030-01-07T10:00:00Z', '2030-01-07T11:00:00.001Z'),
      slot('2030-01-07T11:59:59.999Z', '2030-01-07T13:00:00Z')])
      expect(solve([item], { learnerCommitments: { learner: [overlap] } }).winnerIds).toEqual([]);
  });
});
