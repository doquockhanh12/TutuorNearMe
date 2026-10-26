import { vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { HereLocationService } from '../src/common/here-location.service.js';
import { MarketplaceDistanceService } from '../src/common/marketplace-distance.service.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { SchedulingRoutingService } from '../src/scheduling/scheduling-routing.service.js';
export const offlineHere = () =>
  new HereLocationService(new ConfigService({ HERE_API_KEY: '' }));
export const offlineRouting = () => new SchedulingRoutingService(offlineHere(), new ConfigService({}));
export function offlineDistances() {
  const service = new MarketplaceDistanceService(
    {} as PrismaService,
    offlineHere(),
  );
  vi.spyOn(service, 'anchor').mockResolvedValue(null);
  vi.spyOn(service, 'tutors').mockResolvedValue(new Map());
  vi.spyOn(service, 'classes').mockResolvedValue(new Map());
  return service;
}
export const offlineLocationProviders = () => [
  { provide: HereLocationService, useValue: offlineHere() },
  { provide: MarketplaceDistanceService, useValue: offlineDistances() },
];
