import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { HereLocationService } from './here-location.service.js';
const p = { lat: 10.75, lng: 106.6 },
  q = { lat: 10.8, lng: 106.7 };
const here = (key = 'synthetic-key') =>
  new HereLocationService(new ConfigService({ HERE_API_KEY: key }));
const precise = {
  resultType: 'houseNumber',
  houseNumberType: 'PA',
  position: p,
  access: [q],
  scoring: { queryScore: 1, fieldScore: { houseNumber: 1, streets: [1] } },
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('HERE provider contract (synthetic HTTP responses; no real API key)', () => {
  it('normalizes address and stores only a precise unique geocode, preferring road access', async () => {
    const fetch = vi.fn().mockResolvedValue(json({ items: [precise] }));
    vi.stubGlobal('fetch', fetch);
    expect(await here().geocode('  123   Synthetic Street ')).toEqual(q);
    const url = fetch.mock.calls[0][0];
    expect(url.hostname).toBe('geocode.search.hereapi.com');
    expect(url.searchParams.get('q')).toBe('123 Synthetic Street');
    expect(url.searchParams.get('limit')).toBe('2');
  });
  it.each([
    [{ ...precise, resultType: 'street' }],
    [precise, { ...precise, position: q }],
    [{ ...precise, houseNumberType: 'interpolated' }],
    [{ ...precise, scoring: { queryScore: 0.7 } }],
    [{ ...precise, position: { lat: 999, lng: 0 }, access: [] }],
  ])(
    'does not guess coordinates from ambiguous/imprecise results %j',
    async (...items) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ items })));
      expect(await here().geocode('Synthetic address')).toBeNull();
    },
  );
  it('caches geocodes with TTL and makes no call for a missing key', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockImplementation(async () => json({ items: [precise] }));
    vi.stubGlobal('fetch', fetch);
    const service = here();
    await service.geocode('Synthetic address');
    await service.geocode('Synthetic address');
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 300001);
    await service.geocode('Synthetic address');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await here('').geocode('Synthetic address')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('uses N Tutor origins to one Learner destination and preserves row-major direction', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        json({
          matrix: {
            numOrigins: 2,
            numDestinations: 1,
            distances: [5200, 8300],
            travelTimes: [1080, 1201],
          },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const result = await here().matrix(
      p,
      [q, { lat: 10.9, lng: 106.8 }],
      'inbound',
    );
    expect(result.map((r) => [r.distanceKm, r.travelMinutes])).toEqual([
      [5.2, 18],
      [8.3, 21],
    ]);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.origins).toEqual([q, { lat: 10.9, lng: 106.8 }]);
    expect(body.destinations).toEqual([p]);
    expect(body.profile).toBeUndefined();
    expect(body.departureTime).toBe('any');
  });
  it('physically clears idle coordinate/address caches and releases them on shutdown', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockImplementation(async () => json({ items: [precise] }));
    vi.stubGlobal('fetch', fetch);
    const service = here();
    await service.geocode('Synthetic address');
    await vi.advanceTimersByTimeAsync(300000);
    await service.geocode('Synthetic address');
    expect(fetch).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(210);
    await service.geocode('Synthetic address');
    expect(fetch).toHaveBeenCalledTimes(3);
    service.onModuleDestroy();
  });
  it('deduplicates same-address classes, caches only directed pairs, and never rounds a radius boundary', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockImplementation(async () =>
        json({
          matrix: {
            numOrigins: 1,
            numDestinations: 1,
            distances: [5001],
            travelTimes: [61],
          },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const service = here();
    expect((await service.matrix(p, [q, q])).map((r) => r.distanceKm)).toEqual([
      5.001, 5.001,
    ]);
    await service.matrix(p, [q]);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1200);
    await service.matrix(q, [p]);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 300001);
    await service.matrix(p, [q]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it.each([401, 403, 429, 500, 503])(
    'handles HTTP %i safely without immediate retry',
    async (status) => {
      const fetch = vi
        .fn()
        .mockImplementation(async () =>
          json({ error: 'do not expose provider internals' }, status),
        );
      vi.stubGlobal('fetch', fetch);
      const service = here();
      const first = await service.matrix(p, [q]);
      const second = await service.matrix(p, [q]);
      expect(first[0]).toEqual({
        distanceKm: null,
        travelMinutes: null,
        distanceStatus: 'unavailable',
      });
      expect(second).toEqual(first);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(first)).not.toMatch(
        /synthetic-key|internals|lat|lng/,
      );
    },
  );
  it('handles timeout, malformed shape, failed cells and invalid coordinates without false zero distances', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError')),
    );
    expect((await here().matrix(p, [q]))[0].distanceStatus).toBe('unavailable');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          json({
            matrix: {
              numOrigins: 1,
              numDestinations: 1,
              distances: [0],
              travelTimes: [0],
              errorCodes: [3],
            },
          }),
        ),
    );
    expect((await here().matrix(p, [q]))[0].distanceKm).toBeNull();
    expect((await here().matrix(null, [q]))[0].distanceStatus).toBe(
      'missing_coordinates',
    );
    expect(
      (await here().matrix(p, [{ lat: NaN, lng: 1 }]))[0].distanceKm,
    ).toBeNull();
  });
  it.each([[1,1], [20,1], [51,2], [200,4]])('batches %i destinations into %i Matrix calls and caps unbounded requests', async (count, calls) => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body);
      return json({
        matrix: {
          numOrigins: 1,
          numDestinations: body.destinations.length,
          distances: body.destinations.map(() => 1000),
          travelTimes: body.destinations.map(() => 60),
        },
      });
    });
    vi.stubGlobal('fetch', fetch);
    const service = here(),
      points = Array.from({ length: count }, (_, i) => ({
        lat: 10 + i / 100,
        lng: 106,
      }));
    const pending = service.matrix(p, points);
    await vi.runAllTimersAsync();
    expect((await pending).every((r) => r.distanceKm === 1)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(calls);
    const capped = await service.matrix(
      p,
      Array.from({ length: 201 }, () => q),
    );
    expect(capped.every((r) => r.distanceKm === null)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(calls);
  });
});
