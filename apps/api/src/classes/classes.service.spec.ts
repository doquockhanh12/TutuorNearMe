import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ClassesService, creatorFee } from './classes.service.js';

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
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
      const sql = strings.join('?');
      if (sql.includes('FROM public.core_api_mutation_receipts')) return [];
      if (sql.includes('FROM public.users')) return [accounts[String(values[0])] ?? { identity_verification_status: 'verified', status: 'active', role: 'learner' }];
      if (sql.includes('class_listing_prices')) return [price];
      if (sql.includes('tutor_profiles')) return [tutor];
      if (sql.includes('class_posts')) return [post];
      return [{ id: 'request' }];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    tutor_profiles: { findUnique: vi.fn().mockResolvedValue(tutor) },
    disciplines: { findFirst: vi.fn().mockResolvedValue({ id: 'discipline' }) },
    tutor_offerings: { findFirst: vi.fn<() => Promise<typeof offering | null>>().mockResolvedValue(offering), create: vi.fn().mockResolvedValue({ id: 'new-offering', status: 'active' }), update: vi.fn().mockResolvedValue({ id: 'offering', status: 'archived' }) },
    tutor_offering_formats: { findUnique: vi.fn().mockResolvedValue({ offering_id: offering.id }) },
    tutor_offering_education_levels: { findMany: vi.fn().mockResolvedValue([]) },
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
  return { service: new ClassesService(db as unknown as PrismaService), tx, db, price, accounts };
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

  it('creates Tutor class with its creator price, not a subject/profile fee', async () => {
    const result = await h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '9007199254740993' });
    expect(result.feePerSessionMinor).toBe('9007199254740993');
    expect(h.tx.tutor_offerings.create.mock.calls[0][0].data).toMatchObject({ tutor_id: tutor.id, fee_minor: null });
    expect(h.tx.$executeRaw.mock.calls.find(call => call[0].join('').includes('INSERT INTO public.class_listing_prices'))?.slice(1)).toEqual(['new-offering', 9007199254740993n]);
    const participantReads = h.tx.$queryRaw.mock.calls.filter(call => /FROM public.users|FROM public.tutor_profiles/.test(call[0].join('')));
    expect(participantReads[0][0].join('')).toContain('FROM public.users');
    expect(participantReads[1][0].join('')).toContain('FROM public.tutor_profiles');
  });
  it('allows different creator tuition for different classes', async () => {
    for (const fee of ['200000', '300000']) await h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: fee });
    expect(h.tx.$executeRaw.mock.calls.filter(call => call[0].join('').includes('INSERT INTO public.class_listing_prices')).map(call => call[2])).toEqual([200000n, 300000n]);
  });
  it('creates Learner class with fixed non-negotiable creator fee', async () => {
    await h.service.createClass('learner', { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', slots: [{ startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString() }] });
    expect(h.tx.class_posts.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', budget_mode: 'fixed', budget_min_minor: 220000n,
      budget_max_minor: 220000n, allow_negotiation: false });
    expect(h.tx.$executeRaw.mock.calls.some(call => call[0].join('').includes('INSERT INTO public.class_listing_prices'))).toBe(false);
  });
  it('rejects overlapping creator schedule and never writes it', async () => {
    const selected = { startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString() };
    await expect(h.service.createClass('learner', { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', slots: [selected, selected] })).rejects.toThrow(BadRequestException);
    expect(h.tx.class_posts.create).not.toHaveBeenCalled();
  });
  it('refuses unapproved Tutor class creation', async () => {
    h.tx.$queryRaw.mockResolvedValue([{ ...tutor, moderation_status: 'pending' }] as never);
    await expect(h.service.createOffering('owner', { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '220000' })).rejects.toThrow(ConflictException);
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
    await h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', tutor_id: tutor.id, fee_per_session_minor: 220000n, currency: 'VND' });
  });
  it('missing canonical price fails closed, without fallback', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (strings, ...values) => strings.join('').includes('class_listing_prices') ? [] : original(strings, ...values));
    await expect(h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });
  it('accept preserves exact request fee in lessons and confirms the complete source schedule', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    const result = await h.service.acceptRequest('owner', 'request');
    expect(result.status).toBe('accepted');
    expect(h.tx.lessons.create.mock.calls[0][0].data).toMatchObject({ fee_per_session_minor: request.fee_per_session_minor,
      currency: request.currency, confirmed_schedule_slot_id: 'confirmed', starts_at: slot.starts_at, ends_at: slot.ends_at });
    expect(h.tx.confirmed_schedule_slots.create.mock.calls[0][0].data).toMatchObject({ source_request_schedule_slot_id: slot.id, session_minutes_snapshot: 45 });
  });
  it('uses offering duration within a longer whole published slot without creating leftovers', async () => {
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([{ ...slot, ends_at: new Date('2030-10-15T12:00:00Z') }]);
    await h.service.createRequest('learner', { operationId: randomUUID(), offeringId: offering.id,
      availabilitySlotIds: [slot.id], format: 'online' });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data.request_schedule_slots.create)
      .toEqual([{ starts_at: slot.starts_at, ends_at: slot.ends_at, source_tutor_availability_slot_id: slot.id }]);
    expect(h.tx.tutor_availability_slots.findMany).toHaveBeenCalledOnce();
  });
  it('rejects a published slot shorter than offering without joining another slot', async () => {
    h.tx.tutor_availability_slots.findMany.mockResolvedValue([{ ...slot, ends_at: new Date('2030-10-15T10:30:00Z') }]);
    await expect(h.service.createRequest('learner', { operationId: randomUUID(), offeringId: offering.id,
      availabilitySlotIds: [slot.id], format: 'online' })).rejects.toThrow(ConflictException);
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
  it('refuses a mismatched request snapshot before booking', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, fee_per_session_minor: 1n });
    await expect(h.service.acceptRequest('owner', 'request')).rejects.toThrow(ConflictException);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('rejects acceptance by a different tutor', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: 'other', learner_id: 'learner', source_type: 'direct' } as never);
    await expect(h.service.acceptRequest('owner', 'request')).rejects.toThrow(NotFoundException);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
  });
  it('accept retry returns existing immutable snapshot and creates no second lesson', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, status: 'accepted' });
    expect((await h.service.acceptRequest('owner', 'request')).feePerSessionMinor).toBe('220000');
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('refuses mismatched application price before selecting Tutor', async () => {
    h.tx.class_applications.findUniqueOrThrow.mockResolvedValue({ ...application, proposed_fee_minor: 1n });
    await expect(h.service.acceptApplication('learner', 'class', 'application')).rejects.toThrow(ConflictException);
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
  });
  it('does not allow another Learner to accept the class application', async () => {
    await expect(h.service.acceptApplication('intruder', 'class', 'application')).rejects.toThrow(NotFoundException);
    expect(h.tx.class_applications.update).not.toHaveBeenCalled();
  });
  it('accepts class application with fixed Learner price into Request and Lesson', async () => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: 'class_application', class_post_id: 'class' });
    await h.service.acceptApplication('learner', 'class', 'application');
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ class_application_id: 'application', fee_per_session_minor: 220000n });
    expect(h.tx.lessons.create.mock.calls[0][0].data.fee_per_session_minor).toBe(220000n);
  });
  it('commercial invitation takes class price, not a Tutor counteroffer', async () => {
    await h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', offeringId: 'offering', format: 'online' });
    expect(h.tx.commercial_offers.create.mock.calls[0][0].data).toMatchObject({ learner_user_id: 'learner', tutor_user_id: 'owner', class_post_id: 'class', fee_per_session_minor: 220000n });
  });
  it('commercial invitation cannot replace a Learner class schedule', async () => {
    await expect(h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online', availabilitySlotIds: ['slot'] })).rejects.toThrow(BadRequestException);
    expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
  });
  it('commercial offer accept rejects a mismatched stored fee', async () => {
    h.tx.commercial_offers.findUniqueOrThrow.mockResolvedValue({ ...await h.tx.commercial_offers.findUniqueOrThrow(), fee_per_session_minor: 1n });
    await expect(h.service.acceptOffer('learner', 'offer')).rejects.toThrow(ConflictException);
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
    await h.service.acceptOffer('learner', 'offer');
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ commercial_offer_id: 'offer', fee_per_session_minor: 220000n });
    expect(h.tx.lessons.create.mock.calls[0][0].data.fee_per_session_minor).toBe(220000n);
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


const learnerInput = { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
  feePerSessionMinor: '220000', slots: [{ startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString() }] };
const tutorInput = { operationId: randomUUID(), disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '220000' };
const protectedCalls = [
  { name: 'Learner class', actor: 'learner', counterparty: null, run: (h: ReturnType<typeof harness>) => h.service.createClass('learner', learnerInput) },
  { name: 'Tutor class', actor: 'owner', counterparty: null, run: (h: ReturnType<typeof harness>) => h.service.createOffering('owner', tutorInput) },
  { name: 'application', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => h.service.apply('owner', 'class', { operationId: randomUUID() }) },
  { name: 'request', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.createRequest('learner', { operationId: randomUUID(), offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' }) },
  { name: 'application acceptance', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.acceptApplication('learner', 'class', 'application') },
  { name: 'request acceptance', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, learner_id: 'learner', source_type: 'direct' } as never);
    return h.service.acceptRequest('owner', 'request');
  } },
  { name: 'invitation', actor: 'owner', counterparty: 'learner', run: (h: ReturnType<typeof harness>) => h.service.createOffer('owner', { operationId: randomUUID(), sourceMessageId: 'message', format: 'online' }) },
  { name: 'invitation acceptance', actor: 'learner', counterparty: 'owner', run: (h: ReturnType<typeof harness>) => h.service.acceptOffer('learner', 'offer') },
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
    await expect(h.service.acceptOffer('intruder', 'offer')).rejects.toThrow(NotFoundException);
    expectNoRelationshipWrites();
  });

  it.each(['application', 'invitation'])('replays accepted %s without duplicate Request or Lesson', async (kind) => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ ...request, status: 'accepted' } as never);
    const result = kind === 'application' ? await h.service.acceptApplication('learner', 'class', 'application') : await h.service.acceptOffer('learner', 'offer');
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
  { name: 'direct_request', actor: 'learner', model: 'tutoring_requests', input: { offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' }, run: (h: ReturnType<typeof receiptHarness>, extra = {}) => h.service.createRequest('learner', { offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online', operationId, ...extra }) },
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
    await expect(h.service.createRequest('learner', { offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online', operationId })).rejects.toThrow(ConflictException);
    expect(h.tx.class_posts.create).toHaveBeenCalledTimes(1);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });

  it('canonicalizes nested key order and operation UUID case', async () => {
    const first = await h.service.createClass('learner', { ...learnerInput, operationId });
    const reordered = { endsAt: learnerInput.slots[0].endsAt, startsAt: learnerInput.slots[0].startsAt };
    expect(await h.service.createClass('learner', { ...learnerInput, slots: [reordered], operationId: operationId.toUpperCase() })).toEqual(first);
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

  it.each(['accepted', 'rejected', 'schedule_conflict'])('learner cannot cancel request status %s', async status => {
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

  it('cannot edit approved or related listing and never edits price/schedule', async () => {
    await expect(h.service.editClassText('learner', 'class', { title: 'New title' })).rejects.toThrow(ConflictException);
    h.tx.class_posts.findUniqueOrThrow.mockResolvedValue({ ...post, moderation_status: 'pending' });
    h.tx.class_applications.findFirst.mockResolvedValue(null as never);
    h.tx.tutoring_requests.findFirst.mockResolvedValue(null);
    h.tx.commercial_offers.findFirst.mockResolvedValue(null as never);
    await h.service.editClassText('learner', 'class', { title: 'New title' });
    expect(h.tx.class_posts.update).toHaveBeenCalledWith(expect.objectContaining({ data: { title: 'New title' } }));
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
