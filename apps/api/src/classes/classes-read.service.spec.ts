import { offlineLocationProviders } from '../../test/location-fixture.js';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto } from '../common/read-api.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ClassesReadService } from './classes-read.service.js';

describe('owned class application/offering reads (unit boundary adapter)', () => {
  const actor: AuthPrincipal = { userId: 'learner', authUserId: 'auth', sessionId: 'session', role: 'learner', expiresAt: 1 };
  const db = { $transaction: vi.fn(), $executeRaw: vi.fn().mockResolvedValue(1), $queryRaw: vi.fn().mockResolvedValue([]), class_posts: { findFirst: vi.fn(), findMany: vi.fn() }, class_applications: { findFirst: vi.fn(), findMany: vi.fn() }, tutor_offerings: { findMany: vi.fn() } };
  let service: ClassesReadService;
  beforeEach(async () => {
    vi.resetAllMocks(); actor.role = 'learner';
    db.$transaction.mockImplementation(async (work: (tx: typeof db) => unknown) => work(db)); db.$executeRaw.mockResolvedValue(1); db.$queryRaw.mockResolvedValue([]);
    db.class_posts.findFirst.mockResolvedValue({ id: 'class' }); db.class_applications.findMany.mockResolvedValue([]);
    db.class_applications.findFirst.mockResolvedValue({ id: 'application' });
    db.tutor_offerings.findMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({ providers: [...offlineLocationProviders(),ClassesReadService, { provide: PrismaService, useValue: db }] }).compile();
    service = module.get(ClassesReadService);
  });

  it('denies applicant list for foreign learner class without querying its candidates', async () => {
    db.class_posts.findFirst.mockResolvedValue(null);
    await expect(service.applications(actor, new PageQueryDto(), 'foreign')).rejects.toMatchObject({ status: 404 });
    expect(db.class_applications.findMany).not.toHaveBeenCalled();
  });

  it('scopes learner application query through own class and returns exact money without identity/contact evidence', async () => {
    db.class_applications.findMany.mockResolvedValue([{ id: 'application', proposed_fee_minor: 9007199254740993n, class_posts_class_applications_class_post_idToclass_posts: { id: 'class', class_listing_prices: { fee_per_session_minor: 9007199254740993n, currency: 'VND' }, tutoring_requests: [] } }]);
    const result = await service.applications(actor, new PageQueryDto(), 'class');
    expect(result.data[0].proposed_fee_minor).toBe('9007199254740993');
    const query = db.class_applications.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({ class_post_id: 'class', class_posts_class_applications_class_post_idToclass_posts: { learner_id: 'learner' } });
    expect(query.select.tutor_profiles.select.users_tutor_profiles_user_idTousers.select).toEqual({ display_name: true });
  });

  it('Tutor receives only own applications for the requested class', async () => {
    actor.role = 'tutor';
    await service.applications(actor, new PageQueryDto(), 'class');
    expect(db.class_applications.findMany.mock.calls[0][0].where).toMatchObject({ tutor_profiles: { user_id: actor.userId }, class_post_id: 'class' });
  });

  it('denies a class-scoped list before reading candidates when the Tutor has no application there', async () => {
    actor.role = 'tutor';
    db.class_applications.findFirst.mockResolvedValue(null);
    await expect(service.applications(actor, new PageQueryDto(), 'foreign')).rejects.toMatchObject({ status: 404 });
    expect(db.class_applications.findMany).not.toHaveBeenCalled();
  });

  it('own matched class read exposes only the accepted request id and keeps participant scoping', async () => {
    db.class_posts.findMany.mockResolvedValue([{ id: 'class', status: 'matched',
      class_listing_prices: { fee_per_session_minor: 150000n, currency: 'VND' },
      tutoring_requests: [{ id: 'request', learner_id: actor.userId }],
    }]);
    const result = await service.list(actor, new PageQueryDto());
    expect(result.data[0].request_id).toBe('request');
    expect(result.data[0]).not.toHaveProperty('tutoring_requests');
    const query = db.class_posts.findMany.mock.calls[0][0];
    expect(query.where.AND[0].learner_id).toBe(actor.userId);
    expect(query.select.tutoring_requests).toMatchObject({ where: { status: 'accepted', learner_id: actor.userId }, select: { id: true, learner_id: true } });
  });

  it('returns saved weekly proposals on detail and batches list reads with an actor-bound transaction', async () => {
    const schedule = { timezone: 'UTC', weeklySlots: [{ id: 'proposal', weekday: 1, startsAt: '09:00', sessionMinutes: 60 }] };
    const row = { id: 'class', status: 'open', class_listing_prices: { fee_per_session_minor: 150000n, currency: 'VND' }, tutoring_requests: [] };
    db.class_posts.findFirst.mockResolvedValue(row); db.$queryRaw.mockResolvedValue([{ schedule, publicRevision: '7' }]);
    expect(await service.detail(actor, 'class')).toMatchObject({ schedule, publicRevision: '7' });
    expect(db.$executeRaw.mock.calls[0][1]).toBe(actor.userId);
    db.class_posts.findMany.mockResolvedValue([row]); db.$queryRaw.mockResolvedValue([{ id: 'class', schedule }]);
    expect((await service.list(actor, new PageQueryDto())).data[0]).toMatchObject({ schedule });
    expect(db.$queryRaw.mock.calls.at(-1)?.[0].join('')).toContain('jsonb_array_elements_text');
  });

  it('foreign detail remains 404 and never leaks a relationship id', async () => {
    db.class_posts.findFirst.mockResolvedValue(null);
    await expect(service.detail(actor, 'foreign')).rejects.toMatchObject({ status: 404 });
    expect(db.class_posts.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'foreign', learner_id: actor.userId });
  });

  it('open classes and relationship ownership mismatches return a null request id', async () => {
    db.class_posts.findMany.mockResolvedValue([
      { id: 'open', status: 'open', class_listing_prices: { fee_per_session_minor: 150000n, currency: 'VND' }, tutoring_requests: [{ id: 'pending', learner_id: actor.userId }] },
      { id: 'bad-link', status: 'matched', class_listing_prices: { fee_per_session_minor: 150000n, currency: 'VND' }, tutoring_requests: [{ id: 'foreign', learner_id: 'someone-else' }] },
    ]);
    expect((await service.list(actor, new PageQueryDto())).data.map(row => row.request_id)).toEqual([null, null]);
    actor.role = 'tutor';
    expect((await service.list(actor, new PageQueryDto())).data.map(row => row.request_id)).toEqual([null, null]);
  });

  it('own offerings include archived listings and exact price, legacy missing price stays null', async () => {
    db.tutor_offerings.findMany.mockResolvedValue([
      { id: 'active', status: 'active', class_listing_prices: { fee_per_session_minor: 123000n, currency: 'VND' } },
      { id: 'legacy', status: 'archived', class_listing_prices: null },
    ]);
    const result = await service.ownOfferings('tutor-user', new PageQueryDto());
    expect(db.tutor_offerings.findMany.mock.calls[0][0].where.tutor_profiles).toEqual({ user_id: 'tutor-user' });
    expect(result.data).toMatchObject([{ feePerSessionMinor: '123000', currency: 'VND' }, { feePerSessionMinor: null, currency: null }]);
  });
});
