import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HereLocationService, validPoint, type GeoPoint, type RoutingTransport } from '../common/here-location.service.js';
import { GEO_MAX_AGE_MS } from '../common/marketplace-distance.service.js';
import { SchedulingError, solveSchedulingBatch, type SchedulingBatchInput } from './scheduling.js';

export type RoutingLocation = { id: string; user_id: string; latitude: number | null; longitude: number | null; updated_at: Date };
class RouteNeeded extends Error {
  constructor(readonly from: string, readonly to: string, readonly departure: Date) { super('A time-aware route is required'); }
}

@Injectable()
export class SchedulingRoutingService {
  constructor(private readonly here: HereLocationService, private readonly config: ConfigService) {}

  async prepare(input: Omit<SchedulingBatchInput, 'travelSeconds'>, locations: RoutingLocation[]): Promise<SchedulingBatchInput['travelSeconds']> {
    const cache = new Map<string, number>();
    const key = (from: string, to: string, departure: Date) => JSON.stringify([from, to, departure.toISOString()]);
    const travel: SchedulingBatchInput['travelSeconds'] = (from, to, departure) => {
      if (from === to) return 0;
      if (!departure) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'A server departure instant is required');
      const value = cache.get(key(from, to, departure));
      if (value !== undefined) return value;
      throw new RouteNeeded(from, to, departure);
    };
    const deadline = Date.now() + 18_000;
    for (let calls = 0; ; calls++) {
      if (Date.now() > deadline) throw new SchedulingError('SCHEDULING_TIMEOUT', 'Route preparation exceeded its budget');
      try { solveSchedulingBatch({ ...input, travelSeconds: travel }); return travel; }
      catch (error) {
        if (!(error instanceof RouteNeeded)) throw error;
        if (calls >= 16) throw new SchedulingError('SCHEDULING_RESOURCE_LIMIT', 'Time-aware routing exceeds the bounded batch budget');
        const mode = this.config.get<string>('SCHEDULING_TRANSPORT_MODE');
        const rawBuffer = this.config.get<string>('SCHEDULING_TRAVEL_BUFFER_SECONDS') ?? '0';
        if (!['car', 'pedestrian', 'bicycle'].includes(mode ?? '') || !/^\d+$/.test(rawBuffer) || !Number.isSafeInteger(Number(rawBuffer) * 1000)) {
          throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'A validated routing transport/buffer configuration is required');
        }
        const point = (row: RoutingLocation | undefined): GeoPoint | null => {
          if (!row || row.latitude === null || row.longitude === null || !Number.isFinite(row.updated_at.getTime()) || row.updated_at.getTime() < Date.now() - GEO_MAX_AGE_MS) return null;
          const p = { lat: row.latitude, lng: row.longitude }; return validPoint(p) ? p : null;
        };
        const from = point(locations.find(row => row.id === error.from));
        if (!from || !this.here.isConfigured()) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'Trusted routing coordinates/provider are unavailable');
        const destinations = locations.filter(row => row.id !== error.from);
        if (destinations.length > 50) throw new SchedulingError('SCHEDULING_RESOURCE_LIMIT', 'Too many physical locations in one routing group');
        const seconds = await this.here.timedMatrix(from, destinations.map(point), error.departure, mode as RoutingTransport);
        destinations.forEach((row, i) => { const total = seconds[i] === null ? NaN : seconds[i]! + Number(rawBuffer); if (Number.isSafeInteger(seconds[i]) && seconds[i]! >= 0 && Number.isSafeInteger(total)) cache.set(key(error.from, row.id, error.departure), total); });
        if (!cache.has(key(error.from, error.to, error.departure))) throw new SchedulingError('TRAVEL_DATA_UNAVAILABLE', 'Provider did not verify a required route');
      }
    }
  }
}
