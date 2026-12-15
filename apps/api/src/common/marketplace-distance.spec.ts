import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  MarketplaceDistanceService,
  GEO_MAX_AGE_MS,
  geoBounds,
} from './marketplace-distance.service.js';
import {
  HereLocationService,
  unknownDistance,
  type TravelEstimate,
} from './here-location.service.js';
import { TutorDiscoveryService } from '../tutors/discovery/tutor-discovery.service.js';
import { TutorDiscoveryQueryDto } from '../tutors/discovery/tutor-discovery-query.dto.js';
import { ClassesReadService } from '../classes/classes-read.service.js';
import { ClassSearchQueryDto } from '../classes/dto/class-search-query.dto.js';
import { PageQueryDto } from './read-api.js';
const p = { lat: 10.7, lng: 106.6 };
const estimate = (km: number): TravelEstimate => ({
  distanceKm: km,
  travelMinutes: 10,
  distanceStatus: 'available',
});
function fixture() {
  const db = {
    public_users: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ default_address_id: 'learner-address' }),
    },
    tutor_profiles: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ base_address_id: 'tutor-address' }),
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: 'tutor', user_id: 'owner', base_address_id: 'a' },
        ]),
    },
    user_addresses: {
      findFirst: vi
        .fn()
        .mockResolvedValue({
          id: 'learner-address',
          user_id: 'learner',
          latitude: 10.7,
          longitude: 106.6,
          updated_at: new Date(),
        }),
      findMany: vi
        .fn()
        .mockResolvedValue([
          {
            id: 'a',
            user_id: 'owner',
            latitude: 10.8,
            longitude: 106.7,
            updated_at: new Date(),
          },
        ]),
    },
  };
  const here = new HereLocationService(new ConfigService({ HERE_API_KEY: '' }));
  const matrix = vi.spyOn(here, 'matrix').mockResolvedValue([estimate(8)]);
  return {
    db,
    here,
    matrix,
    distances: new MarketplaceDistanceService(
      db as unknown as PrismaService,
      here,
    ),
  };
}
describe('server distance boundaries, ownership and bounded pagination', () => {
  it('deduplicates Tutor origins and loads coordinates in one batch; no private values reach response', async () => {
    const h = fixture();
    const values = await h.distances.tutors(p, ['tutor', 'tutor']);
    expect(h.db.tutor_profiles.findMany).toHaveBeenCalledOnce();
    expect(h.db.user_addresses.findMany).toHaveBeenCalledOnce();
    expect(h.matrix).toHaveBeenCalledExactlyOnceWith(
      p,
      [{ lat: 10.8, lng: 106.7 }],
      'inbound',
    );
    expect([...values.values()]).toEqual([estimate(8)]);
    expect(JSON.stringify([...values.values()])).not.toMatch(
      /latitude|longitude|address|owner/,
    );
  });
  it('scopes the Learner anchor to its session owner, not a query-supplied Learner', async () => {
    const h = fixture();
    await h.distances.anchor('learner', 'learner');
    expect(h.db.public_users.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'learner', role: 'learner', status: 'active' },
      }),
    );
    expect(h.db.user_addresses.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'learner-address', user_id: 'learner' },
      }),
    );
  });
  it('rejects a cross-owned base address and expired coordinates before calling Matrix', async () => {
    const h = fixture();
    h.db.user_addresses.findMany.mockResolvedValue([
      {
        id: 'a',
        user_id: 'other-owner',
        latitude: 10,
        longitude: 106,
        updated_at: new Date(),
      },
    ]);
    await h.distances.tutors(p, ['tutor']);
    expect(h.matrix.mock.calls[0][1]).toEqual([null]);
    h.db.user_addresses.findMany.mockResolvedValue([
      {
        id: 'a',
        user_id: 'owner',
        latitude: 10,
        longitude: 106,
        updated_at: new Date(Date.now() - GEO_MAX_AGE_MS - 1),
      },
    ]);
    await h.distances.tutors(p, ['tutor']);
    expect(h.matrix.mock.calls[1][1]).toEqual([null]);
  });
  it('loads two classes at one owned address in one query and uses Tutor outbound direction', async () => {
    const h = fixture();
    h.matrix.mockResolvedValue([estimate(2), estimate(2)]);
    await h.distances.classes(p, [
      { id: 'one', address_id: 'a', learner_id: 'owner' },
      { id: 'two', address_id: 'a', learner_id: 'owner' },
    ]);
    expect(h.db.user_addresses.findMany.mock.calls[0][0].where.id.in).toEqual([
      'a',
    ]);
    expect(h.matrix.mock.calls[0][2]).toBeUndefined();
  });
  it('filters exact road distances before paging, retains online offerings, and sorts nulls last', () => {
    const h = fixture(),
      query = Object.assign(new PageQueryDto(), {
        limit: 1,
        page: 2,
        maxDistanceKm: 5,
        sort: 'distance_asc',
      });
    const rows = [
      { id: 'outside', ...estimate(5.001) },
      { id: 'near', ...estimate(1) },
      { id: 'middle', ...estimate(4) },
      { id: 'online', ...unknownDistance('online') },
    ];
    expect(
      h.distances.finish(rows, query, (row) => row.id === 'online'),
    ).toEqual({ data: [rows[2]], meta: { page: 2, limit: 1, hasMore: true } });
    expect(() =>
      h.distances.finish(
        [{ id: 'failed', ...unknownDistance('unavailable') }],
        query,
        () => false,
      ),
    ).toThrow(expect.objectContaining({ status: 503 }));
    expect(() => h.distances.assertBound(201)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  });
  it('uses conservative SQL prefilter bounds including dateline/polar cases', () => {
    expect(geoBounds(p, 10).latitude.gte).toBeLessThan(p.lat);
    expect(geoBounds({ lat: 0, lng: 179.99 }, 50)).not.toHaveProperty(
      'longitude',
    );
    expect(geoBounds({ lat: 89.99, lng: 0 }, 50).latitude.lte).toBe(90);
  });
  it.each([
    { maxDistanceKm: -1 },
    { maxDistanceKm: 'NaN' },
    { maxDistanceKm: 'Infinity' },
    { maxDistanceKm: 201 },
    { learnerId: 'forged' },
    { latitude: 10 },
    { sort: 'raw_sql' },
    { limit: 51 },
  ])('rejects forged or invalid geo query %j', async (input) => {
    for (const dto of [TutorDiscoveryQueryDto, ClassSearchQueryDto])
      expect(
        (
          await validate(plainToInstance(dto, input), {
            whitelist: true,
            forbidNonWhitelisted: true,
          })
        ).length,
      ).toBeGreaterThan(0);
  });
});
describe('real search services with mocked ORM/provider boundaries', () => {
  it('routes offering candidates before pagination, preserves sibling offerings, and strips coordinates', async () => {
    const h = fixture();
    vi.spyOn(h.distances, 'anchor').mockResolvedValue(p);
    const make = (id: string) => ({
      id,
      title: id,
      description: null,
      discipline_id: 'math',
      session_minutes: 60,
      disciplines: { name: 'Math' },
      tutor_offering_formats: [{ format: 'in_person' }],
      tutor_offering_education_levels: [],
      class_listing_prices: { fee_per_session_minor: 100000n, currency: 'VND' },
      tutor_profiles: {
        id: 'tutor',
        tutor_offerings: [],
        public_slug: null,
        experience_months: 0,
        users_tutor_profiles_user_idTousers: {
          display_name: 'Synthetic Tutor',
        },
        tutor_subjects: [],
        tutor_levels: [],
        tutor_formats: [],
      },
    });
    const findMany = vi.fn().mockResolvedValue([make('a'), make('b')]);
    const service = new TutorDiscoveryService(
      { tutor_offerings: { findMany } } as unknown as PrismaService,
      h.distances,
    );
    const result = await service.list(
      Object.assign(new TutorDiscoveryQueryDto(), {
        maxDistanceKm: 10,
        sort: 'distance_asc',
        page: 2,
        limit: 1,
      }),
      'learner',
    );
    expect(findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 201 });
    expect(JSON.stringify(findMany.mock.calls[0][0].where)).toContain(
      'latitude',
    );
    expect(result.data.map((row) => row.offeringId)).toEqual(['b']);
    expect(result.meta.hasMore).toBe(false);
    expect(h.matrix).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toMatch(
      /latitude|longitude|address_line|base_address_id/,
    );
  });
  it('ignores marketplace distance filtering for the Learner own-class list', async () => {
    const h = fixture(),
      tx = {
        $executeRaw: vi.fn(),
        $queryRaw: vi.fn().mockResolvedValue([]),
        class_posts: { findMany: vi.fn().mockResolvedValue([]) },
      };
    const anchor = vi.spyOn(h.distances, 'anchor');
    const service = new ClassesReadService(
      {
        $transaction: async (work: (client: typeof tx) => unknown) => work(tx),
      } as unknown as PrismaService,
      h.distances,
    );
    await service.list(
      { userId: 'learner', role: 'learner' } as never,
      Object.assign(new ClassSearchQueryDto(), { maxDistanceKm: 5, page: 2 }),
    );
    expect(tx.class_posts.findMany.mock.calls[0][0]).toMatchObject({
      skip: 20,
      take: 21,
    });
    expect(anchor).not.toHaveBeenCalled();
    expect(h.matrix).not.toHaveBeenCalled();
  });
  it('filters and orders Tutor class results before paging without retaining Learner address fields', async () => {
    const h = fixture();
    vi.spyOn(h.distances, 'anchor').mockResolvedValue(p);
    h.matrix.mockResolvedValue([estimate(9), estimate(1), estimate(4)]);
    const rows = ['far', 'near', 'middle'].map((id) => ({
      id,
      title: id,
      format: 'in_person',
      address_id: 'a',
      learner_id: 'owner',
      class_listing_prices: { fee_per_session_minor: 100000n, currency: 'VND' },
      tutoring_requests: [],
    }));
    const tx = {
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn().mockResolvedValue([]),
      class_posts: { findMany: vi.fn().mockResolvedValue(rows) },
      class_applications: { findMany: vi.fn().mockResolvedValue([{ class_post_id: 'middle' }]) },
    };
    const service = new ClassesReadService(
      {
        $transaction: async (work: (client: typeof tx) => unknown) => work(tx),
      } as unknown as PrismaService,
      h.distances,
    );
    const result = await service.list(
      { userId: 'tutor', role: 'tutor' } as never,
      Object.assign(new ClassSearchQueryDto(), {
        maxDistanceKm: 5,
        sort: 'distance_asc',
        limit: 1,
        page: 2,
      }),
    );
    expect(tx.class_posts.findMany.mock.calls[0][0]).toMatchObject({
      skip: 0,
      take: 201,
    });
    expect(result.data.map((row) => row.id)).toEqual(['middle']);
    expect(result.data[0]).toMatchObject({ viewerHasActiveApplication: true });
    expect(tx.class_applications.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tutor_profiles: { user_id: 'tutor' } }),
    }));
    expect(result.meta.hasMore).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(
      /latitude|longitude|address_id|learner_id|address_line/,
    );
    expect(h.db.user_addresses.findMany).toHaveBeenCalledOnce();
    expect(h.matrix).toHaveBeenCalledOnce();
  });
});
