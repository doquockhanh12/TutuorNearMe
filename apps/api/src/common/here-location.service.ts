import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
export type GeoPoint = { lat: number; lng: number };
export type TravelEstimate = {
  distanceKm: number | null;
  travelMinutes: number | null;
  distanceStatus:
    | 'available'
    | 'missing_coordinates'
    | 'unavailable'
    | 'unreachable'
    | 'online';
};
type InternalEstimate = TravelEstimate & { travelSeconds: number | null };
export type RoutingTransport = 'car' | 'pedestrian' | 'bicycle';
const unknownRoute = (status: TravelEstimate['distanceStatus']): InternalEstimate => ({ ...unknownDistance(status), travelSeconds: null });
export const unknownDistance = (
  distanceStatus: TravelEstimate['distanceStatus'],
): TravelEstimate => ({
  distanceKm: null,
  travelMinutes: null,
  distanceStatus,
});
export const validPoint = (p: GeoPoint | null | undefined): p is GeoPoint =>
  Boolean(
    p &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180,
  );
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const pointFrom = (v: unknown): GeoPoint | null =>
  record(v) &&
  typeof v.lat === 'number' &&
  typeof v.lng === 'number' &&
  validPoint({ lat: v.lat, lng: v.lng })
    ? { lat: v.lat, lng: v.lng }
    : null;
@Injectable()
export class HereLocationService implements OnModuleDestroy {
  private readonly key: string | undefined;
  private readonly routes = new Map<
    string,
    { value: InternalEstimate; expires: number }
  >();
  private readonly geocodes = new Map<
    string,
    { value: GeoPoint; expires: number }
  >();
  private cleanup: ReturnType<typeof setTimeout> | undefined;
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;
  private nextMatrixAt = 0;
  private nextGeocodeAt = 0;
  private unavailableUntil = 0;
  constructor(config: ConfigService) {
    this.key = config.get<string>('HERE_API_KEY')?.trim() || undefined;
  }
  isConfigured() {
    return Boolean(this.key);
  }
  onModuleDestroy() {
    clearTimeout(this.cleanup);
    this.cleanup = undefined;
    this.routes.clear();
    this.geocodes.clear();
  }
  // Per-process bounds; multiple API replicas require a shared provider rate limiter.
  private async request(
    url: URL,
    init: RequestInit,
    matrix: boolean,
  ): Promise<unknown> {
    if (!this.key || this.pending >= 8 || this.unavailableUntil > Date.now())
      return null;
    const queuedAt = Date.now();
    this.pending++;
    const task = this.tail.then(async () => {
      if (Date.now() - queuedAt > 10000 || this.unavailableUntil > Date.now())
        return null;
      const pause = Math.max(
        0,
        (matrix ? this.nextMatrixAt : this.nextGeocodeAt) - Date.now(),
      );
      if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
      if (matrix) this.nextMatrixAt = Date.now() + 1100;
      else this.nextGeocodeAt = Date.now() + 210;
      url.searchParams.set('apiKey', this.key!);
      try {
        const response = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(matrix ? 8000 : 6000),
        });
        if (!response.ok) {
          const retry = Number(response.headers.get('retry-after'));
          this.unavailableUntil =
            Date.now() +
            (response.status === 429
              ? Math.min(60, Math.max(1, Number.isFinite(retry) ? retry : 10)) *
                1000
              : [401, 403].includes(response.status)
                ? 30000
                : 5000);
          return null;
        }
        return (await response.json()) as unknown;
      } catch {
        this.unavailableUntil = Date.now() + 5000;
        return null;
      }
    });
    this.tail = task.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await task;
    } finally {
      this.pending--;
    }
  }
  private put<T>(
    cache: Map<string, { value: T; expires: number }>,
    key: string,
    value: T,
  ) {
    for (const [id, entry] of cache)
      if (entry.expires <= Date.now()) cache.delete(id);
    if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
    cache.set(key, { value, expires: Date.now() + 300000 });
    // Remove private cache keys even when the process receives no more requests.
    if (!this.cleanup) {
      this.cleanup = setTimeout(() => this.onModuleDestroy(), 300000);
      this.cleanup.unref();
    }
  }
  async geocode(address: string): Promise<GeoPoint | null> {
    const normalized = address.normalize('NFKC').replace(/\s+/gu, ' ').trim();
    if (!this.key || normalized.length < 5 || normalized.length > 500)
      return null;
    const cached = this.geocodes.get(normalized);
    if (cached && cached.expires > Date.now()) return { ...cached.value };
    const url = new URL('https://geocode.search.hereapi.com/v1/geocode');
    url.searchParams.set('q', normalized);
    url.searchParams.set('in', 'countryCode:VNM');
    url.searchParams.set('limit', '2');
    const payload = await this.request(url, {}, false);
    if (!record(payload) || !Array.isArray(payload.items)) return null;
    const precise = payload.items.filter(
      (item: unknown) =>
        record(item) &&
        item.resultType === 'houseNumber' &&
        item.houseNumberType !== 'interpolated' &&
        record(item.scoring) &&
        typeof item.scoring.queryScore === 'number' &&
        item.scoring.queryScore >= 0.9 &&
        record(item.scoring.fieldScore) &&
        item.scoring.fieldScore.houseNumber === 1 &&
        Array.isArray(item.scoring.fieldScore.streets) &&
        item.scoring.fieldScore.streets.some(
          (score: unknown) => typeof score === 'number' && score >= 0.9,
        ),
    );
    if (precise.length !== 1 || !record(precise[0])) return null;
    const item = precise[0],
      p =
        (Array.isArray(item.access) ? pointFrom(item.access[0]) : null) ||
        pointFrom(item.position);
    if (!p) return null;
    const stored = {
      lat: Number(p.lat.toFixed(6)),
      lng: Number(p.lng.toFixed(6)),
    };
    this.put(this.geocodes, normalized, stored);
    return { ...stored };
  }
  // Inbound: N Tutor origins -> one Learner. Outbound: one Tutor -> N Class addresses.
  async matrix(anchor: GeoPoint | null, points: Array<GeoPoint | null>, direction: 'outbound' | 'inbound' = 'outbound'): Promise<TravelEstimate[]> {
    return (await this.calculateMatrix(anchor, points, direction, 'any', 'car')).map(({ travelSeconds: _seconds, ...publicEstimate }) => publicEstimate);
  }
  async timedMatrix(anchor: GeoPoint | null, points: Array<GeoPoint | null>, departure: Date, transport: RoutingTransport): Promise<Array<number | null>> {
    if (!Number.isFinite(departure.getTime()) || !['car','pedestrian','bicycle'].includes(transport)) return points.map(() => null);
    return (await this.calculateMatrix(anchor, points, 'outbound', departure.toISOString(), transport)).map(row => row.travelSeconds);
  }
  private async calculateMatrix(anchor: GeoPoint | null, points: Array<GeoPoint | null>, direction: 'outbound' | 'inbound', departure: string, transport: RoutingTransport): Promise<InternalEstimate[]> {
    if (points.length > 200)
      return points.map(() => unknownRoute('unavailable'));
    const answers = points.map(() => unknownRoute('missing_coordinates'));
    if (!validPoint(anchor)) return answers;
    const needed = new Map<string, { point: GeoPoint; indices: number[] }>();
    points.forEach((p, index) => {
      if (!validPoint(p)) return;
      const from = direction === 'inbound' ? p : anchor,
        to = direction === 'inbound' ? anchor : p;
      const key = JSON.stringify([
          transport,
          'fast',
          departure,
          from.lat,
          from.lng,
          to.lat,
          to.lng,
        ]),
        cached = this.routes.get(key);
      if (cached && cached.expires > Date.now()) {
        answers[index] = { ...cached.value };
        return;
      }
      answers[index] = unknownRoute('unavailable');
      const entry = needed.get(key);
      if (entry) entry.indices.push(index);
      else needed.set(key, { point: p, indices: [index] });
    });
    if (!this.key) return answers;
    const entries = [...needed],
      deadline = Date.now() + 15000;
    for (
      let offset = 0;
      offset < entries.length && Date.now() < deadline;
      offset += 50
    ) {
      const batch = entries.slice(offset, offset + 50);
      const origins =
        direction === 'inbound'
          ? batch.map(([, target]) => target.point)
          : [anchor];
      const destinations =
        direction === 'inbound'
          ? [anchor]
          : batch.map(([, target]) => target.point);
      const url = new URL('https://matrix.router.hereapi.com/v8/matrix');
      url.searchParams.set('async', 'false');
      const payload = await this.request(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            origins,
            destinations,
            regionDefinition: { type: 'world' },
            transportMode: transport,
            routingMode: 'fast',
            departureTime: departure,
            matrixAttributes: ['distances', 'travelTimes'],
          }),
        },
        true,
      );
      if (!record(payload) || !record(payload.matrix)) continue;
      const m = payload.matrix;
      if (
        m.numOrigins !== origins.length ||
        m.numDestinations !== destinations.length ||
        !Array.isArray(m.distances) ||
        !Array.isArray(m.travelTimes)
      )
        continue;
      const distances = m.distances,
        times = m.travelTimes;
      batch.forEach(([key, target], index) => {
        const code = Array.isArray(m.errorCodes) ? m.errorCodes[index] : 0;
        if (code !== 0 && code !== undefined) {
          for (const i of target.indices)
            answers[i] = unknownRoute(
              code === 1 || code === 3 ? 'unreachable' : 'unavailable',
            );
          return;
        }
        const metres: unknown = distances[index],
          seconds: unknown = times[index];
        if (
          typeof metres !== 'number' ||
          typeof seconds !== 'number' ||
          !Number.isSafeInteger(metres) ||
          !Number.isSafeInteger(seconds) ||
          metres < 0 ||
          seconds < 0
        )
          return;
        const value: InternalEstimate = {
          distanceKm: metres / 1000,
          travelMinutes: Math.ceil(seconds / 60),
          distanceStatus: 'available',
          travelSeconds: seconds,
        };
        this.put(this.routes, key, value);
        for (const i of target.indices) answers[i] = { ...value };
      });
    }
    return answers;
  }
}
