import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HereLocationService, type RoutingTransport } from './here-location.service.js';

const p = { lat: 10.75, lng: 106.6 }, q = { lat: 10.8, lng: 106.7 };
const departure = new Date('2030-01-01T03:04:05.123Z');
const services: HereLocationService[] = [];
function service(key = 'synthetic-test-key') {
  const instance = new HereLocationService(new ConfigService({ HERE_API_KEY: key })); services.push(instance); return instance;
}
const response = (seconds: number[], extra: object = {}) => new Response(JSON.stringify({ matrix: {
  numOrigins: 1, numDestinations: seconds.length, distances: seconds.map(() => 1000), travelTimes: seconds, ...extra,
} }), { status: 200 });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-01-01T00:00:00Z')); });
afterEach(() => { services.splice(0).forEach(instance => instance.onModuleDestroy()); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('HERE time-aware routing contract with synthetic fetch only', () => {
  it('sends an outbound departure/transport context and returns raw seconds without minute rounding', async () => {
    const fetch = vi.fn().mockResolvedValue(response([61, 119])); vi.stubGlobal('fetch', fetch);
    expect(await service().timedMatrix(p, [q, { lat: 11, lng: 107 }], departure, 'pedestrian')).toEqual([61, 119]);
    const [url, request] = fetch.mock.calls[0];
    expect(url.hostname).toBe('matrix.router.hereapi.com');
    expect(url.searchParams.get('async')).toBe('false');
    expect(JSON.parse(request.body)).toMatchObject({ origins: [p], destinations: [q, { lat: 11, lng: 107 }],
      departureTime: departure.toISOString(), transportMode: 'pedestrian', routingMode: 'fast', matrixAttributes: ['distances', 'travelTimes'] });
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it('caches exact context and deduplicates identical destinations without mixing reverse direction', async () => {
    const fetch = vi.fn().mockImplementation(async () => response([61])); vi.stubGlobal('fetch', fetch);
    const here = service();
    expect(await here.timedMatrix(p, [q, q], departure, 'car')).toEqual([61, 61]);
    expect(await here.timedMatrix(p, [q], new Date(departure), 'car')).toEqual([61]);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1200);
    await here.timedMatrix(q, [p], departure, 'car');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ origins: [q], destinations: [p] });
  });

  it('keeps departure instants and transport modes out of each other cache entries', async () => {
    const fetch = vi.fn().mockImplementation(async () => response([fetch.mock.calls.length * 10])); vi.stubGlobal('fetch', fetch);
    const here = service();
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([10]);
    vi.setSystemTime(Date.now() + 1200);
    expect(await here.timedMatrix(p, [q], new Date(departure.getTime() + 1), 'car')).toEqual([20]);
    vi.setSystemTime(Date.now() + 1200);
    expect(await here.timedMatrix(p, [q], departure, 'bicycle')).toEqual([30]);
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([10]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps discovery any-departure estimates separate from exact timed routes', async () => {
    const fetch = vi.fn().mockImplementation(async () => response([61])); vi.stubGlobal('fetch', fetch);
    const here = service(); await here.matrix(p, [q]);
    vi.setSystemTime(Date.now() + 1200);
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([61]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[0][1].body).departureTime).toBe('any');
    expect(JSON.parse(fetch.mock.calls[1][1].body).departureTime).toBe(departure.toISOString());
  });

  it('expires the context cache rather than reusing old traffic indefinitely', async () => {
    const fetch = vi.fn().mockImplementation(async () => response([60])); vi.stubGlobal('fetch', fetch); const here = service();
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([60]);
    vi.setSystemTime(Date.now() + 300001);
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([60]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([null, { lat: NaN, lng: 106 }, { lat: 91, lng: 106 }])('does not route an invalid anchor %j', async anchor => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    expect(await service().timedMatrix(anchor, [q], departure, 'car')).toEqual([null]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('preserves destination indices and never makes missing coordinates into zero travel', async () => {
    const fetch = vi.fn().mockResolvedValue(response([61])); vi.stubGlobal('fetch', fetch);
    expect(await service().timedMatrix(p, [null, q, { lat: 10, lng: 181 }, q], departure, 'car')).toEqual([null, 61, null, 61]);
    expect(JSON.parse(fetch.mock.calls[0][1].body).destinations).toEqual([q]);
  });

  it('rejects invalid departure/mode and missing configuration without making HTTP requests', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch); const here = service();
    expect(await here.timedMatrix(p, [q], new Date(NaN), 'car')).toEqual([null]);
    expect(await here.timedMatrix(p, [q], departure, 'airplane' as RoutingTransport)).toEqual([null]);
    expect(await service('').timedMatrix(p, [q], departure, 'car')).toEqual([null]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([response([61], { numOrigins: 2 }), response([61], { errorCodes: [3] }),
    response([-1]), response([0.5]), response([Number.MAX_SAFE_INTEGER + 1]),
    new Response('malformed JSON', { status: 200 }), new Response('{}', { status: 503 }),
  ])('fails closed for malformed/unreachable/invalid-time/upstream failure response %#', async payload => {
    const fetch = vi.fn().mockResolvedValue(payload); vi.stubGlobal('fetch', fetch);
    expect(await service().timedMatrix(p, [q], departure, 'car')).toEqual([null]);
  });

  it('honors provider Retry-After without immediate retries and resumes after the cooldown', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'retry-after': '2' } }))
      .mockResolvedValue(response([60])); vi.stubGlobal('fetch', fetch); const here = service();
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([null]);
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([null]);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2001);
    expect(await here.timedMatrix(p, [q], departure, 'car')).toEqual([60]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('caps unbounded timed requests before sending provider traffic', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    expect(await service().timedMatrix(p, Array.from({ length: 201 }, () => q), departure, 'car'))
      .toEqual(Array.from({ length: 201 }, () => null));
    expect(fetch).not.toHaveBeenCalled();
  });
});
