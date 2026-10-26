import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  HereLocationService,
  type GeoPoint,
  type TravelEstimate,
  validPoint,
  unknownDistance,
} from './here-location.service.js';
import { type PageQueryDto, pageResult } from './read-api.js';
export const GEO_MAX_AGE_MS = 29 * 86400000;
export const distanceSearch = (q: {
  maxDistanceKm?: number;
  sort?: string;
  format?: string;
}) =>
  q.format !== 'online' &&
  (q.maxDistanceKm !== undefined || q.sort === 'distance_asc');
export function geoBounds(p: GeoPoint, km: number) {
  const lat = km / 110,
    lng =
      km /
      (110 *
        Math.max(
          0.000001,
          Math.cos((Math.min(90, Math.abs(p.lat) + lat) * Math.PI) / 180),
        ));
  return {
    latitude: {
      gte: Math.max(-90, p.lat - lat),
      lte: Math.min(90, p.lat + lat),
    },
    ...(lng >= 180 || p.lng - lng < -180 || p.lng + lng > 180
      ? {}
      : { longitude: { gte: p.lng - lng, lte: p.lng + lng } }),
    updated_at: { gte: new Date(Date.now() - GEO_MAX_AGE_MS) },
  };
}
type Address = {
  id: string;
  user_id: string;
  latitude: { toString(): string } | number | null;
  longitude: { toString(): string } | number | null;
  updated_at: Date;
};
const point = (row: Address | null | undefined) => {
  if (
    !row ||
    row.latitude === null ||
    row.longitude === null ||
    row.updated_at.getTime() < Date.now() - GEO_MAX_AGE_MS
  )
    return null;
  const p = { lat: Number(row.latitude), lng: Number(row.longitude) };
  return validPoint(p) ? p : null;
};
const coordinates = {
  id: true,
  user_id: true,
  latitude: true,
  longitude: true,
  updated_at: true,
} as const;
@Injectable()
export class MarketplaceDistanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly here: HereLocationService,
  ) {}
  async anchor(
    userId: string,
    role: 'learner' | 'tutor',
  ): Promise<GeoPoint | null> {
    const id =
      role === 'learner'
        ? (
            await this.prisma.public_users.findFirst({
              where: { id: userId, role, status: 'active' },
              select: { default_address_id: true },
            })
          )?.default_address_id
        : (
            await this.prisma.tutor_profiles.findFirst({
              where: {
                user_id: userId,
                users_tutor_profiles_user_idTousers: { role, status: 'active' },
              },
              select: { base_address_id: true },
            })
          )?.base_address_id;
    return id
      ? point(
          await this.prisma.user_addresses.findFirst({
            where: { id, user_id: userId },
            select: coordinates,
          }),
        )
      : null;
  }
  async tutors(anchor: GeoPoint | null, ids: string[]) {
    if (!anchor || !ids.length) return new Map<string, TravelEstimate>();
    const tutors = await this.prisma.tutor_profiles.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, user_id: true, base_address_id: true },
    });
    const addresses = await this.prisma.user_addresses.findMany({
      where: {
        id: {
          in: tutors.flatMap((t) =>
            t.base_address_id ? [t.base_address_id] : [],
          ),
        },
      },
      select: coordinates,
    });
    const byId = new Map(addresses.map((row) => [row.id, row]));
    const estimates = await this.here.matrix(
      anchor,
      tutors.map((t) => {
        const a = byId.get(t.base_address_id || '');
        return a?.user_id === t.user_id ? point(a) : null;
      }),
      'inbound',
    );
    return new Map(tutors.map((t, i) => [t.id, estimates[i]]));
  }
  async classes(
    anchor: GeoPoint | null,
    rows: Array<{ id: string; address_id: string | null; learner_id: string }>,
  ) {
    if (!anchor || !rows.length) return new Map<string, TravelEstimate>();
    const addresses = await this.prisma.user_addresses.findMany({
      where: {
        id: {
          in: [
            ...new Set(
              rows.flatMap((row) => (row.address_id ? [row.address_id] : [])),
            ),
          ],
        },
      },
      select: coordinates,
    });
    const byId = new Map(addresses.map((row) => [row.id, row]));
    const estimates = await this.here.matrix(
      anchor,
      rows.map((row) => {
        const a = byId.get(row.address_id || '');
        return a?.user_id === row.learner_id ? point(a) : null;
      }),
    );
    return new Map(rows.map((row, i) => [row.id, estimates[i]]));
  }
  finish<T extends TravelEstimate & { id: string }>(
    rows: T[],
    q: PageQueryDto & { maxDistanceKm?: number; sort?: string },
    online: (row: T) => boolean,
  ) {
    this.assertBound(rows.length);
    if (
      rows.some((row) => !online(row) && row.distanceStatus === 'unavailable')
    )
      throw new ServiceUnavailableException({
        code: 'DISTANCE_SERVICE_UNAVAILABLE',
        message:
          'Chưa tính được tuyến đường. Vui lòng thử lại sau hoặc bỏ lọc khoảng cách.',
      });
    let eligible = rows.filter(
      (row) =>
        online(row) ||
        q.maxDistanceKm === undefined ||
        (row.distanceKm !== null && row.distanceKm <= q.maxDistanceKm),
    );
    if (q.sort === 'distance_asc')
      eligible = [...eligible].sort(
        (a, b) =>
          (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) ||
          a.id.localeCompare(b.id),
      );
    return pageResult(eligible.slice((q.page - 1) * q.limit), q);
  }
  missing(online = false) {
    return unknownDistance(online ? 'online' : 'missing_coordinates');
  }
  assertBound(count: number) {
    if (count > 200)
      throw new UnprocessableEntityException({
        code: 'DISTANCE_SEARCH_TOO_BROAD',
        message:
          'Thu hẹp môn học, cấp học hoặc bán kính để tính khoảng cách chính xác.',
      });
  }
}
