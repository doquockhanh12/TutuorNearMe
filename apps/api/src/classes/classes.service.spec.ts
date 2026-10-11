import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ClassesService, creatorFee } from './classes.service.js';

const tutor = { id: 'tutor', user_id: 'owner', moderation_status: 'approved', identity_verification_status: 'verified', account_status: 'active' };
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
  const price = { fee_per_session_minor: 220000n, currency: 'VND' };
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('class_listing_prices')) return [price];
      if (sql.includes('tutor_profiles')) return [tutor];
      if (sql.includes('class_posts')) return [post];
      return [{ id: 'request' }];
    }),
    $executeRaw: vi.fn().mockResolvedValue(1),
    disciplines: { findFirst: vi.fn().mockResolvedValue({ id: 'discipline' }) },
    tutor_offerings: { findFirst: vi.fn().mockResolvedValue(offering), create: vi.fn().mockResolvedValue({ id: 'new-offering', status: 'active' }) },
    tutor_offering_formats: { findUnique: vi.fn().mockResolvedValue({ offering_id: offering.id }) },
    tutor_availability_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
    user_addresses: { findFirst: vi.fn().mockResolvedValue(null) },
    class_posts: { create: vi.fn().mockResolvedValue({ id: post.id, status: 'open', moderation_status: 'pending' }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ ...post }), update: vi.fn().mockResolvedValue(post) },
    class_applications: { create: vi.fn().mockResolvedValue({ id: application.id, status: 'submitted' }),
      findFirst: vi.fn().mockResolvedValue({ tutor_id: tutor.id }), findUniqueOrThrow: vi.fn().mockResolvedValue({ ...application }), update: vi.fn() },
    class_post_schedule_slots: { findMany: vi.fn().mockResolvedValue([slot]) },
    platform_settings: { findUnique: vi.fn().mockResolvedValue({ value: 1000 }) },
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
  return { service: new ClassesService(db as unknown as PrismaService), tx, db, price };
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
    const result = await h.service.createOffering('owner', { disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '9007199254740993' });
    expect(result.feePerSessionMinor).toBe('9007199254740993');
    expect(h.tx.tutor_offerings.create.mock.calls[0][0].data).toMatchObject({ tutor_id: tutor.id, fee_minor: null });
    expect(h.tx.$executeRaw.mock.calls[0].slice(1)).toEqual(['new-offering', 9007199254740993n]);
    expect(h.tx.$queryRaw.mock.calls[0][0].join('')).toContain('WHERE t.user_id = ');
  });
  it('allows different creator tuition for different classes', async () => {
    for (const fee of ['200000', '300000']) await h.service.createOffering('owner', { disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: fee });
    expect(h.tx.$executeRaw.mock.calls.map((call) => call[2])).toEqual([200000n, 300000n]);
  });
  it('creates Learner class with fixed non-negotiable creator fee', async () => {
    await h.service.createClass('learner', { disciplineId: 'discipline', title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', slots: [{ startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString() }] });
    expect(h.tx.class_posts.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', budget_mode: 'fixed', budget_min_minor: 220000n,
      budget_max_minor: 220000n, allow_negotiation: false });
    expect(h.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('rejects overlapping creator schedule and never writes it', async () => {
    const selected = { startsAt: slot.starts_at.toISOString(), endsAt: slot.ends_at.toISOString() };
    await expect(h.service.createClass('learner', { disciplineId: 'discipline', title: 'Class', learningGoal: 'Learn', format: 'online', sessionMinutes: 45,
      feePerSessionMinor: '220000', slots: [selected, selected] })).rejects.toThrow(BadRequestException);
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });
  it('refuses unapproved Tutor class creation', async () => {
    h.tx.$queryRaw.mockResolvedValue([{ ...tutor, moderation_status: 'pending' }] as never);
    await expect(h.service.createOffering('owner', { disciplineId: 'discipline', title: 'Class', formats: ['online'], sessionMinutes: 45, feePerSessionMinor: '220000' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutor_offerings.create).not.toHaveBeenCalled();
  });
  it('refuses unverified Tutor commercial activity even with an approved profile', async () => {
    h.tx.$queryRaw.mockResolvedValue([{ ...tutor, identity_verification_status: 'unverified' }] as never);
    await expect(h.service.apply('owner', 'class', {})).rejects.toThrow(ConflictException);
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
  });
  it('applications take the Learner class price even when an offering is present', async () => {
    await h.service.apply('owner', 'class', { offeringId: 'offering' });
    expect(h.tx.class_applications.create.mock.calls[0][0].data).toMatchObject({ tutor_id: tutor.id, proposed_fee_minor: 220000n, currency: 'VND', platform_fee_bps_snapshot: 1000 });
    expect(h.tx.$queryRaw.mock.calls.at(-1)![0].join('')).toContain('WHERE class_post_id');
  });
  it('does not invent missing platform commission configuration', async () => {
    h.tx.platform_settings.findUnique.mockResolvedValue(null as never);
    await expect(h.service.apply('owner', 'class', {})).rejects.toThrow(ServiceUnavailableException);
    expect(h.tx.class_applications.create).not.toHaveBeenCalled();
  });
  it('direct request snapshots the canonical class price', async () => {
    await h.service.createRequest('learner', { offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' });
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ learner_id: 'learner', tutor_id: tutor.id, fee_per_session_minor: 220000n, currency: 'VND' });
  });
  it('missing canonical price fails closed, without fallback', async () => {
    const original = h.tx.$queryRaw.getMockImplementation()!;
    h.tx.$queryRaw.mockImplementation(async (strings) => strings.join('').includes('class_listing_prices') ? [] : original(strings));
    await expect(h.service.createRequest('learner', { offeringId: 'offering', availabilitySlotIds: ['slot'], format: 'online' })).rejects.toThrow(ConflictException);
    expect(h.tx.tutoring_requests.create).not.toHaveBeenCalled();
  });
  it('accept preserves exact request fee in lessons and confirms the complete source schedule', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, source_type: 'direct' } as never);
    const result = await h.service.acceptRequest('owner', 'request');
    expect(result.status).toBe('accepted');
    expect(h.tx.lessons.create.mock.calls[0][0].data).toMatchObject({ fee_per_session_minor: request.fee_per_session_minor,
      currency: request.currency, confirmed_schedule_slot_id: 'confirmed', starts_at: slot.starts_at, ends_at: slot.ends_at });
    expect(h.tx.confirmed_schedule_slots.create.mock.calls[0][0].data).toMatchObject({ source_request_schedule_slot_id: slot.id, session_minutes_snapshot: 45 });
  });
  it('refuses a mismatched request snapshot before booking', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, source_type: 'direct' } as never);
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, fee_per_session_minor: 1n });
    await expect(h.service.acceptRequest('owner', 'request')).rejects.toThrow(ConflictException);
    expect(h.tx.lessons.create).not.toHaveBeenCalled();
  });
  it('rejects acceptance by a different tutor', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: 'other', source_type: 'direct' } as never);
    await expect(h.service.acceptRequest('owner', 'request')).rejects.toThrow(NotFoundException);
    expect(h.tx.confirmed_schedule_slots.create).not.toHaveBeenCalled();
  });
  it('accept retry returns existing immutable snapshot and creates no second lesson', async () => {
    h.tx.tutoring_requests.findFirst.mockResolvedValue({ tutor_id: tutor.id, source_type: 'direct' } as never);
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
    await h.service.createOffer('owner', { sourceMessageId: 'message', offeringId: 'offering', format: 'online' });
    expect(h.tx.commercial_offers.create.mock.calls[0][0].data).toMatchObject({ learner_user_id: 'learner', tutor_user_id: 'owner', class_post_id: 'class', fee_per_session_minor: 220000n });
  });
  it('commercial invitation cannot replace a Learner class schedule', async () => {
    await expect(h.service.createOffer('owner', { sourceMessageId: 'message', format: 'online', availabilitySlotIds: ['slot'] })).rejects.toThrow(BadRequestException);
    expect(h.tx.commercial_offers.create).not.toHaveBeenCalled();
  });
  it('commercial offer accept rejects a mismatched stored fee', async () => {
    h.tx.commercial_offers.findUniqueOrThrow.mockResolvedValue({ ...await h.tx.commercial_offers.findUniqueOrThrow(), fee_per_session_minor: 1n });
    await expect(h.service.acceptOffer('learner', 'offer')).rejects.toThrow(ConflictException);
    expect(h.tx.commercial_offers.update).not.toHaveBeenCalled();
  });
  it('commercial acceptance snapshots the fixed class fee', async () => {
    h.tx.tutoring_requests.findUniqueOrThrow.mockResolvedValue({ ...request, source_type: 'chat_offer' });
    await h.service.acceptOffer('learner', 'offer');
    expect(h.tx.tutoring_requests.create.mock.calls[0][0].data).toMatchObject({ commercial_offer_id: 'offer', fee_per_session_minor: 220000n });
    expect(h.tx.lessons.create.mock.calls[0][0].data.fee_per_session_minor).toBe(220000n);
  });
  it.each(['23505', '23P01', '40001', '40P01'])('maps concurrent write failure %s to safe conflict', async (code) => {
    h.db.$transaction.mockRejectedValue({ code: 'P2010', meta: { code }, message: 'private SQL' });
    await expect(h.service.apply('owner', 'class', {})).rejects.toThrow(ConflictException);
  });
});
