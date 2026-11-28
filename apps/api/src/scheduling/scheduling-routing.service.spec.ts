import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEO_MAX_AGE_MS } from '../common/marketplace-distance.service.js';
import type { GeoPoint } from '../common/here-location.service.js';
import { SchedulingRoutingService, type RoutingLocation } from './scheduling-routing.service.js';
import { solveSchedulingBatch, type SchedulingBatchInput, type SchedulingSession } from './scheduling.js';

const base = Date.UTC(2030, 0, 1);
const time = (minutes: number) => new Date(base + minutes * 60_000);
const session = (start: number, end: number, locationId: string): SchedulingSession => ({ startsAt: time(start), endsAt: time(end), locationId });
const locations = (): RoutingLocation[] => ['A', 'B', 'C'].map((id, index) => ({ id, user_id: `owner-${id}`,
  latitude: 10 + index / 10, longitude: 106 + index / 10, updated_at: new Date(base) }));
type Input = Omit<SchedulingBatchInput, 'travelSeconds'>;
const input = (sessions = [session(31, 60, 'B')]): Input => ({ candidates: [{ id: 'candidate', learnerId: 'learner',
  expectedTutorNetIncome: 100n, sessions }], tutorCommitments: [session(0, 30, 'A')], learnerCommitments: {} });
function fixture(config: Record<string, string | undefined> = { SCHEDULING_TRANSPORT_MODE: 'car' }) {
  const here = { isConfigured: vi.fn(() => true), timedMatrix: vi.fn(async (_anchor: GeoPoint | null,
    points: Array<GeoPoint | null>, _departure: Date, _transport: string): Promise<Array<number | null>> => points.map(point => point ? 30 : null)) };
  return { here, service: new SchedulingRoutingService(here as never, new ConfigService(config)) };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(base); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Scheduling routing preparation with exact solver and synthetic HERE adapter', () => {
  it('uses directional routes and the actual end of each departing lesson', async () => {
    const h = fixture();
    const snapshot = input([session(0, 30, 'A'), session(40, 70, 'B'), session(80, 110, 'A')]);
    snapshot.tutorCommitments = [];
    h.here.timedMatrix.mockImplementation(async (anchor, points) => points.map(point => point ? anchor!.lat === 10 ? 111 : 222 : null));
    const travel = await h.service.prepare(snapshot, locations().slice(0, 2));
    expect(travel('A', 'B', time(30))).toBe(111);
    expect(travel('B', 'A', time(70))).toBe(222);
    expect(h.here.timedMatrix.mock.calls.map(([origin, , departure, transport]) => [origin!.lat, departure.toISOString(), transport]))
      .toEqual([[10, time(30).toISOString(), 'car'], [10.1, time(70).toISOString(), 'car']]);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual(['candidate']);
  });

  it('keeps different departure instants separate while reusing routes during solver retries', async () => {
    const h = fixture();
    const snapshot = input([session(0, 30, 'A'), session(40, 70, 'B'), session(80, 110, 'A'), session(120, 150, 'B')]);
    snapshot.tutorCommitments = [];
    h.here.timedMatrix.mockImplementation(async (_anchor, points, departure) => points.map(point => point ? departure.getTime() === time(110).getTime() ? 601 : 600 : null));
    const travel = await h.service.prepare(snapshot, locations().slice(0, 2));
    expect(travel('A', 'B', time(30))).toBe(600);
    expect(travel('A', 'B', time(110))).toBe(601);
    expect(h.here.timedMatrix).toHaveBeenCalledTimes(3);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual([]);
    expect(h.here.timedMatrix).toHaveBeenCalledTimes(3);
  });

  it('checks the inserted lesson against both its preceding and following commitment', async () => {
    const h = fixture(); const snapshot = input([session(40, 70, 'B')]);
    snapshot.tutorCommitments.push(session(80, 110, 'C'));
    const travel = await h.service.prepare(snapshot, locations());
    expect(h.here.timedMatrix.mock.calls.map(([origin, , departure]) => [origin!.lat, departure.toISOString()]))
      .toEqual([[10, time(30).toISOString()], [10.1, time(70).toISOString()]]);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual(['candidate']);
  });

  it.each([[59, true], [60, true], [61, false]])('compares %i raw seconds against an exact one-minute gap', async (seconds, feasible) => {
    const h = fixture(); h.here.timedMatrix.mockImplementation(async (_anchor, points) => points.map(point => point ? seconds as number : null));
    const snapshot = input(); const travel = await h.service.prepare(snapshot, locations());
    expect(travel('A', 'B', time(30))).toBe(seconds);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual(feasible ? ['candidate'] : []);
  });

  it('adds configured seconds exactly once and exposes a provider-free oracle for the later transaction', async () => {
    const h = fixture({ SCHEDULING_TRANSPORT_MODE: 'bicycle', SCHEDULING_TRAVEL_BUFFER_SECONDS: '31' });
    const snapshot = input(); const travel = await h.service.prepare(snapshot, locations());
    expect(travel('A', 'B', time(30))).toBe(61);
    h.here.timedMatrix.mockRejectedValue(new Error('Provider must not run during commit'));
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual([]);
    expect(h.here.timedMatrix).toHaveBeenCalledTimes(1);
    expect(() => travel('A', 'B', time(31))).toThrow();
    expect(() => travel('A', 'B')).toThrow(expect.objectContaining({ code: 'TRAVEL_DATA_UNAVAILABLE' }));
  });

  it('does not round a 59.999-second gap up to a provider 60-second route', async () => {
    const h = fixture(); h.here.timedMatrix.mockResolvedValue([60, 60]);
    const snapshot = input(); snapshot.candidates[0].sessions[0].startsAt = new Date(time(31).getTime() - 1);
    const travel = await h.service.prepare(snapshot, locations());
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual([]);
  });

  it.each([{}, { SCHEDULING_TRANSPORT_MODE: 'airplane' },
    { SCHEDULING_TRANSPORT_MODE: 'car', SCHEDULING_TRAVEL_BUFFER_SECONDS: '-1' },
    { SCHEDULING_TRANSPORT_MODE: 'car', SCHEDULING_TRAVEL_BUFFER_SECONDS: '0.5' },
    { SCHEDULING_TRANSPORT_MODE: 'car', SCHEDULING_TRAVEL_BUFFER_SECONDS: '9007199254740991' },
  ])('fails closed without validated transport/buffer configuration %j', async config => {
    const h = fixture(config);
    await expect(h.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
    expect(h.here.timedMatrix).not.toHaveBeenCalled();
  });

  it.each(['missing', 'null', 'invalid', 'stale', 'invalid_timestamp'] as const)('rejects %s origin coordinates before calling HERE', async invalid => {
    const h = fixture(); let rows = locations();
    if (invalid === 'missing') rows = rows.filter(row => row.id !== 'A');
    if (invalid === 'null') rows[0].latitude = null;
    if (invalid === 'invalid') rows[0].latitude = NaN;
    if (invalid === 'stale') rows[0].updated_at = new Date(base - GEO_MAX_AGE_MS - 1);
    if (invalid === 'invalid_timestamp') rows[0].updated_at = new Date(NaN);
    await expect(h.service.prepare(input(), rows)).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
    expect(h.here.timedMatrix).not.toHaveBeenCalled();
  });

  it('never substitutes zero for an invalid required destination or an unavailable provider cell', async () => {
    const h = fixture(); const rows = locations(); rows[1].longitude = 181;
    await expect(h.service.prepare(input(), rows)).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
    expect(h.here.timedMatrix).not.toHaveBeenCalled();
    const unavailable = fixture(); unavailable.here.timedMatrix.mockResolvedValue([null, null]);
    await expect(unavailable.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
  });

  it('returns no proof when the provider throws or is not configured', async () => {
    const h = fixture(); h.here.isConfigured.mockReturnValue(false);
    await expect(h.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
    expect(h.here.timedMatrix).not.toHaveBeenCalled();
    h.here.isConfigured.mockReturnValue(true); h.here.timedMatrix.mockRejectedValue(new Error('Synthetic upstream failure'));
    await expect(h.service.prepare(input(), locations())).rejects.toThrow('Synthetic upstream failure');
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('does not cache invalid provider seconds %s as a valid route', async seconds => {
    const h = fixture(); h.here.timedMatrix.mockResolvedValue([seconds, seconds]);
    await expect(h.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
  });

  it('rejects a seconds-plus-buffer sum that overflows safe integer precision', async () => {
    const h = fixture({ SCHEDULING_TRANSPORT_MODE: 'car', SCHEDULING_TRAVEL_BUFFER_SECONDS: '1' });
    h.here.timedMatrix.mockResolvedValue([Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]);
    await expect(h.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'TRAVEL_DATA_UNAVAILABLE' });
  });

  it('bounds preparation to sixteen provider calls without returning an unproved incumbent', async () => {
    const h = fixture(); const snapshot = input(Array.from({ length: 19 }, (_, i) => session(i * 3, i * 3 + 1, i % 2 ? 'B' : 'A')));
    snapshot.tutorCommitments = [];
    await expect(h.service.prepare(snapshot, locations().slice(0, 2))).rejects.toMatchObject({ code: 'SCHEDULING_RESOURCE_LIMIT' });
    expect(h.here.timedMatrix).toHaveBeenCalledTimes(16);
  });

  it('sends only the adjacent physical destination, even with unrelated venues and an intervening online lesson', async () => {
    const h = fixture(); const rows = [...locations(), ...Array.from({ length: 49 }, (_, i) => ({ ...locations()[2], id: `extra-${i}` }))];
    const snapshot = input([session(31, 60, 'B'), { ...session(75, 100, ''), online: true, locationId: null }, session(115, 145, 'C')]);
    const travel = await h.service.prepare(snapshot, rows);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual(['candidate']);
    expect(h.here.timedMatrix.mock.calls).toEqual([[{ lat: 10, lng: 106 }, [{ lat: 10.1, lng: 106.1 }], time(30), 'car']]);
  });

  it('fails closed after the overall deadline even if a provider eventually returns a route', async () => {
    const h = fixture(); h.here.timedMatrix.mockImplementation(async (_anchor, points) => {
      vi.setSystemTime(base + 18_001); return points.map(() => 30);
    });
    await expect(h.service.prepare(input(), locations())).rejects.toMatchObject({ code: 'SCHEDULING_TIMEOUT' });
    expect(h.here.timedMatrix).toHaveBeenCalledTimes(1);
  });

  it('does not require transport/provider configuration when there is no physical transition to prove', async () => {
    const h = fixture({}); h.here.isConfigured.mockReturnValue(false);
    const snapshot = input([session(31, 60, 'A')]);
    const travel = await h.service.prepare(snapshot, []);
    expect(solveSchedulingBatch({ ...snapshot, travelSeconds: travel }).winnerIds).toEqual(['candidate']);
    expect(h.here.timedMatrix).not.toHaveBeenCalled();
  });
});
