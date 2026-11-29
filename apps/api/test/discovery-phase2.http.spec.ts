import { offlineLocationProviders } from './location-fixture.js';
import 'reflect-metadata';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { SupabaseAuthGuard } from '../src/auth/supabase-auth.guard.js';
import { AccountSessionService } from '../src/auth/account-session.service.js';
import { AppSessionTokenCodec } from '../src/auth/app-session-token.js';
import { IdentityVerificationGuard } from '../src/authorization/identity-verification.guard.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TutorDiscoveryController } from '../src/tutors/discovery/tutor-discovery.controller.js';
import { TutorDiscoveryService } from '../src/tutors/discovery/tutor-discovery.service.js';
import { UsersService } from '../src/users/users.service.js';

const USER = '11111111-1111-4111-8111-111111111111';
const AUTH = '22222222-2222-4222-8222-222222222222';
const TUTOR = '33333333-3333-4333-8333-333333333333';
const SUBJECT = '44444444-4444-4444-8444-444444444444';
const LEVEL = '55555555-5555-4555-8555-555555555555';
const CONTEXT='66666666-6666-4666-8666-666666666666',GRANT='77777777-7777-4777-8777-777777777777';
const accountHeaders={'X-Account-Id':USER,'X-Account-Context':CONTEXT};
const config=new ConfigService({NODE_ENV:'development',FRONTEND_URL:'http://localhost:5173',CSRF_HMAC_KEY:Buffer.alloc(32,7).toString('base64url')});
let accessToken:string;
const identity = { id: USER, role: 'learner', status: 'active', identity_verification_status: 'unverified' };
const fixture = {
  id: TUTOR, public_slug: 'public-tutor', experience_months: 24,
  university: 'University', major: 'Math', bio: 'Detail biography', teaching_approach: 'Detail teaching approach', session_minutes: 45,
  moderation_status: 'approved', user_id: AUTH, base_address_id: SUBJECT, base_fee_minor: 999n,
  rejection_reason: 'private', tutor_verification_documents: [{ object_key: 'private-cccd' }],
  user_addresses: { address_line: 'private street', latitude: 1, longitude: 2 },
  users_tutor_profiles_user_idTousers: { display_name: 'Public Tutor', role: 'tutor', status: 'active', identity_verification_status: 'verified', email: 'private@test.invalid', phone_e164: '+private', legal_name: 'private legal', date_of_birth: 'private DOB', cccd_hash: 'private hash' },
  tutor_subjects: [{ subject_id: SUBJECT, subjects: { name: 'Math', is_active: true }, fee_minor: 999n }],
  tutor_levels: [{ education_level_id: LEVEL, education_levels: { name: 'Grade 10', is_active: true } }],
  tutor_formats: [{ format: 'online' }],
  tutor_offerings: [{ id: SUBJECT, title: 'Math Grade 10', description: 'Fixed class content', discipline_id: SUBJECT, status: 'active', disciplines: { name: 'Math', is_active: true }, session_minutes: 45, fee_minor: 999n,
    tutor_offering_formats: [{ format: 'online' }], tutor_offering_education_levels: [{ education_level_id: LEVEL, education_levels: { name: 'Grade 10', is_active: true } }],
    class_listing_prices: { fee_per_session_minor: 220000n, currency: 'VND' } }],
};
type Select = { [key: string]: true | { select: Select } };
function project(row: Record<string, unknown>, select: Select): Record<string, unknown> {
  return Object.fromEntries(Object.entries(select).map(([key, rule]) => {
    const value = row[key];
    return [key, rule === true || value == null ? value : Array.isArray(value)
      ? value.map(item => project(item, rule.select)) : project(value as Record<string, unknown>, rule.select)];
  }));
}
type ProfileWhere = {
  id?: string; moderation_status: string;
  users_tutor_profiles_user_idTousers: { role: string; status: string; identity_verification_status: string };
};
function visible(where: ProfileWhere) {
  const owner = fixture.users_tutor_profiles_user_idTousers;
  return (!where.id || where.id === fixture.id) && where.moderation_status === fixture.moderation_status &&
    Object.entries(where.users_tutor_profiles_user_idTousers).every(([key, value]) => owner[key as keyof typeof owner] === value);
}
let sessionActive = true;
const db = {
  public_users: { findUnique: vi.fn(async () => ({ ...identity })) },
  tutor_offerings: {
    findMany: vi.fn(async ({ where, select }: { where: { tutor_profiles: { is: ProfileWhere } }; select: Select }) =>
      visible(where.tutor_profiles.is) ? [project({ ...fixture.tutor_offerings[0], tutor_profiles: fixture }, select)] : []),
  },
  tutor_profiles: {
    findMany: vi.fn(async ({ where, select }: { where: ProfileWhere; select: Select }) => visible(where) ? [project(fixture, select)] : []),
    findFirst: vi.fn(async ({ where, select }: { where: ProfileWhere; select: Select }) => visible(where) ? project(fixture, select) : null),
  },
  $queryRaw: vi.fn(async (parts: TemplateStringsArray) => parts.join('').includes('auth_v5_session_lookup')
    ? sessionActive && identity.status==='active' ? [{ account_id:USER,auth_user_id:AUTH,role:identity.role,grant_id:GRANT,method:'email_password',context_id:CONTEXT,credential_revision:'1',grant_revision:'1',expires_at:new Date(Date.now()+300000),access_scope:'business' }] : []
    : [{ id: SUBJECT, starts_at: new Date('2030-10-15T10:00:00Z'), ends_at: new Date('2030-10-15T10:45:00Z'), session_minutes_snapshot: 45 }]),
};

describe('phase2 discovery HTTP authorization and projection (real V5 app JWT, isolated DB)', () => {
  let app: INestApplication;
  const get = (path: string) => request(app.getHttpServer()).get(path).set(accountHeaders).set('Authorization', `Bearer ${accessToken}`);
  const availability = '/api/tutors/' + TUTOR + '/availability?from=2030-10-15T00:00:00Z&to=2030-10-16T00:00:00Z';
  beforeAll(async () => {
    accessToken=await new AppSessionTokenCodec(config.getOrThrow<string>('CSRF_HMAC_KEY')).issue({accountId:USER,authUserId:AUTH,sessionId:SUBJECT,grantId:GRANT,context:CONTEXT,loginMethod:'email_password',credentialRevision:'1',grantRevision:'1'},300);
    const module = await Test.createTestingModule({
      controllers: [TutorDiscoveryController],
      providers: [...offlineLocationProviders(),TutorDiscoveryService, IdentityVerificationGuard, UsersService, AccountSessionService, SupabaseAuthGuard, RolesGuard,
        { provide: PrismaService, useValue: db },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalGuards(module.get(SupabaseAuthGuard), new RolesGuard(module.get(Reflector)));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => {
    Object.assign(identity, { role: 'learner', status: 'active', identity_verification_status: 'unverified' });
    Object.assign(fixture, { moderation_status: 'approved' });
    Object.assign(fixture.users_tutor_profiles_user_idTousers, { role: 'tutor', status: 'active', identity_verification_status: 'verified' });
    sessionActive = true;
    vi.clearAllMocks();
  });

  it.each(['unverified', 'pending', 'rejected', 'verified'])('allows %s learner cards with no detail or private fields', async state => {
    identity.identity_verification_status = state;
    const result = await get('/api/tutors');
    expect(result.status).toBe(200);
    const card = result.body.data[0];
    expect(Object.keys(card).sort()).toEqual(['id', 'offeringId', 'public_slug', 'experience_months', 'users_tutor_profiles_user_idTousers', 'tutor_subjects', 'tutor_formats', 'tutor_levels', 'tutor_offerings', 'distanceKm', 'travelMinutes', 'distanceStatus'].sort());
    expect(card.users_tutor_profiles_user_idTousers).toEqual({ display_name: 'Public Tutor' });
    expect(card.tutor_offerings[0].class_listing_prices).toEqual({ fee_per_session_minor: '220000', currency: 'VND' });
    expect(JSON.stringify(result.body)).not.toMatch(/private|Detail|999/);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(db.tutor_profiles.findFirst).not.toHaveBeenCalled();
  });

  it.each(['unverified', 'pending', 'rejected', 'VERIFIED', 'unknown'])('blocks %s detail and availability including query bypass attempts', async state => {
    identity.identity_verification_status = state;
    for (const path of ['/api/tutors/' + TUTOR, '/api/tutors/' + TUTOR + '?identity_verification_status=verified', availability]) {
      const result = await get(path);
      expect(result.status).toBe(403);
      expect(result.body.code).toBe('IDENTITY_VERIFICATION_REQUIRED');
    }
    expect(db.tutor_profiles.findFirst).not.toHaveBeenCalled();
    expect(db.$queryRaw.mock.calls.every(([parts]) => parts.join('').includes('auth_v5_session_lookup'))).toBe(true);
  });

  it('returns verified detail allowlist and keeps retired availability private', async () => {
    identity.identity_verification_status = 'verified';
    const detail = await get('/api/tutors/' + TUTOR);
    expect(detail.status).toBe(200);
    expect(detail.body.bio).toBe('Detail biography');
    expect(detail.body.teaching_approach).toBe('Detail teaching approach');
    expect(JSON.stringify(detail.body)).not.toMatch(/private|999|legal_name|date_of_birth|cccd|latitude|longitude/);
    const slots = await get(availability);
    expect(slots.status).toBe(410);
    expect(slots.body.code).toBe('SHARED_AVAILABILITY_RETIRED');
    expect(JSON.stringify(slots.body)).not.toMatch(/private street|latitude|longitude/);
  });

  it('requires authenticated learner and active session', async () => {
    expect((await request(app.getHttpServer()).get('/api/tutors')).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/api/tutors').set(accountHeaders).set('Authorization', 'Bearer invalid')).status).toBe(401);
    sessionActive = false;
    expect((await get('/api/tutors')).status).toBe(401);
    sessionActive = true;
    for (const role of ['tutor', 'admin']) {
      identity.role = role;
      expect((await get('/api/tutors')).status).toBe(403);
    }
    identity.role = 'learner'; identity.status = 'suspended';
    expect((await get('/api/tutors')).status).toBe(401);
    expect(db.tutor_offerings.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['moderation', 'pending'], ['moderation', 'rejected'], ['role', 'learner'],
    ['status', 'suspended'], ['identity', 'unverified'], ['identity', 'pending'], ['identity', 'rejected'],
  ])('hides tutor with %s=%s from every endpoint', async (field, value) => {
    identity.identity_verification_status = 'verified';
    if (field === 'moderation') fixture.moderation_status = value;
    else fixture.users_tutor_profiles_user_idTousers[field === 'identity' ? 'identity_verification_status' : field as 'role' | 'status'] = value;
    expect((await get('/api/tutors')).body.data).toEqual([]);
    expect((await get('/api/tutors/' + TUTOR)).status).toBe(404);
    expect((await get(availability)).status).toBe(410);
    expect(db.$queryRaw.mock.calls.every(([parts]) => parts.join('').includes('auth_v5_session_lookup'))).toBe(true);
  });

  it.each(['limit=51', 'page=0', 'page=10001', 'limit=1.5', 'order=random', 'subjectId=bad', 'disciplineId=bad', 'educationLevelId=bad', 'format=hybrid', 'q=a&q=b', 'q=' + 'a'.repeat(101), 'areaId=' + SUBJECT, 'include=private', 'userId=' + AUTH])('rejects invalid or unapproved filter %s', async query => {
    expect((await get('/api/tutors?' + query)).status).toBe(400);
    expect(db.tutor_offerings.findMany).not.toHaveBeenCalled();
  });

  it('uses stable bounded pagination and ANDed public filters', async () => {
    const response = await get('/api/tutors?page=2&limit=1&order=asc&q=Public&subjectId=' + SUBJECT + '&disciplineId=' + SUBJECT + '&educationLevelId=' + LEVEL + '&format=online');
    expect(response.status).toBe(200);
    const matchingOffering = {
      discipline_id: SUBJECT, status: 'active', disciplines: { is_active: true, subjects: { some: { id: SUBJECT, is_active: true } } }, class_listing_prices: { isNot: null },
      tutor_offering_education_levels: { some: { education_level_id: LEVEL, education_levels: { is_active: true, is_selectable: true } } },
      tutor_offering_formats: { some: { format: 'online' } },
    };
    expect(db.tutor_offerings.findMany.mock.calls[0][0]).toMatchObject({
      skip: 1, take: 2, orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      where: {
        ...matchingOffering,
        tutor_profiles: { is: { moderation_status: 'approved',
          users_tutor_profiles_user_idTousers: { role: 'tutor', status: 'active', identity_verification_status: 'verified' } } },
        AND: [{ OR: [
          { title: { contains: 'Public', mode: 'insensitive' } },
          { description: { contains: 'Public', mode: 'insensitive' } },
          { disciplines: { name: { contains: 'Public', mode: 'insensitive' } } },
          { tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: { contains: 'Public', mode: 'insensitive' } } } },
        ] }],
      },
    });
    expect(db.tutor_offerings.findMany.mock.calls[0][0].where).not.toHaveProperty('tutor_levels');
    expect(db.tutor_offerings.findMany.mock.calls[0][0].where).not.toHaveProperty('tutor_formats');
    expect(response.body.data[0].tutor_offerings).toEqual([{
      id: SUBJECT, title: 'Math Grade 10', description: 'Fixed class content', discipline_id: SUBJECT,
      session_minutes: 45, disciplines: { name: 'Math' }, tutor_offering_formats: [{ format: 'online' }],
      tutor_offering_education_levels: [{ education_level_id: LEVEL, education_levels: { name: 'Grade 10' } }],
      class_listing_prices: { fee_per_session_minor: '220000', currency: 'VND' },
    }]);
    expect(response.body.meta).toEqual({ page: 2, limit: 1, hasMore: false });
  });

  it('rejects verified detail query injection and invalid UUIDs', async () => {
    identity.identity_verification_status = 'verified';
    for (const path of ['/api/tutors/' + TUTOR + '?include=private', '/api/tutors/bad']) {
      expect((await get(path)).status).toBe(400);
    }
    expect(db.tutor_profiles.findFirst).not.toHaveBeenCalled();
  });
});
