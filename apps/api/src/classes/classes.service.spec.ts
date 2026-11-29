import { offlineRouting } from '../../test/location-fixture.js';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ClassesService, creatorFee } from './classes.service.js';
import { CreateClassDto, CreateClassRequestDto, CreateOfferingDto } from './class-tuition.dto.js';
import { ClassesController, FundPendingRequestDto } from './classes.controller.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { LearnerFundingConsentDto } from './class-management.dto.js';

const schedule = { timezone: 'UTC', slots: [{ weekday: 2, startsAt: '10:00' }] };
const tutor = { id: 'tutor', user_id: 'owner', moderation_status: 'approved', identity_verification_status: 'verified', account_status: 'active', status: 'active', role: 'tutor' };
const offering = { id: 'offering', tutor_id: tutor.id, discipline_id: 'discipline', session_minutes: 45, status: 'active' };
const post = { id: 'class', learner_id: 'learner', discipline_id: 'discipline', status: 'open', moderation_status: 'approved',
  format: 'online', address_id: null, learning_goal: 'Learn', selected_application_id: null };
const slot = { id: 'slot', starts_at: new Date('2030-10-15T10:00:00Z'), ends_at: new Date('2030-10-15T10:45:00Z'), status: 'proposed',
  source_tutor_availability_slot_id: 'availability', source_class_post_schedule_slot_id: null };
const application = { id: 'application', class_post_id: post.id, tutor_id: tutor.id, status: 'submitted',
  proposed_fee_minor: 220000n, currency: 'VND', offering_id: offering.id };
const request = { id: 'request', learner_id: 'learner', tutor_id: tutor.id, source_type: 'direct', status: 'pending',
  class_post_id: null, offering_id: offering.id, discipline_id: 'discipline', address_id: null,
  fee_per_session_minor: 220000n, currency: 'VND', request_formats: [{ format: 'online' }] };

function harness() {
  const accounts: Record<string, { role: string; status: string; identity_verification_status: string }> = {
    owner: { role: 'tutor', status: 'active', identity_verification_status: 'verified' },
    learner: { role: 'learner', status: 'active', identity_verification_status: 'verified' },
  };
  const price = { fee_per_session_minor: 220000n, currency: 'VND' };
  const moderation = { offering: 'approved' };
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
      const sql = strings.join('?');
      if (sql.includes('FROM public.core_api_mutation_receipts')) return [];
      if (sql.includes('FROM public.users')) return [accounts[String(values[0])] ?? { identity_verification_status: 'verified', status: 'active', role: 'learner' }];
      if (sql.includes('tutor_new_class_allowed')) return [{ allowed: true }];
      if (sql.includes('tutor_occupation_for_publication')) return [{ ready: true }];
      if (sql.includes('screen_offering_publication')) return [{ result: { moderation_status: moderation.offering } }];
      if (sql.includes('screen_class_post_publication')) return [{ result: { moderation_status: 'approved' } }];
      if (sql.includes('accept_direct_request_consent')) return [{ result: {
        id: String(values[0]), status: 'pending', consentStatus: 'approved', consentDeadline: '2030-10-14T10:00:00.000Z',
        fundingRequestedAt: '2030-10-14T08:00:00.000Z', fundingDeadline: '2030-10-15T08:00:00.000Z',
      } }];
      if (sql.includes('tnm_private.reserve_request_tuition(')) return [{ result: { requestId: String(values[0]), fundingStatus: 'reserved',
        amountMinor: '220000', currency: 'VND', sessionCount: 1, expiresAt: '2030-10-15T10:00:00.000Z' } }];
      if (sql.includes('class_post_schedule_public')) return [{ data: { timezone: 'UTC', weeklySlots: [{ id: 'class-proposal', weekday: 2, startsAt: '10:00', sessionMinutes: 45 }] } }];
      if (sql.includes('offering_schedule_public')) return [{ data: { timezone: 'UTC', weeklySlots: [{ id: 'slot', weekday: 2, startsAt: '10:00', sessionMinutes: 45 }, { id: 'slot-2', weekday: 3, startsAt: '10:00', sessionMinutes: 45 }] } }];
      if (sql.includes('enqueue_scheduling_candidate')) return [{ result: { requestId: String(values[1]), batchId: 'batch', status: 'queued' } }];
      if (sql.includes('class_listing_prices')) return [price];
      if (sql.includes('tutor_profiles')) return [tutor];
      if (sql.includes('class_posts')) return [post];
      return [{ id: 'request' }];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    tutor_profiles: { findUnique: vi.fn().mockResolvedValue(tutor) },
    disciplines: { findFirst: vi.fn().mockResolvedValue({ id: 'discipline', level_scheme: 'academic' }) },
    education_levels: { findMany: vi.fn().mockResolvedValue([{ id: 'grade' }]) },
    skill_levels: { findMany: vi.fn().mockResolvedValue([{ id: 'basic' }]) },
    tutor_offerings: { findFirst: vi.fn<() => Promise<typeof offering | null>>().mockResolvedValue(offering),
      create: vi.fn().mockResolvedValue({ id: 'new-offering', status: 'draft' }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { status?: string } }) => ({ id: where.id, status: data.status })),
    },
    tutor_offering_formats: { findUnique: vi.fn().mockResolvedValue({ offering_id: offering.id }), count: vi.fn().mockResolvedValue(1) },
    tutor_offering_education_levels: { findMany: vi.fn().mockResolvedValue([]) },
    tutor_offering_skill_levels: { findMany: vi.fn().mockResolvedValue([]) },
    class_post_skill_levels: { findMany: vi.fn().mockResolvedValue([]) },
    class_post_education_levels: { findMany: vi.fn<() => Promise<Array<{ education_level_id: string }>>>().mockResolvedValue([]) },
    request_levels: { findMany: vi.fn().mockResolvedValue([]) },
    tutor_availability_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
    user_addresses: { findFirst: vi.fn().mockResolvedValue(null) },
    class_posts: { findFirst: vi.fn().mockResolvedValue({ learner_id: post.learner_id }), create: vi.fn().mockResolvedValue({ id: post.id, status: 'open', moderation_status: 'pending' }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ ...post }), update: vi.fn().mockResolvedValue(post) },
    class_applications: { create: vi.fn().mockResolvedValue({ id: application.id, status: 'submitted' }),
      findFirst: vi.fn().mockResolvedValue({ tutor_id: tutor.id }), findUniqueOrThrow: vi.fn().mockResolvedValue({ ...application }), update: vi.fn() },
    class_post_schedule_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
    platform_settings: { findUnique: vi.fn().mockResolvedValue({ value: 1000 }) },
    escrows: { findFirst: vi.fn().mockResolvedValue(null) },
    tutoring_requests: { create: vi.fn().mockResolvedValue({ id: request.id, status: 'pending' }),
      findFirst: vi.fn().mockResolvedValue(null), findUniqueOrThrow: vi.fn().mockResolvedValue({ ...request }), update: vi.fn() },
    request_schedule_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
    confirmed_schedule_slots: { create: vi.fn().mockResolvedValue({ id: 'confirmed' }) },
    lessons: { create: vi.fn().mockResolvedValue({ id: 'lesson' }) },
    messages: { findFirst: vi.fn().mockResolvedValue({ id: 'message', conversation_id: 'conversation',
      conversations: { kind: 'tutoring', class_post_id: post.id, conversation_participants: [
        { user_id: 'owner', users: { role: 'tutor' } }, { user_id: 'learner', users: { role: 'learner' } },
      ] } }) },
    commercial_offers: { create: vi.fn().mockResolvedValue({ id: 'offer', status: 'pending' }),
      findFirst: vi.fn().mockResolvedValue({ tutor_user_id: 'owner', class_post_id: null }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'offer', tutor_user_id: 'owner', learner_user_id: 'learner',
        class_post_id: null, offering_id: 'offering', discipline_id: 'discipline', status: 'pending', sessions_count: 1,
        fee_per_session_minor: 220000n, currency: 'VND', format: 'online', address_id: null }), update: vi.fn() },
    offer_session_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
  };
  const db = { $transaction: vi.fn(async (work: (tx: unknown) => unknown) => work(tx)) };
  return { service: new ClassesService(db as unknown as PrismaService, new SchedulingService(db as unknown as PrismaService), offlineRouting()), tx, db, price, accounts, moderation };
}

function finalize(h: ReturnType<typeof harness>) {
  return (h.service as unknown as { confirmScheduled(tx: unknown, requestId: string): Promise<unknown> }).confirmScheduled(h.tx, 'request');
}

describe('creator-owned class tuition', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-10-01T00:00:00Z')); h = harness(); });
  afterEach(() => vi.useRealTimers());

  it.each(['0', '-1', '1.5', '1e3', '9223372036854775808'])('rejects invalid tuition %s', (value) => {
    expect(() => creatorFee(value)).toThrow(BadRequestException);
  });
  it('preserves BIGINT precision', () => expect(creatorFee('9007199254740993')).toBe(9007199254740993n));
  it('rejects numeric input instead of accepting already-rounded money', () => {
    expect(() => creatorFee(Number('9007199254740993') as never)).toThrow(BadRequestException);
  });

  it('keeps a flagged Offering in draft when publication is requested at creation', async () => {
    h.moderation.offering = 'pending';
    await expect(h.service.createOffering('owner', tutorInput)).resolves.toMatchObject({
      id: 'new-offering', status: 'draft', moderation_status: 'pending',
    });
    expect(h.tx.tutor_offerings.update).not.toHaveBeenCalled();
  });

  it('creates Tutor class with its creator price, not a subject/profile fee', async () => {
    const result = await h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', formats: ['online'], sessionMinutes: 45, schedule, feePerSessionMinor: '9007199254740993' });
    expect(result.feePerSessionMinor).toBe('9007199254740993');
    expect(h.tx.tutor_offerings.create.mock.calls[0][0].data).toMatchObject({ tutor_id: tutor.id, fee_minor: null });
    expect(h.tx.$executeRaw.mock.calls.find(call => call[0].join('').includes('INSERT INTO public.class_listing_prices'))?.slice(1)).toEqual(['new-offering', 9007199254740993n]);
    expect(h.tx.$executeRaw.mock.calls.find(call => call[0].join('').includes('tnm_private.set_offering_schedule'))?.slice(1)).toEqual(['new-offering', JSON.stringify(schedule)]);
    const participantReads = h.tx.$queryRaw.mock.calls.filter(call => /FROM public.users|FROM public.tutor_profiles/.test(call[0].join('')));
    expect(participantReads[0][0].join('')).toContain('FROM public.users');
    expect(participantReads[1][0].join('')).toContain('FROM public.tutor_profiles');
  });
  it('allows different creator tuition for different classes', async () => {
    for (const fee of ['200000', '300000']) await h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', formats: ['online'], sessionMinutes: 45, schedule, feePerSessionMinor: fee });
    expect(h.tx.$executeRaw.mock.calls.filter(call => call[0].join('').includes('INSERT INTO public.class_listing_prices')).map(call => call[2])).toEqual([200000n, 300000n]);
  });
  it('creates Learner class with fixed non-negotiable creator fee', async () => {
    const output = await h.service.createClass('learner', { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', schedule });
    expect(output.moderation_status).toBe('approved');
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('screen_class_post_publication'))).toBe(true);
    expect(h.tx.class_posts.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', budget_mode: 'fixed', budget_min_minor: 220000n,
      budget_max_minor: 220000n, allow_negotiation: false });
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes('INSERT INTO public.class_listing_prices'))).toBe(false);
    expect(h.tx.$executeRaw.mock.calls.find(call => call[0].join('').includes('tnm_private.set_class_post_schedule'))?.slice(1)).toEqual([post.id, JSON.stringify(schedule)]);
  });
  it('requires a concrete level for Learner posts and published offerings while allowing incomplete drafts', async () => {
    await expect(h.service.createClass('learner', { ...learnerInput, educationLevelIds: [] })).rejects.toThrow(BadRequestException);
    await expect(h.service.createOffering('owner', { ...tutorInput, educationLevelIds: [] })).rejects.toThrow(BadRequestException);
    expect(h.tx.class_posts.create).not.toHaveBeenCalled();
    expect(h.tx.tutor_offerings.create).not.toHaveBeenCalled();
    await expect(h.service.createOffering('owner', { ...tutorInput, status: 'draft', educationLevelIds: [] })).resolves.toMatchObject({ status: 'draft' });
  });
  it('requires a complete current occupation before creating an active Offering but keeps draft creation', async () => {
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('tutor_occupation_for_publication')
      ? Promise.resolve([{ ready: false }]) : query(sql, ...values));
    await expect(h.service.createOffering('owner', tutorInput)).rejects.toMatchObject({ response: { code: 'TUTOR_OCCUPATION_REQUIRED' } });
    expect(h.tx.tutor_offerings.create).not.toHaveBeenCalled();
    h.tx.$queryRaw.mockClear();
    await expect(h.service.createOffering('owner', { ...tutorInput, status: 'draft' })).resolves.toMatchObject({ status: 'draft' });
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('tutor_occupation_for_publication'))).toBe(false);
  });
  it('checks occupation at draft publish and preserves the existing active replay', async () => {
    const query = h.tx.$queryRaw.getMockImplementation()!;
    let status = 'draft';
    let ready = false;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => {
      if (sql.join('').includes('FROM public.tutor_offerings')) return Promise.resolve([{ ...offering, status }]);
      if (sql.join('').includes('tutor_occupation_for_publication')) return Promise.resolve([{ ready }]);
      return query(sql, ...values);
    });
    h.tx.tutor_offering_education_levels.findMany.mockResolvedValue([{ education_level_id: 'grade' }]);
    await expect(h.service.publishOffering('owner', offering.id)).rejects.toMatchObject({ response: { code: 'TUTOR_OCCUPATION_REQUIRED' } });
    expect(h.tx.tutor_offerings.update).not.toHaveBeenCalled();
    ready = true;
    h.tx.tutor_offerings.update.mockResolvedValue({ id: offering.id, status: 'active' });
    await expect(h.service.publishOffering('owner', offering.id)).resolves.toMatchObject({ status: 'active' });
    expect(h.tx.tutor_offerings.update).toHaveBeenCalledOnce();
    status = 'active';
    ready = false;
    h.tx.$queryRaw.mockClear();
    await expect(h.service.publishOffering('owner', offering.id)).resolves.toMatchObject({ status: 'active' });
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('tutor_occupation_for_publication'))).toBe(false);
    expect(h.tx.tutor_offerings.update).toHaveBeenCalledOnce();
  });
  it('routes only paused public-text edits and an explicit resubmission through moderation', async () => {
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => {
      const sql = parts.join('');
      if (sql.includes('SELECT id,status,discipline_id')) return [{ ...offering, status: 'paused' }];
      if (sql.includes('edit_paused_offering_public_content')) return [{ result: { id: offering.id, status: 'paused' } }];
      if (sql.includes('resubmit_paused_offering_public_content')) {
        return [{ result: { id: offering.id, status: 'paused', moderation_status: 'pending' } }];
      }
      return query(parts, ...values);
    });

    await expect(h.service.patchOffering('owner', offering.id, { title: 'Corrected', sessionMinutes: 90 })).rejects.toThrow(ConflictException);
    await expect(h.service.patchOffering('owner', offering.id, { title: 'Corrected', description: undefined }))
      .resolves.toMatchObject({ status: 'paused' });
    await expect(h.service.publishOffering('owner', offering.id)).resolves.toMatchObject({ status: 'paused', moderation_status: 'pending' });
    expect(h.tx.tutor_offerings.update).not.toHaveBeenCalled();
  });

  it.each(['unverified', 'verified'] as const)('reads owner Offering occupation without exposing %s identity metadata', async status => {
    const occupation = { kind: 'other', source: 'self_declared', revision: 1, occupationName: 'Thiết kế', workplaceName: 'Kinh doanh tại nhà' };
    const row = {
      ...offering,
      status: 'draft',
      tutor_profiles: { id: tutor.id, users_tutor_profiles_user_idTousers: {
        legal_name: 'Verified legal name', identity_verification_status: status,
      } },
      class_listing_prices: h.price,
    };
    h.accounts.owner.identity_verification_status = status;
    h.tx.tutor_offerings.findFirst.mockResolvedValue(row);
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('tutor_occupation_for_owner')
      ? Promise.resolve([{ occupation }]) : query(sql, ...values));

    const detail = await h.service.offeringDetail('owner', offering.id);
    expect(detail).toMatchObject({ occupation, tutorLegalName: status === 'verified' ? 'Verified legal name' : null });
    expect(detail).not.toHaveProperty('tutor_profiles');
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: offering.id, tutor_profiles: { user_id: 'owner' } },
    }));
  });
  it('does not substitute arts skill levels for academic levels', async () => {
    await expect(h.service.createClass('learner', { ...learnerInput, educationLevelIds: [], skillLevelIds: ['basic'] })).rejects.toThrow(BadRequestException);
    h.tx.disciplines.findFirst.mockResolvedValue({ id: 'discipline', level_scheme: 'skill' });
    await expect(h.service.createClass('learner', { ...learnerInput, educationLevelIds: [], skillLevelIds: ['basic'] })).resolves.toMatchObject({ status: 'open' });
  });
  it.each(['apply', 'request', 'accept'] as const)('blocks a restricted Tutor from new obligations through %s', async action => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue(request as never);
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => {
      if (sql.join('').includes('accept_direct_request_consent')) return Promise.reject({ code: 'TE001' });
      if (sql.join('').includes('tutor_new_class_allowed')) return Promise.resolve([{ allowed: false }]);
      return query(sql, ...values);
    });
    const work = action === 'apply' ? h.service.apply('owner', 'class', { operationId: randomUUID() })
      : action === 'request' ? h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online' })
      : h.service.acceptRequest('owner', 'request', randomUUID());
    await expect(work).rejects.toMatchObject({ response: { code: 'TUTOR_NEW_CLASSES_RESTRICTED' } });
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('rejects overlapping creator schedule and never writes it', async () => {
    await expect(h.service.createClass('learner', { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', schedule: { ...schedule, slots: [...schedule.slots, ...schedule.slots] } })).rejects.toThrow(BadRequestException);
    expect(h.tx.class_posts.create).not.toHaveBeenCalled();
  });
  it('rebuilds a Learner class from weekly proposals at matching after its posting dates have elapsed', async () => {
    vi.setSystemTime(new Date('2031-01-01T00:00:00Z'));
    await h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true });
    const sessions = h.tx.tutoring_requests.create.mock.calls[0][0].data.request_schedule_slots.create;
    expect(sessions).toHaveLength(4);
    expect(sessions.every((session: { starts_at: Date }) => session.starts_at > new Date())).toBe(true);
    expect(h.tx.tutor_availability_slots.findMany).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('refuses unapproved Tutor class creation', async () => {
    h.tx.$queryRaw.mockResolvedValue([{ ...tutor, moderation_status: 'pending' }] as never);
    await expect(h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', formats: ['online'], sessionMinutes: 45, schedule, feePerSessionMinor: '220000' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutor_offerings.create).not.toHaveBeenCalled();
  });
  it('refuses unverified Tutor commercial activity even with an approved profile', async () => {
    h.accounts.owner.identity_verification_status = 'unverified';
    await expect(h.service.apply('owner', 'class', { operationId: randomUUID() })).rejects.toThrow(ForbiddenException);
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
  });
  it('applications take the Learner class price even when an offering is present', async () => {
    await h.service.apply('owner', 'class', { operationId: randomUUID(), offeringId: 'offering' });
    expect(h.tx.class_applications.create.mock.calls[0][0].data).toMatchObject({ tutor_id: tutor.id, proposed_fee_minor: 220000n, currency: 'VND', platform_fee_bps_snapshot: 1000 });
    expect(h.tx.$queryRaw.mock.calls.at(-1)![0].join('')).toContain('WHERE class_post_id');
  });
  it('does not invent missing platform commission configuration', async () => {
    h.tx.platform_settings.findUnique.mockResolvedValue(null as never);
    await expect(h.service.apply('owner', 'class', { operationId: randomUUID() })).rejects.toThrow(ServiceUnavailableException);
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
  });
  it('direct request snapshots the canonical class price', async () => {
    await h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online' });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', tutor_id: tutor.id, fee_per_session_minor: 220000n, currency: 'VND' });
  });
  it('missing canonical price fails closed, without fallback', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (strings, ...values) => strings.join('').includes('class_listing_prices') ? [] : original(strings, ...values));
    await expect(h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });
  it('preliminary consent leaves the request pending, then funding queues the exact committed schedule', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    const result = await h.service.acceptRequest('owner', 'request', randomUUID());
    expect(result.status).toBe('pending');
    const funding = await h.service.fundPendingRequest('learner', 'request', randomUUID());
    expect(funding.scheduling.status).toBe('queued');
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    await finalize(h);
    expect(h.tx.lessons.create.mock.calls[0][0].data).toMatchObject({ fee_per_session_minor: request.fee_per_session_minor,
      currency: request.currency, confirmed_schedule_slot_id: 'confirmed', starts_at: slot.starts_at, ends_at: slot.ends_at });
    expect(h.tx.confirmed_schedule_slots.create.mock.calls[0][0].data).toMatchObject({ source_request_schedule_slot_id: slot.id, session_minutes_snapshot: 45 });
  });
  it('expands offering proposals into exactly four lessons without reading the global pool', async () => {
    await h.service.createRequest('learner', { operationId: randomUUID(), offeringId: offering.id, scheduleSlotIds: [slot.id], format: 'online' });
    const sessions = h.tx.tutoring_requests.create.mock.calls[0][0].data.request_schedule_slots.create;
    expect(sessions).toHaveLength(4);
    expect(sessions.every((session: { starts_at: Date; ends_at: Date }) => session.ends_at.getTime() - session.starts_at.getTime() === 45 * 60000)).toBe(true);
    expect(sessions[0].starts_at.toISOString()).toBe('2030-10-01T10:00:00.000Z');
    expect(h.tx.tutor_availability_slots.findMany).not.toHaveBeenCalled();
  });
  it('rejects proposal ids from another offering', async () => {
    await expect(h.service.createRequest('learner', { operationId: randomUUID(), offeringId: offering.id, scheduleSlotIds: ['foreign'], format: 'online' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });
  it('requires each selected offering to cover all Learner class levels and format', async () => {
    h.tx.class_post_education_levels.findMany.mockResolvedValue([{ education_level_id: 'grade' }]);
    h.tx.tutor_offerings.findFirst.mockResolvedValue(null);
    await expect(h.service.apply('owner', post.id, { operationId: randomUUID(), offeringId: offering.id })).rejects.toThrow(ConflictException);
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledWith({ where: expect.objectContaining({
      id: offering.id, discipline_id: post.discipline_id, tutor_offering_formats: { some: { format: post.format } },
      AND: [{ tutor_offering_education_levels: { some: { education_level_id: 'grade' } } }],
    }), select: { id: true } });
  });
  it('validates expertise without requiring an offering reference or changing the nullable contract', async () => {
    h.tx.class_post_education_levels.findMany.mockResolvedValue([{ education_level_id: 'grade-1' }, { education_level_id: 'grade-2' }]);
    await h.service.apply('owner', post.id, { operationId: randomUUID() });
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledExactlyOnceWith({ where: {
      tutor_id: tutor.id, discipline_id: post.discipline_id, status: 'active',
      tutor_offering_formats: { some: { format: post.format } },
      AND: [
        { tutor_offering_education_levels: { some: { education_level_id: 'grade-1' } } },
        { tutor_offering_education_levels: { some: { education_level_id: 'grade-2' } } },
      ],
    }, select: { id: true } });
    expect(h.tx.class_applications.create.mock.calls[0][0].data.offering_id).toBeUndefined();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it.each(['apply', 'accept-application', 'create-invitation', 'accept-invitation'])(
    '%s cannot bypass expertise by omitting its offering reference', async kind => {
      h.tx.tutor_offerings.findFirst.mockResolvedValue(null);
      h.tx.class_applications.findUniqueOrThrow.mockResolvedValue({ ...application, offering_id: null } as never);
      h.tx.commercial_offers.findFirst.mockResolvedValue({ tutor_user_id: 'owner', class_post_id: post.id } as never);
      h.tx.commercial_offers.findUniqueOrThrow.mockResolvedValue({
        ...await h.tx.commercial_offers.findUniqueOrThrow(), class_post_id: post.id, offering_id: null,
      } as never);
      const action = kind === 'apply'
        ? () => h.service.apply('owner', post.id, { operationId: randomUUID() })
        : kind === 'accept-application'
          ? () => h.service.acceptApplication('learner', post.id, application.id, { operationId: randomUUID(), paymentConsent: true })
          : kind === 'create-invitation'
            ? () => h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: post.format })
            : () => h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true });
      await expect(action()).rejects.toThrow(ConflictException);
      expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledWith({ where: {
        tutor_id: tutor.id, discipline_id: post.discipline_id, status: 'active',
        tutor_offering_formats: { some: { format: post.format } }, AND: [],
      }, select: { id: true } });
      expect(h.tx.class_applications.create).not.toHaveBeenCalled();
      expect(h.tx.class_applications.update).not.toHaveBeenCalled();
      expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
      expect(h.tx.commercial_offers.update).not.toHaveBeenCalled();
      expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
      expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
      expect(h.tx.lessons.create).not.toHaveBeenCalled();
    },
  );

  it('does not fall back to another offering when an explicit reference is incompatible', async () => {
    h.tx.tutor_offerings.findFirst.mockResolvedValueOnce(null);
    await expect(h.service.apply('owner', post.id, { operationId: randomUUID(), offeringId: 'foreign-or-incompatible' }))
      .rejects.toThrow(ConflictException);
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({ id: 'foreign-or-incompatible', tutor_id: tutor.id, status: 'active', discipline_id: post.discipline_id }),
      select: { id: true },
    });
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
  });

  it('rechecks current matching expertise at acceptance while preserving a legacy null application reference', async () => {
    h.tx.class_applications.findUniqueOrThrow.mockResolvedValue({ ...application, offering_id: null } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({
      ...request, source_type: 'class_application', class_post_id: post.id, offering_id: null,
    } as never);
    await h.service.acceptApplication('learner', post.id, application.id, { operationId: randomUUID(), paymentConsent: true });
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledOnce();
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ offering_id: null, discipline_id: post.discipline_id });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('rechecks current matching expertise at acceptance while preserving a null class invitation reference', async () => {
    h.tx.commercial_offers.findFirst.mockResolvedValue({ tutor_user_id: 'owner', class_post_id: post.id } as never);
    h.tx.commercial_offers.findUniqueOrThrow.mockResolvedValue({
      ...await h.tx.commercial_offers.findUniqueOrThrow(), class_post_id: post.id, offering_id: null,
    } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({
      ...request, source_type: 'chat_offer', class_post_id: post.id, offering_id: null,
    } as never);
    await h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true });
    expect(h.tx.tutor_offerings.findFirst).toHaveBeenCalledOnce();
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ offering_id: null, class_post_id: post.id });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('refuses a mismatched request snapshot before booking', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, fee_per_session_minor: 1n });
    await expect(h.service.fundPendingRequest('learner', 'request', randomUUID())).rejects.toThrow(ConflictException);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('rejects acceptance by a different tutor', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: 'other', learner_id: 'learner', source_type: 'direct' } as never);
    await expect(h.service.acceptRequest('owner', 'request', randomUUID())).rejects.toThrow(NotFoundException);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
  });
  it('preserves the legacy accepted readback from the consent RPC without creating another lesson', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('accept_direct_request_consent')
      ? Promise.resolve([{ result: { status: 'accepted', feePerSessionMinor: '220000' } }]) : query(sql, ...values));
    expect(await h.service.acceptRequest('owner', 'request', randomUUID())).toMatchObject({ feePerSessionMinor: '220000', status: 'accepted' });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('refuses mismatched application price before selecting Tutor', async () => {
    h.tx.class_applications.findUniqueOrThrow.mockResolvedValue({ ...application, proposed_fee_minor: 1n });
    await expect(h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true })).rejects.toThrow(ConflictException);
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
  });
  it('does not allow another Learner to accept the class application', async () => {
    await expect(h.service.acceptApplication('intruder', 'class', 'application', { operationId: randomUUID(), paymentConsent: true })).rejects.toThrow(NotFoundException);
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
  });
  it('locks the selected application against a second Learner choice before BIND', async () => {
    const otherTutor = { ...tutor, id: 'other-tutor', user_id: 'other-owner' };
    const otherApplication = { ...application, id: 'other-application', tutor_id: otherTutor.id };
    h.accounts[otherTutor.user_id] = { role: 'tutor', status: 'active', identity_verification_status: 'verified' };
    const apps = new Map([[application.id, application], [otherApplication.id, otherApplication]]);
    h.tx.class_applications.findFirst.mockImplementation(async ({ where }) => ({ tutor_id: apps.get(where.id)!.tutor_id }));
    h.tx.class_applications.findUniqueOrThrow.mockImplementation(async ({ where }) => apps.get(where.id)!);
    h.tx.tutor_profiles.findUnique.mockImplementation(async ({ where }) => where.id === otherTutor.id ? otherTutor : tutor);
    const query = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) =>
      sql.join('').includes('FROM public.tutor_profiles') && values[0] === otherTutor.id
        ? Promise.resolve([otherTutor]) : query(sql, ...values));
    let selection: string | null = null;
    h.tx.class_posts.findUniqueOrThrow.mockImplementation(async () => ({ ...post, selected_application_id: selection }));
    h.tx.class_posts.update.mockImplementation(async ({ data }) => {
      selection = data.selected_application_id;
      return { ...post, selected_application_id: selection };
    });
    const choose = (applicationId: string) => h.service.acceptApplication(post.learner_id, post.id, applicationId,
      { operationId: randomUUID(), paymentConsent: true });

    await expect(choose(application.id)).resolves.toMatchObject({ requestId: request.id, status: 'queued' });
    await expect(choose(otherApplication.id)).rejects.toThrow('Class/application cannot be accepted');
    expect(selection).toBe(application.id);
    expect(h.tx.$queryRaw.mock.calls.filter(([sql]) => /FROM public\.class_posts[\s\S]+FOR UPDATE/.test(sql.join('')))).toHaveLength(2);
    expect(h.tx.class_applications.update).toHaveBeenCalledExactlyOnceWith({ where: { id: application.id }, data: { status: 'selected', selected_at: expect.any(Date) } });
    expect(h.tx.tutoring_requests.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: expect.objectContaining({ class_application_id: application.id }) }));
    expect(h.tx.$queryRaw.mock.calls.filter(([sql]) => sql.join('').includes('reserve_request_tuition'))).toHaveLength(1);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('accepts class application with fixed Learner price into Request and Lesson', async () => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: 'class_application', class_post_id: 'class' });
    await h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ class_application_id: 'application', fee_per_session_minor: 220000n });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('commercial invitation takes class price, not a Tutor counteroffer', async () => {
    await h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', offeringId: 'offering', format: 'online' });
    expect(h.tx.commercial_offers.create.mock.calls[0][0].data).toMatchObject({ learner_user_id: 'learner', tutor_user_id: 'owner', class_post_id: 'class', fee_per_session_minor: 220000n });
  });
  it('commercial invitation cannot replace a Learner class schedule', async () => {
    await expect(h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online', scheduleSlotIds: ['slot'] })).rejects.toThrow(BadRequestException);
    expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
  });
  it('commercial offer accept rejects a mismatched stored fee', async () => {
    h.tx.commercial_offers.findUniqueOrThrow.mockResolvedValue({ ...await h.tx.commercial_offers.findUniqueOrThrow(), fee_per_session_minor: 1n });
    await expect(h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true })).rejects.toThrow(ConflictException);
    expect(h.tx.commercial_offers.update).not.toHaveBeenCalled();
  });
  it('rejects a closed conversation after participant locks without creating an invitation', async () => {
    const message = await h.tx.messages.findFirst();
    h.tx.messages.findFirst.mockImplementation(async () => ({ ...message, conversations: { ...message.conversations, closed_at: new Date() } }));
    await expect(h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online' })).rejects.toThrow(ConflictException);
    expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('FROM public.conversations'))).toBe(true);
  });
  it('rejects group conversation sources instead of creating a fixed invitation for an ambiguous pair', async () => {
    const message = await h.tx.messages.findFirst();
    h.tx.messages.findFirst.mockImplementation(async () => ({ ...message, conversations: { ...message.conversations, conversation_participants: [...message.conversations.conversation_participants, { user_id: 'third', users: { role: 'tutor' } }] } }));
    await expect(h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online' })).rejects.toThrow(NotFoundException);
    expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
  });
  it('commercial acceptance snapshots the fixed class fee', async () => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: 'chat_offer' });
    await h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ commercial_offer_id: 'offer', fee_per_session_minor: 220000n });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it.each(['23505', '23P01', '40001', '40P01'])('maps concurrent write failure %s to safe conflict', async (code) => {
    h.db.$transaction.mockRejectedValue({ code: 'P2010', meta: { code }, message: 'private SQL' });
    await expect(h.service.apply('owner', 'class', { operationId: randomUUID() })).rejects.toThrow(ConflictException);
  });
  it.each(['23514','23505','40P01'])('maps Prisma 7 adapter SQLSTATE %s without leaking database details',async code=>{
    h.db.$transaction.mockRejectedValue({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:code,originalMessage:'private SQL'}}}});
    await expect(h.service.apply('owner','class',{operationId:randomUUID()})).rejects.toThrow(ConflictException);
    try{await h.service.apply('owner','class',{operationId:randomUUID()});}catch(error){expect(String(error)).not.toContain('private SQL');}
  });
});


const learnerInput = { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
  feePerSessionMinor: '220000', schedule };
const tutorInput = { operationId: randomUUID(), disciplineId: 'discipline', educationLevelIds: ['grade'], title: 'Class', formats: ['online'], sessionMinutes: 45, schedule, feePerSessionMinor: '220000' };
const protectedCalls = [
  { name: 'Learner class', actor: 'learner', counterparty: null, run: (h: ReturnType<typeof harness>) => h.service.createClass('learner', learnerInput) },
  { name: 'Tutor class', actor: 'owner', counterparty: null, run: (h: ReturnType<typeof harness>) => h.service.createOffering('owner', tutorInput) },
  { name: 'application', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => h.service.apply('owner', 'class', { operationId: randomUUID() }) },
  { name: 'request', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online' }) },
  { name: 'application acceptance', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true }) },
  { name: 'request acceptance', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    return h.service.acceptRequest('owner', 'request', randomUUID());
  } },
  { name: 'invitation', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online' }) },
  { name: 'invitation acceptance', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true }) },
];

describe('Classes Phase 2 transaction authorization', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-10-01T00:00:00Z')); h = harness(); });
  afterEach(() => vi.useRealTimers());

  function expectNoRelationshipWrites() {
    for (const model of [h.tx.class_posts, h.tx.tutor_offerings, h.tx.class_applications, h.tx.tutoring_requests,
      h.tx.commercial_offers, h.tx.confirmed_schedule_slots, h.tx.lessons]) expect(model.create).not.toHaveBeenCalled();
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.commercial_offers.update).not.toHaveBeenCalled();
  }

  it.each(protectedCalls)('$name rechecks every nonverified actor under transaction lock', async (item) => {
    for (const state of ['unverified', 'pending', 'rejected']) {
      h.accounts[item.actor].identity_verification_status = state;
      await expect(item.run(h)).rejects.toMatchObject({ response: { code: 'IDENTITY_VERIFICATION_REQUIRED' } });
      expectNoRelationshipWrites();
    }
  });

  it.each(protectedCalls.filter(item => item.counterparty))('$name rejects a nonverified counterparty before creating the relationship', async (item) => {
    for (const state of ['unverified', 'pending', 'rejected']) {
      h.accounts[item.counterparty!].identity_verification_status = state;
      await expect(item.run(h)).rejects.toMatchObject({ response: { code: 'IDENTITY_VERIFICATION_REQUIRED' } });
      expectNoRelationshipWrites();
    }
  });

  it.each(protectedCalls)('$name rejects a changed actor role and inactive account at commit boundary', async (item) => {
    const account = h.accounts[item.actor];
    const role = account.role;
    account.role = 'admin';
    await expect(item.run(h)).rejects.toThrow(ForbiddenException);
    account.role = role;
    account.status = 'suspended';
    await expect(item.run(h)).rejects.toThrow(ForbiddenException);
    expectNoRelationshipWrites();
  });

  it('locks both application participants before Tutor and class rows, in deterministic order', async () => {
    await h.service.apply('owner', 'class', { operationId: randomUUID() });
    const calls = h.tx.$queryRaw.mock.calls;
    expect(calls.filter(call => call[0].join('').includes('FROM public.users')).map(call => call[1])).toEqual(['learner', 'owner']);
    expect(calls.filter(call => call[0].join('').includes('FOR UPDATE')).slice(0, 4).map(call => call[0].join(''))).toEqual([
      expect.stringContaining('FROM public.users'), expect.stringContaining('FROM public.users'),
      expect.stringContaining('FROM public.tutor_profiles'), expect.stringContaining('FROM public.class_posts'),
    ]);
  });

  it('orders actual canonical UUID participant locks consistently', async () => {
    const learnerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const tutorUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    h.accounts[learnerId] = { role: 'learner', status: 'active', identity_verification_status: 'verified' };
    h.accounts[tutorUserId] = { role: 'tutor', status: 'active', identity_verification_status: 'verified' };
    h.tx.tutor_profiles.findUnique.mockResolvedValue({ ...tutor, user_id: tutorUserId });
    h.tx.class_posts.findFirst.mockResolvedValue({ learner_id: learnerId });
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => parts.join('').includes('FROM public.tutor_profiles')
      ? [{ ...tutor, user_id: tutorUserId }] : original(parts, ...values));
    await h.service.apply(tutorUserId, 'class', { operationId: randomUUID() });
    expect(h.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('FROM public.users')).map(call => call[1]))
      .toEqual([tutorUserId, learnerId]);
  });

  it('does not apply to a missing class', async () => {
    h.tx.class_posts.findFirst.mockResolvedValue(null as never);
    await expect(h.service.apply('owner', 'missing', { operationId: randomUUID() })).rejects.toThrow(NotFoundException);
    expectNoRelationshipWrites();
  });

  it('does not create a class using another account address', async () => {
    await expect(h.service.createClass('learner', { ...learnerInput, format: 'in_person', addressId: 'foreign' })).rejects.toThrow(NotFoundException);
    expectNoRelationshipWrites();
  });

  it('does not accept an invitation for another learner', async () => {
    h.tx.commercial_offers.findFirst.mockResolvedValue(null as never);
    await expect(h.service.acceptOffer('intruder', 'offer', { operationId: randomUUID(), paymentConsent: true })).rejects.toThrow(NotFoundException);
    expectNoRelationshipWrites();
  });

  it.each(['application', 'invitation'])('replays accepted %s without duplicate Request or Lesson', async (kind) => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, status: 'accepted' } as never);
    const result = kind === 'application' ? await h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true }) : await h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true });
    expect(result).toMatchObject({ id: request.id, status: 'accepted', feePerSessionMinor: '220000' });
    expectNoRelationshipWrites();
  });
});


// Test-only serialized transaction/receipt adapter; this is not PostgreSQL locking proof.
function receiptHarness() {
  const h = harness();
  const receipts = new Map<string, { operation_kind: string; payload_hash: string; response: unknown }>();
  let staged = new Map(receipts);
  let queue = Promise.resolve();
  const originalRead = h.tx.$queryRaw.getMockImplementation()!;
  h.tx.$queryRaw.mockImplementation(async (parts, ...values) => {
    if (parts.join('').includes('FROM public.core_api_mutation_receipts')) {
      const receipt = staged.get(String(values[0]) + ':' + String(values[1]));
      return receipt ? [receipt] : [];
    }
    return originalRead(parts, ...values);
  });
  h.tx.$executeRaw.mockImplementation(async (parts: TemplateStringsArray, ...values: unknown[]) => {
    if (parts.join('').includes('INSERT INTO public.core_api_mutation_receipts')) {
      staged.set(String(values[0]) + ':' + String(values[1]), {
        operation_kind: String(values[2]), payload_hash: String(values[3]), response: JSON.parse(String(values[4])),
      });
    }
    return 1;
  });
  h.db.$transaction.mockImplementation((work: (tx: unknown) => unknown) => {
    const operation = queue.then(async () => {
      staged = new Map(receipts);
      const result = await work(h.tx);
      receipts.clear();
      for (const [key, value] of staged) receipts.set(key, value);
      return result;
    });
    queue = operation.then(() => undefined, () => undefined);
    return operation;
  });
  return { ...h, receipts };
}

const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const creationCases = [
  { name: 'class_application', actor: 'owner', model: 'class_applications', input: {}, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.apply('owner', 'class', { operationId, ...extra }) },
  { name: 'learner_class', actor: 'learner', model: 'class_posts', input: learnerInput, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.createClass('learner', { ...learnerInput, operationId, ...extra }) },
  { name: 'tutor_class', actor: 'owner', model: 'tutor_offerings', input: tutorInput, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.createOffering('owner', { ...tutorInput, operationId, ...extra }) },
  { name: 'direct_request', actor: 'learner', model: 'tutoring_requests', input: { offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online' }, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.createRequest('learner', { offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online', operationId, ...extra }) },
  { name: 'class_offer', actor: 'owner', model: 'commercial_offers', input: { sourceMessageId: 'message', format: 'online' }, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.createOffer('owner', { sourceMessageId: 'message', format: 'online', operationId, ...extra }) },
] as const;

describe('Classes Phase 2 creation receipts (mock transaction adapter)', () => {
  let h: ReturnType<typeof receiptHarness>;
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-10-01T00:00:00Z')); h = receiptHarness(); });
  afterEach(() => vi.useRealTimers());

  it.each(creationCases)('$name replays the original decimal-string response without a second creation', async (item) => {
    const first = await item.run(h);
    expect(await item.run(h)).toEqual(first);
    expect(h.tx[item.model].create).toHaveBeenCalledTimes(1);
    expect(h.receipts.size).toBe(1);
    expect([...h.receipts.values()][0].operation_kind).toBe(item.name);
    expect([...h.receipts.values()][0].payload_hash).toMatch(/^[a-f0-9]{64}$/);
    expect([...h.receipts.values()][0].response).toMatchObject({ feePerSessionMinor: '220000', currency: 'VND' });
  });

  it.each(creationCases)('$name serializes concurrent retries in the mock adapter', async (item) => {
    const responses = await Promise.all([item.run(h), item.run(h), item.run(h)]);
    expect(responses[1]).toEqual(responses[0]); expect(responses[2]).toEqual(responses[0]);
    expect(h.tx[item.model].create).toHaveBeenCalledTimes(1);
    expect(h.receipts.size).toBe(1);
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('pg_advisory_xact_lock'))).toBe(true);
  });

  it('rejects changed payload and cross-operation reuse without extra writes', async () => {
    await h.service.createClass('learner', { ...learnerInput, operationId });
    await expect(h.service.createClass('learner', { ...learnerInput, title: 'Changed', operationId })).rejects.toThrow(ConflictException);
    await expect(h.service.createRequest('learner', { offeringId: 'offering', scheduleSlotIds: ['slot'], format: 'online', operationId })).rejects.toThrow(ConflictException);
    expect(h.tx.class_posts.create).toHaveBeenCalledTimes(1);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });

  it('canonicalizes nested key order and operation UUID case', async () => {
    const first = await h.service.createClass('learner', { ...learnerInput, operationId });
    const reordered = { slots: schedule.slots.map(slot => ({ startsAt: slot.startsAt, weekday: slot.weekday })), timezone: schedule.timezone };
    expect(await h.service.createClass('learner', { ...learnerInput, schedule: reordered, operationId: operationId.toUpperCase() })).toEqual(first);
    expect(h.tx.class_posts.create).toHaveBeenCalledTimes(1);
    const lockKeys = h.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('pg_advisory_xact_lock')).map(call => call[1]);
    expect(lockKeys).toEqual(['core_api_mutation:learner:' + operationId, 'core_api_mutation:learner:' + operationId]);
  });

  it('preserves the original receipt even after Learner session times have elapsed', async () => {
    const first = await h.service.createClass('learner', { ...learnerInput, operationId });
    vi.setSystemTime(new Date('2030-11-01T00:00:00Z'));
    expect(await h.service.createClass('learner', { ...learnerInput, operationId })).toEqual(first);
    expect(h.tx.class_posts.create).toHaveBeenCalledTimes(1);
  });

  it.each(creationCases)('$name rechecks KYC, role and activity before replaying a receipt', async (item) => {
    await item.run(h);
    for (const status of ['unverified', 'pending', 'rejected']) {
      h.accounts[item.actor].identity_verification_status = status;
      await expect(item.run(h)).rejects.toMatchObject({ response: { code: 'IDENTITY_VERIFICATION_REQUIRED' } });
    }
    h.accounts[item.actor].identity_verification_status = 'verified';
    const role = h.accounts[item.actor].role;
    h.accounts[item.actor].role = 'admin';
    await expect(item.run(h)).rejects.toThrow(ForbiddenException);
    h.accounts[item.actor].role = role; h.accounts[item.actor].status = 'suspended';
    await expect(item.run(h)).rejects.toThrow(ForbiddenException);
    expect(h.tx[item.model].create).toHaveBeenCalledTimes(1);
  });

  it('does not publish a receipt when transaction work fails, and allows a later retry', async () => {
    h.tx.class_posts.create.mockRejectedValueOnce(new ConflictException('Synthetic failure'));
    await expect(h.service.createClass('learner', { ...learnerInput, operationId })).rejects.toThrow(ConflictException);
    expect(h.receipts.size).toBe(0);
    expect(await h.service.createClass('learner', { ...learnerInput, operationId })).toMatchObject({ id: 'class' });
    expect(h.receipts.size).toBe(1);
  });

  it.each(['TE006', 'TE007', 'TE008'])('preserves education gate %s for the public error filter', async (code) => {
    const constraint = { meta: { driverAdapterError: { cause: { originalCode: code } } } };
    h.tx.class_posts.create.mockRejectedValueOnce(constraint);
    await expect(h.service.createClass('learner', { ...learnerInput, operationId })).rejects.toBe(constraint);
    expect(h.receipts.size).toBe(0);
  });

  it('discards a staged receipt when receipt insertion fails in the mock adapter', async () => {
    const original = h.tx.$executeRaw.getMockImplementation()!;
    h.tx.$executeRaw.mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('Synthetic receipt failure');
    });
    await expect(h.service.createClass('learner', { ...learnerInput, operationId })).rejects.toThrow(ServiceUnavailableException);
    expect(h.receipts.size).toBe(0);
    expect(await h.service.createClass('learner', { ...learnerInput, operationId })).toMatchObject({ id: 'class' });
    expect(h.receipts.size).toBe(1);
  });

  it('application receipt includes the class path in its hash', async () => {
    await h.service.apply('owner', 'class', { operationId });
    await expect(h.service.apply('owner', 'different-class', { operationId })).rejects.toThrow(ConflictException);
    expect(h.tx.class_applications.create).toHaveBeenCalledTimes(1);
  });

  it.each(creationCases)('$name rejects missing/null/invalid operationId before opening a transaction', async (item) => {
    for (const key of [undefined, null, '', 'bad-id', 1]) {
      await expect(item.run(h, { operationId: key })).rejects.toThrow(BadRequestException);
      expect(h.db.$transaction).not.toHaveBeenCalled();
      expect(h.tx.$queryRaw).not.toHaveBeenCalled();
    }
  });});

describe('unconfirmed relationship terminal actions', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => {
    h = harness();
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
  });

  it.each(['learner', 'tutor'] as const)('only %s participant can cancel/reject a pending direct request without changing prices or lessons', async role => {
    const actor = role === 'learner' ? 'learner' : 'owner';
    const status = role === 'learner' ? 'cancelled' : 'rejected';
    expect(await h.service.terminateRequest(actor, role, 'request')).toMatchObject({ status, feePerSessionMinor: '220000' });
    expect(h.tx.tutoring_requests.update).toHaveBeenCalledWith({ where: { id: 'request' }, data: { status, [role === 'learner' ? 'cancelled_at' : 'rejected_at']: expect.any(Date) } });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
  });

  it('locks both accounts in UUID order but permits withdrawal when counterpart is suspended or unverified', async () => {
    h.accounts.owner.status = 'suspended'; h.accounts.owner.identity_verification_status = 'rejected';
    await h.service.terminateRequest('learner', 'learner', 'request');
    const users = h.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('FROM public.users'));
    expect(users.map(call => call[1])).toEqual(['learner', 'owner']);
  });

  it.each(['accepted', 'rejected'])('learner cannot cancel request status %s', async status => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, status });
    await expect(h.service.terminateRequest('learner', 'learner', 'request')).rejects.toThrow(ConflictException);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it('replays cancellation without another update but rechecks actor authority', async () => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, status: 'cancelled' });
    expect(await h.service.terminateRequest('learner', 'learner', 'request')).toMatchObject({ status: 'cancelled' });
    h.accounts.learner.status = 'suspended';
    await expect(h.service.terminateRequest('learner', 'learner', 'request')).rejects.toThrow(ForbiddenException);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it.each(['learner','tutor'] as const)('acknowledges an already closed schedule-conflict request for its %s without another refund',async role=>{
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({...request,status:'schedule_conflict'});
    expect(await h.service.terminateRequest(role==='learner'?'learner':'owner',role,'request')).toMatchObject({status:'schedule_conflict'});
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.$queryRaw.mock.calls.some(([parts])=>parts.join('').includes('reserve_request_tuition'))).toBe(false);
  });

  it.each(['learner', 'tutor'] as const)('hides another %s participant request', async role => {
    await expect(h.service.terminateRequest('intruder', role, 'request')).rejects.toThrow(NotFoundException);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it('does not cancel legacy class-backed requests through direct route', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, source_type: 'class_application' } as never);
    await expect(h.service.terminateRequest('learner', 'learner', 'request')).rejects.toThrow(NotFoundException);
  });

  it.each(['learner', 'tutor'] as const)('only %s participant can reject/withdraw submitted application', async role => {
    const actor = role === 'learner' ? 'learner' : 'owner';
    await h.service.terminateApplication(actor, role, 'class', 'application');
    expect(h.tx.class_applications.update).toHaveBeenCalledWith({ where: { id: 'application' }, data: {
      status: role === 'learner' ? 'rejected' : 'withdrawn', ...(role === 'tutor' ? { withdrawn_at: expect.any(Date) } : {}),
    }, select: { id: true, status: true } });
  });

  it('cannot withdraw selected application or touch another participant application', async () => {
    h.tx.class_applications.findUniqueOrThrow.mockResolvedValue({ ...application, status: 'selected' });
    await expect(h.service.terminateApplication('owner', 'tutor', 'class', 'application')).rejects.toThrow(ConflictException);
    await expect(h.service.terminateApplication('intruder', 'tutor', 'class', 'application')).rejects.toThrow(NotFoundException);
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
  });

  it('delegates owned text revision and preserves class errors without updating price or schedule', async () => {
    const query = h.tx.$queryRaw.getMockImplementation()!;
    let decision: object = { error: 'conflict' };
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('edit_owned_class_post_text')
      ? Promise.resolve([{ result: decision }]) : query(sql, ...values));
    await expect(h.service.editClassText('learner', 'class', { title: 'New title' })).rejects.toThrow(ConflictException);
    decision = { error: 'not_found' };
    await expect(h.service.editClassText('learner', 'class', { title: 'New title' })).rejects.toThrow(NotFoundException);
    decision = { id: post.id, title: 'New title', learning_goal: post.learning_goal, status: 'open', moderation_status: 'pending' };
    await expect(h.service.editClassText('learner', 'class', { title: 'New title' })).resolves.toEqual(decision);
    expect(h.tx.$queryRaw.mock.calls.findLast(call => call[0].join('').includes('edit_owned_class_post_text'))?.slice(1))
      .toEqual(['learner', 'class', 'New title', null]);
    expect(h.tx.class_posts.update).not.toHaveBeenCalled();
  });

  it('archive is owned, soft, replay-safe and leaves accepted relationships unchanged', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('FROM public.tutor_offerings')
      ? Promise.resolve([{ id: 'offering', status: 'active' }]) : original(sql, ...values));
    await h.service.archiveOffering('owner', 'offering');
    expect(h.tx.tutor_offerings.update).toHaveBeenCalledWith({ where: { id: 'offering' }, data: { status: 'archived' }, select: { id: true, status: true } });
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    h.tx.$queryRaw.mockImplementation((sql, ...values) => sql.join('').includes('FROM public.tutor_offerings')
      ? Promise.resolve([]) : original(sql, ...values));
    await expect(h.service.archiveOffering('owner', 'foreign')).rejects.toThrow(NotFoundException);
  });
});

describe('request tuition reservation before matching', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2030-10-01T00:00:00Z')); h = harness(); });
  afterEach(() => vi.useRealTimers());

  function fundingCalls(name: string) {
    return h.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('tnm_private.' + name + '('));
  }
  function fundingOrder(name: string) {
    const index = h.tx.$queryRaw.mock.calls.findIndex(call => call[0].join('').includes('tnm_private.' + name + '('));
    expect(index).toBeGreaterThanOrEqual(0);
    return h.tx.$queryRaw.mock.invocationCallOrder[index];
  }
  function failFunding(name: string, code = '23514') {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => {
      if (parts.join('').includes('tnm_private.' + name + '(')) throw { code, message: 'private wallet details' };
      return original(parts, ...values);
    });
  }
  function fundRequest(operationId = randomUUID()) {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    return h.service.fundPendingRequest('learner', 'request', operationId);
  }
  function directAcceptance() {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    return h.service.acceptRequest('owner', 'request', randomUUID());
  }

  it.each(['application', 'offer'])('refuses %s acceptance without explicit payment consent before opening a transaction', async kind => {
    for (const consent of [undefined, { operationId: randomUUID() }, { operationId: randomUUID(), paymentConsent: false }]) {
      await expect(kind === 'application'
        ? h.service.acceptApplication('learner', 'class', 'application', consent as never)
        : h.service.acceptOffer('learner', 'offer', consent as never)).rejects.toThrow(BadRequestException);
    }
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });

  it('validates consent and UUID strictly without accepting client tuition', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    for (const body of [{}, { operationId }, { operationId, paymentConsent: 'true' },
      { operationId, paymentConsent: true, amountMinor: '1' }, { operationId: 'bad', paymentConsent: true }]) {
      await expect(pipe.transform(body, { type: 'body', metatype: LearnerFundingConsentDto })).rejects.toThrow(BadRequestException);
    }
    expect(await pipe.transform({ operationId, paymentConsent: true }, { type: 'body', metatype: LearnerFundingConsentDto }))
      .toMatchObject({ operationId, paymentConsent: true });
  });

  it.each(['application', 'offer'])('receipts keep %s acceptance retries from reserving twice and reject changed resources', async kind => {
    const r = receiptHarness();
    const consent = { operationId, paymentConsent: true as const };
    const run = (id: string) => kind === 'application'
      ? r.service.acceptApplication('learner', 'class', id, consent)
      : r.service.acceptOffer('learner', id, consent);
    const first = await run(kind);
    expect(await run(kind)).toEqual(first);
    await expect(run('other')).rejects.toThrow(ConflictException);
    expect(r.tx.tutoring_requests.create).toHaveBeenCalledOnce();
    expect(r.tx.lessons.create).not.toHaveBeenCalled();
    expect(r.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('tnm_private.reserve_request_tuition('))).toHaveLength(1);
    r.accounts.learner.status = 'suspended';
    await expect(run(kind)).rejects.toThrow(ForbiddenException);
  });

  it.each(['application', 'offer'])('does not publish a %s acceptance receipt when reservation fails', async kind => {
    const r = receiptHarness();
    const original = r.tx.$queryRaw.getMockImplementation()!;
    let fail = true;
    r.tx.$queryRaw.mockImplementation(async (parts, ...values) => {
      if (fail && parts.join('').includes('tnm_private.reserve_request_tuition(')) throw { code: 'TF005' };
      return original(parts, ...values);
    });
    const consent = { operationId, paymentConsent: true as const };
    const run = () => kind === 'application'
      ? r.service.acceptApplication('learner', 'class', 'application', consent)
      : r.service.acceptOffer('learner', 'offer', consent);
    await expect(run()).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_BALANCE' } });
    expect(r.receipts.size).toBe(0);
    expect(r.tx.lessons.create).not.toHaveBeenCalled();
    fail = false;
    const first = await run();
    expect(await run()).toEqual(first);
    expect(r.receipts.size).toBe(1);
    expect(r.tx.lessons.create).not.toHaveBeenCalled();
    // The adapter stages receipts only; database tests must verify all business-write rollback.
  });

  it('creates the complete direct request as unpaid pending without any wallet debit or lessons', async () => {
    const later = { ...slot, id: 'slot-2', starts_at: new Date('2030-10-16T10:00:00Z'), ends_at: new Date('2030-10-16T10:45:00Z') };
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([slot, later]);
    await h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering',
      scheduleSlotIds: [slot.id, later.id], format: 'online' });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data.request_schedule_slots.create).toHaveLength(8);
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes("set_config('tnm.actor_user_id'") && call[1] === 'learner')).toBe(true);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
  });

  it.each(['23514', '42883'])('fails closed if reservation is underfunded or unavailable (%s)', async code => {
    failFunding('reserve_request_tuition', code);
    await expect(fundRequest()).rejects.toThrow(code === '23514' ? ConflictException : ServiceUnavailableException);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });


  it.each([
    ['TF005', 'INSUFFICIENT_BALANCE'],
    ['TF004', 'TUITION_NOT_FUNDED'],
    ['TF008', 'PRE_MATCH_FUNDING_REQUIRED'],
    ['TF009', 'FUNDING_EXPIRED'],
    ['TF010', 'INVALID_REQUEST_STATE'],
    ['TS007', 'TUTOR_CONSENT_REQUIRED'],
  ])('maps funding SQLSTATE %s to safe actionable code %s', async (sqlState, responseCode) => {
    failFunding('reserve_request_tuition', sqlState);
    await expect(fundRequest()).rejects.toMatchObject({
        status: 409, response: { code: responseCode },
      });
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });


  it('queues only after Learner funding and returns the full reserve without matching', async () => {
    const result = await fundRequest();
    expect(result).toEqual({ requestId: 'request', fundingStatus: 'reserved', amountMinor: '220000',
      currency: 'VND', sessionCount: 1, expiresAt: '2030-10-15T10:00:00.000Z',
      scheduling: { requestId: 'request', batchId: 'batch', status: 'queued' } });
    expect(fundingCalls('reserve_request_tuition').map(call => call.slice(1))).toEqual([['request']]);
    const enqueue = h.tx.$queryRaw.mock.calls.findIndex(call => call[0].join('').includes('enqueue_scheduling_candidate'));
    expect(h.tx.$queryRaw.mock.calls[enqueue].slice(1, 3)).toEqual(['learner', 'request']);
    expect(fundingOrder('reserve_request_tuition')).toBeLessThan(h.tx.$queryRaw.mock.invocationCallOrder[enqueue]);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('funds an accepted renewal proposal via its pending request without a listing price lookup', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, source_type: 'renewal' } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: 'renewal', offering_id: null });
    expect(await fundRequest()).toMatchObject({ fundingStatus: 'reserved', scheduling: { status: 'queued' } });
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(1);
    expect(fundingCalls('assert_request_tuition_reserved')).toHaveLength(1);
    expect(h.tx.$queryRaw.mock.calls.some(call => call[0].join('').includes('FROM public.class_listing_prices'))).toBe(false);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it.each([['TF001',400,'INVALID_FINANCIAL_INPUT'],['TF002',403,'FINANCIAL_ELIGIBILITY_REQUIRED'],['TF003',404,'NOT_FOUND']])('preserves validation and ownership HTTP status for SQL %s',async(sqlState,status,code)=>{
    failFunding('reserve_request_tuition',String(sqlState));
    const failure=await fundRequest().catch(error=>error);
    expect(failure.getStatus()).toBe(status);
    if(code!=='NOT_FOUND')expect(failure.getResponse()).toMatchObject({code});
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('hides another Learner request and rejects unsupported or nonpending funding without a debit', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    await expect(h.service.fundPendingRequest('intruder', 'request', randomUUID())).rejects.toThrow(NotFoundException);
    for (const change of [{ status: 'accepted' }, { source_type: 'class_application' }]) {
      h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, ...change });
      await expect(fundRequest()).rejects.toThrow(change.status ? ConflictException : NotFoundException);
    }
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
  });

  it('funding rejects a Tutor or nonverified Learner before reserving', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    await expect(h.service.fundPendingRequest('owner', 'request', randomUUID())).rejects.toThrow(NotFoundException);
    h.accounts.learner.identity_verification_status = 'pending';
    await expect(fundRequest()).rejects.toMatchObject({ response: { code: 'IDENTITY_VERIFICATION_REQUIRED' } });
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
  });


  it('fresh funding locks canonical participant UUIDs in order before reserving', async () => {
    const learnerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const tutorUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    h.accounts[learnerId] = { role: 'learner', status: 'active', identity_verification_status: 'verified' };
    h.accounts[tutorUserId] = { role: 'tutor', status: 'active', identity_verification_status: 'verified' };
    h.tx.tutor_profiles.findUnique.mockResolvedValue({ ...tutor, user_id: tutorUserId });
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, learner_id: learnerId } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, learner_id: learnerId });
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => parts.join('').includes('FROM public.tutor_profiles')
      ? [{ ...tutor, user_id: tutorUserId }] : original(parts, ...values));
    await h.service.fundPendingRequest(learnerId, 'request', randomUUID());
    expect(h.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('FROM public.users')).map(call => call[1]))
      .toEqual([tutorUserId, learnerId]);
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(1);
  });

  it('preserves the server-derived multi-session BIGINT total without rounding or accepting client tuition', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => parts.join('').includes('tnm_private.reserve_request_tuition(')
      ? [{ result: { requestId: 'request', fundingStatus: 'reserved', amountMinor: '18014398509481986',
        currency: 'VND', sessionCount: 2, expiresAt: '2030-10-15T10:00:00.000Z' } }]
      : original(parts, ...values));
    expect(await fundRequest()).toMatchObject({ amountMinor: '18014398509481986', sessionCount: 2 });
    expect(fundingCalls('reserve_request_tuition')[0].slice(1)).toEqual(['request']);
  });

  it('rejects an invalid funding response rather than publishing a successful receipt', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (parts, ...values) => parts.join('').includes('tnm_private.reserve_request_tuition(')
      ? [{ result: { requestId: 'request', fundingStatus: 'reserved', amountMinor: '0', currency: 'VND', sessionCount: 1, expiresAt: '2030-10-15' } }]
      : original(parts, ...values));
    await expect(fundRequest()).rejects.toThrow(ServiceUnavailableException);
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it('funding receipt keys the request, reauthorizes the Learner, and can replay after matching', async () => {
    const r = receiptHarness();
    r.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    const funded = await r.service.fundPendingRequest('learner', 'request', operationId);
    r.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, status: 'accepted' });
    expect(await r.service.fundPendingRequest('learner', 'request', operationId)).toEqual(funded);
    await expect(r.service.fundPendingRequest('learner', 'another-request', operationId)).rejects.toThrow(ConflictException);
    r.accounts.learner.status = 'suspended';
    await expect(r.service.fundPendingRequest('learner', 'request', operationId)).rejects.toThrow(ForbiddenException);
    expect([...r.receipts.values()][0].operation_kind).toBe('request_tuition_funding');
    expect(r.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('tnm_private.reserve_request_tuition('))).toHaveLength(1);
  });

  it('exposes an explicit funding endpoint with a strict UUID operation-only payload', async () => {
    const fund = vi.fn().mockResolvedValue({ fundingStatus: 'reserved' });
    const controller = new ClassesController({ fundPendingRequest: fund } as unknown as ClassesService);
    await controller.fundPendingRequest({ userId: 'learner', role: 'learner' } as never, 'request', { operationId });
    expect(fund).toHaveBeenCalledExactlyOnceWith('learner', 'request', operationId);
    const descriptor = Reflect.getOwnPropertyDescriptor(ClassesController.prototype, 'fundPendingRequest');
    if (!descriptor?.value) throw new Error('Funding route method is missing');
    expect(Reflect.getMetadata('path', descriptor.value)).toBe('requests/:requestId/fund');
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    await expect(pipe.transform({ operationId: 'bad-id' }, { type: 'body', metatype: FundPendingRequestDto })).rejects.toThrow(BadRequestException);
    await expect(pipe.transform({ operationId, amountMinor: '1' }, { type: 'body', metatype: FundPendingRequestDto })).rejects.toThrow(BadRequestException);
  });

  it('Tutor records preliminary consent before funding or queue admission', async () => {
    await expect(directAcceptance()).resolves.toMatchObject({ status: 'pending', consentStatus: 'approved' });
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
    expect(fundingCalls('assert_request_tuition_reserved')).toHaveLength(0);
    expect(fundingCalls('enqueue_scheduling_candidate')).toHaveLength(0);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    expect(fundingCalls('bind_request_tuition')).toHaveLength(0);
  });

  it('rejects legacy or partially funded direct requests before creating even one session', async () => {
    failFunding('assert_request_tuition_reserved');
    await expect(fundRequest()).rejects.toThrow(ConflictException);
    expect(fundingCalls('enqueue_scheduling_candidate')).toHaveLength(0);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
  });

  it('binds only after every session exists and never marks accepted if binding fails', async () => {
    h.tx.request_schedule_slots.findMany.mockResolvedValue([slot, { ...slot, id: 'slot-2' }]);
    failFunding('bind_request_tuition');
    await expect(finalize(h)).rejects.toMatchObject({ code: '23514' });
    expect(h.tx.lessons.create).toHaveBeenCalledTimes(2);
    expect(h.tx.lessons.create.mock.invocationCallOrder[1]).toBeLessThan(fundingOrder('bind_request_tuition'));
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    // This mock proves ordering/error propagation; PostgreSQL rollback is a separate integration gate.
    // The real worker wraps this primitive in one serializable transaction.
  });

  it.each(['application', 'offer'])('Learner %s acceptance reserves after its pending request and before any lesson', async kind => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: kind === 'application' ? 'class_application' : 'chat_offer' });
    await (kind === 'application' ? h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true }) : h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true }));
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(1);
    const mutation = kind === 'application' ? h.tx.class_applications.update : h.tx.commercial_offers.update;
    // Source updates are required by existing BEFORE INSERT integrity triggers;
    // they share the pending-request/reservation transaction and are never committed alone.
    expect(mutation.mock.invocationCallOrder[0]).toBeLessThan(h.tx.tutoring_requests.create.mock.invocationCallOrder[0]);
    expect(h.tx.tutoring_requests.create.mock.invocationCallOrder[0]).toBeLessThan(fundingOrder('reserve_request_tuition'));
    const enqueue = h.tx.$queryRaw.mock.calls.findIndex(call => call[0].join('').includes('enqueue_scheduling_candidate'));
    expect(fundingOrder('reserve_request_tuition')).toBeLessThan(h.tx.$queryRaw.mock.invocationCallOrder[enqueue]);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it.each(['application', 'offer'])('underfunded %s acceptance rejects the transaction before Request acceptance or lessons', async kind => {
    failFunding('reserve_request_tuition');
    await expect(kind === 'application' ? h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true }) : h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true }))
      .rejects.toThrow(ConflictException);
    // Source mutations have happened only inside the aborted transaction; this
    // unit adapter does not simulate PostgreSQL rollback of those staged writes.
    expect(h.db.$transaction).toHaveBeenCalledOnce();
    expect(h.tx.tutoring_requests.update).not.toHaveBeenCalled();
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it.each(['application', 'offer'])('accepted %s retry verifies bound funding without reserving or duplicating lessons', async kind => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, status: 'accepted' });
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, status: 'accepted' } as never);
    await (kind === 'application'
      ? h.service.acceptApplication('learner', 'class', 'application', { operationId: randomUUID(), paymentConsent: true }) : h.service.acceptOffer('learner', 'offer', { operationId: randomUUID(), paymentConsent: true }));
    expect(fundingCalls('assert_request_tuition_reserved')).toHaveLength(1);
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
    expect(fundingCalls('bind_request_tuition')).toHaveLength(0);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });

  it('does not publish a funding receipt on failure and reserves once on successful funding retry', async () => {
    const r = receiptHarness();
    const original = r.tx.$queryRaw.getMockImplementation()!;
    let fail = true;
    r.tx.$queryRaw.mockImplementation(async (parts, ...values) => {
      if (fail && parts.join('').includes('tnm_private.reserve_request_tuition(')) throw { code: '23514' };
      return original(parts, ...values);
    });
    r.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    await expect(r.service.fundPendingRequest('learner', 'request', operationId)).rejects.toThrow(ConflictException);
    expect(r.receipts.size).toBe(0);
    fail = false;
    const first = await r.service.fundPendingRequest('learner', 'request', operationId);
    expect(await r.service.fundPendingRequest('learner', 'request', operationId)).toEqual(first);
    expect(r.receipts.size).toBe(1);
    expect(r.tx.$queryRaw.mock.calls.filter(call => call[0].join('').includes('tnm_private.reserve_request_tuition('))).toHaveLength(2);
  });

  it.each(['learner', 'tutor'] as const)('%s direct termination identifies the actor for the atomic reservation-release trigger', async role => {
    const actor = role === 'learner' ? 'learner' : 'owner';
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request } as never);
    await h.service.terminateRequest(actor, role, 'request');
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes("set_config('tnm.actor_user_id'") && call[1] === actor)).toBe(true);
    expect(fundingCalls('reserve_request_tuition')).toHaveLength(0);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
});

describe('creator recurrence HTTP DTO contract', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const input = { operationId: randomUUID(), disciplineId: randomUUID(), title: 'Weekly class', learningGoal: 'Learn every week', feePerSessionMinor: '220000', sessionMinutes: 45, format: 'online', schedule };
  it('rejects explicit dates, missing recurrence and multiple Learner education levels', async () => {
    const { schedule: _schedule, ...withoutSchedule } = input;
    for (const body of [withoutSchedule, { ...input, startDate: '2030-01-01' }, { ...input, slots: [{ startsAt: '2030-01-01T10:00:00Z', endsAt: '2030-01-01T10:45:00Z' }] },
      { ...input, educationLevelIds: [randomUUID(), randomUUID()] }]) await expect(pipe.transform(body, { type: 'body', metatype: CreateClassDto })).rejects.toThrow(BadRequestException);
    expect(await pipe.transform(input, { type: 'body', metatype: CreateClassDto })).toMatchObject({ schedule });
  });
  it('permits multiple Tutor levels and only independent proposal ids in requests', async () => {
    expect(await pipe.transform({ operationId: randomUUID(), disciplineId: randomUUID(), title: 'Tutor class', feePerSessionMinor: '220000', sessionMinutes: 45,
      formats: ['online'], schedule, educationLevelIds: [randomUUID(), randomUUID()] }, { type: 'body', metatype: CreateOfferingDto })).toHaveProperty('educationLevelIds');
    await expect(pipe.transform({ operationId: randomUUID(), offeringId: randomUUID(), format: 'online', availabilitySlotIds: [randomUUID()] }, { type: 'body', metatype: CreateClassRequestDto })).rejects.toThrow(BadRequestException);
  });
});
