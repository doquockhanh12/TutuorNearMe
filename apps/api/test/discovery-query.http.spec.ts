import { offlineDistances } from './location-fixture.js';
import 'reflect-metadata';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TutorDiscoveryController } from '../src/tutors/discovery/tutor-discovery.controller.js';
import { TutorDiscoveryQueryDto } from '../src/tutors/discovery/tutor-discovery-query.dto.js';
import { TutorDiscoveryService } from '../src/tutors/discovery/tutor-discovery.service.js';
import { IdentityVerificationGuard } from '../src/authorization/identity-verification.guard.js';

const math = '11111111-1111-4111-8111-111111111111';
const english = '22222222-2222-4222-8222-222222222222';

describe('Tutor discovery query HTTP validation (service isolated, authorization covered by discovery-phase2)', () => {
  let app: INestApplication;
  const service = { list: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 20, hasMore: false } }) };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [TutorDiscoveryController],
      providers: [{ provide: TutorDiscoveryService, useValue: service }],
    }).overrideGuard(IdentityVerificationGuard).useValue({ canActivate: () => true }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    // Transport contract fixture only; real authorization is tested in discovery-phase2.
    app.use((req: { auth?: unknown }, _res: unknown, next: () => void) => { req.auth = { userId: math, role: 'learner' }; next(); });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { vi.clearAllMocks(); });
  it('transforms UUIDCSV OR groups while preserving exact decimal strings and legacy singular fields', async () => {
    const result = await request(app.getHttpServer()).get('/api/tutors').query({
      disciplineIds: `${math},${english}`, educationLevelIds: math, disciplineId: math,
      q: 'Đại số', category: 'toan', minFee: '9007199254740993', maxFee: '9223372036854775807',
      sort: 'price_asc', format: 'online', limit: '2', page: '3',
    });
    expect(result.status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(expect.objectContaining({
      disciplineIds: [math, english], educationLevelIds: [math], disciplineId: math,
      minFee: '9007199254740993', maxFee: '9223372036854775807', sort: 'price_asc', page: 3, limit: 2,
    }), math);
  });
  it.each([
    'disciplineIds=', 'disciplineIds=bad', `disciplineIds=${math},`, `disciplineIds=${Array(21).fill(math).join(',')}`,
    'educationLevelIds=bad', 'minFee=-1', 'maxFee=1.5', 'maxFee=1e6', 'maxFee=001', 'maxFee=10000000000000000000',
    'sort=rating', 'sort=price_desc', 'category=unknown', 'role=admin', 'identity_verification_status=verified',
    'limit=51', 'page=0', 'format=hybrid', 'areaId=anything', 'maxDistanceKm=0', 'maxDistanceKm=201', 'maxDistanceKm=NaN', `learnerId=${english}`, 'latitude=10',
  ])('rejects invalid or unsupported input %s before calling service', async query => {
    expect((await request(app.getHttpServer()).get(`/api/tutors?${query}`)).status).toBe(400);
    expect(service.list).not.toHaveBeenCalled();
  });
  it('passes validated radius and distance ordering with the authenticated actor', async () => {
    expect((await request(app.getHttpServer()).get('/api/tutors?maxDistanceKm=5.2&sort=distance_asc&page=2')).status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(expect.objectContaining({ maxDistanceKm: 5.2, sort: 'distance_asc', page: 2 }), math);
  });
});

const dbEnabled = process.env.DISCOVERY_QUERY_DB_TEST === '1';
describe.runIf(dbEnabled)('Tutor discovery readonly PostgreSQL queries under actual tnm_backend', () => {
  let prisma: PrismaService;
  let runtime: Pool;
  let service: TutorDiscoveryService;
  beforeAll(async () => {
    const value = process.env.DISCOVERY_QUERY_DATABASE_URL;
    if (!value) throw new Error('Dedicated runtime DB URL required');
    const url = new URL(value);
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/tnm_persistent_test' || url.username !== 'tnm_backend') {
      throw new Error('Readonly discovery tests require the dedicated loopback tnm_backend connection');
    }
    runtime = new Pool({ connectionString: value, options: '-c default_transaction_read_only=on' });
    expect((await runtime.query('SELECT current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows)
      .toEqual([{ role: 'tnm_backend', rolsuper: false, rolbypassrls: false }]);
    // Prisma uses the same restricted role; no fixture changes or privileged connection are available.
    const readonly = new URL(value); readonly.searchParams.set('options', '-c default_transaction_read_only=on');
    prisma = new PrismaService(new ConfigService({ DATABASE_URL: readonly.href }));
    await prisma.$connect(); service = new TutorDiscoveryService(prisma, offlineDistances());
  });
  afterAll(async () => { await prisma?.$disconnect(); await runtime?.end(); });

  it('returns globally ordered minimum canonical offering fees before page slicing with deterministic ties', async () => {
    const expected = (await runtime.query<{ id: string }>(`
      SELECT t.id FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
      JOIN public.tutor_offerings o ON o.tutor_id=t.id JOIN public.disciplines d ON d.id=o.discipline_id
      JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
      WHERE t.moderation_status='approved' AND u.role='tutor' AND u.status='active'
        AND u.identity_verification_status='verified' AND o.status='active' AND d.is_active
      GROUP BY t.id,t.created_at ORDER BY min(p.fee_per_session_minor),t.created_at DESC,t.id DESC
    `)).rows;
    expect(expected.length).toBeGreaterThan(2);
    for (const page of [1, 2, 3]) {
      const result = await service.list(Object.assign(new TutorDiscoveryQueryDto(), { page, limit: 1, sort: 'price_asc' }));
      expect(result.data.map(row => row.id)).toEqual(expected.slice(page - 1, page).map(row => row.id));
      expect(result.meta.hasMore).toBe(expected.length > page);
    }
  });
  it('combines current catalog/level/format/text/fee filters on a single offering under runtime RLS', async () => {
    const candidates = await runtime.query<{ tutor_id: string; discipline_id: string; education_level_id: string; format: 'online' | 'in_person'; fee: string; title: string }>(`
      SELECT t.id AS tutor_id,o.discipline_id,el.id AS education_level_id,f.format,
        p.fee_per_session_minor::text AS fee,o.title
      FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
      JOIN public.tutor_offerings o ON o.tutor_id=t.id JOIN public.disciplines d ON d.id=o.discipline_id
      JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
      JOIN public.tutor_offering_formats f ON f.offering_id=o.id
      JOIN public.tutor_offering_education_levels ol ON ol.offering_id=o.id
      JOIN public.education_levels el ON el.id=ol.education_level_id
      WHERE t.moderation_status='approved' AND u.role='tutor' AND u.status='active'
        AND u.identity_verification_status='verified' AND o.status='active' AND d.is_active AND el.is_active AND el.is_selectable
      ORDER BY t.id,o.id LIMIT 1
    `);
    expect(candidates.rows).toHaveLength(1);
    const chosen = candidates.rows[0];
    for (const sort of ['recent', 'price_asc'] as const) {
      const result = await service.list(Object.assign(new TutorDiscoveryQueryDto(), {
        sort, limit: 50, q: chosen.title, disciplineIds: [chosen.discipline_id], educationLevelIds: [chosen.education_level_id],
        format: chosen.format, minFee: chosen.fee, maxFee: chosen.fee,
      }));
      expect(result.data.some(row => row.id === chosen.tutor_id)).toBe(true);
      for (const row of result.data) for (const offering of row.tutor_offerings) {
        expect(offering.discipline_id).toBe(chosen.discipline_id);
        expect(offering.class_listing_prices?.fee_per_session_minor).toBe(chosen.fee);
        expect(offering.tutor_offering_education_levels.some(level => level.education_level_id === chosen.education_level_id)).toBe(true);
        expect(offering.tutor_offering_formats.some(format => format.format === chosen.format)).toBe(true);
      }
    }
  });
  it('treats SQL injection strings as bound search text and never changes visibility', async () => {
    for (const sort of ['recent', 'price_asc'] as const) {
      const result = await service.list(Object.assign(new TutorDiscoveryQueryDto(), { sort, q: "'); SELECT pg_sleep(9); --" }));
      expect(result.data).toEqual([]);
    }
  });
});
