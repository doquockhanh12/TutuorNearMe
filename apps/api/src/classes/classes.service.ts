import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ApplyToClassDto, ClassSlotDto, CreateClassDto, CreateClassOfferDto, CreateClassRequestDto, CreateOfferingDto } from './class-tuition.dto.js';

type Tx = Prisma.TransactionClient;
type CreationOperation = {
  userId: string; role: 'learner' | 'tutor';
  kind: 'learner_class' | 'tutor_class' | 'direct_request' | 'class_offer';
  input: { operationId: string };
};

function canonicalPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalPayload);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonicalPayload(item)]));
  }
  return value;
}
type Price = { fee_per_session_minor: bigint; currency: string };
type Slot = { id: string; starts_at: Date; ends_at: Date };

export function creatorFee(value: string): bigint {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('Tuition must be a positive PostgreSQL BIGINT decimal string');
  }
  return BigInt(value);
}

@Injectable()
export class ClassesService {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction<T>(work: (tx: Tx) => Promise<T>, operation?: CreationOperation): Promise<T> {
    if (operation && (typeof operation.input.operationId !== 'string' || !isUUID(operation.input.operationId, '4'))) {
      throw new BadRequestException('Creation requires a UUIDv4 operationId');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (!operation) return work(tx);
        const operationId = operation.input.operationId.toLowerCase();
        const { operationId: _operationId, ...payload } = operation.input;
        const hash = createHash('sha256').update(JSON.stringify(canonicalPayload(payload))).digest('hex');
        const lockKey = 'core_api_mutation:' + operation.userId.toLowerCase() + ':' + operationId;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
        const receipts = await tx.$queryRaw<Array<{ operation_kind: string; payload_hash: string; response: T }>>`
          SELECT operation_kind, payload_hash, response FROM public.core_api_mutation_receipts
          WHERE actor_user_id = ${operation.userId}::uuid AND operation_id = ${operationId}::uuid`;
        if (receipts[0]) {
          if (receipts[0].operation_kind !== operation.kind || receipts[0].payload_hash !== hash) {
            throw new ConflictException('Operation ID was already used for another request');
          }
          await lockVerifiedUser(tx, operation.userId, operation.role);
          return receipts[0].response;
        }
        const result = await work(tx);
        await tx.$executeRaw`
          INSERT INTO public.core_api_mutation_receipts (actor_user_id, operation_id, operation_kind, payload_hash, response)
          VALUES (${operation.userId}::uuid, ${operationId}::uuid, ${operation.kind}, ${hash}, ${JSON.stringify(result)}::jsonb)`;
        return result;
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const db = error as { code?: string; meta?: { code?: string } };
      const code = db.meta?.code ?? db.code;
      if (['23505', '23P01', '40001', '40P01', 'P2002', 'P2034'].includes(code ?? '')) {
        throw new ConflictException('Class or session changed; reload before retrying');
      }
      if (['23514', '23503', 'P0001', 'P2003', 'P2004'].includes(code ?? '')) {
        throw new ConflictException('Class, price or schedule no longer satisfies its fixed contract');
      }
      throw new ServiceUnavailableException('Class operation unavailable');
    }
  }

  // Lock participant accounts in UUID order before Tutor and relationship rows.
  private async lockTutor(tx: Tx, id: string, byUser = false, learnerId?: string) {
    const owner = await tx.tutor_profiles.findUnique({
      where: byUser ? { user_id: id } : { id }, select: { id: true, user_id: true },
    });
    if (!owner) throw new NotFoundException('Tutor profile not found');
    for (const userId of [...new Set([owner.user_id, ...(learnerId ? [learnerId] : [])])].sort()) {
      await lockVerifiedUser(tx, userId, userId === owner.user_id ? 'tutor' : 'learner');
    }
    const rows = await tx.$queryRaw<Array<{ id: string; user_id: string; moderation_status: string }>>`
      SELECT id, user_id, moderation_status FROM public.tutor_profiles
      WHERE id = ${owner.id}::uuid FOR UPDATE`;
    const tutor = rows[0];
    if (!tutor || tutor.user_id !== owner.user_id) throw new NotFoundException('Tutor profile not found');
    if (tutor.moderation_status !== 'approved') throw new ConflictException('Tutor profile must be approved');
    return tutor;
  }

  private async lockClass(tx: Tx, id: string, learnerId?: string) {
    const rows = await tx.$queryRaw<Array<{ id: string; learner_id: string }>>`
      SELECT id, learner_id FROM public.class_posts WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows[0] || (learnerId && rows[0].learner_id !== learnerId)) throw new NotFoundException('Class not found');
    return tx.class_posts.findUniqueOrThrow({ where: { id } });
  }

  private async price(tx: Tx, classId: string | null, offeringId: string | null): Promise<Price> {
    // A targeted Learner class takes precedence over a separate Tutor offering.
    const rows = classId
      ? await tx.$queryRaw<Price[]>`SELECT fee_per_session_minor, currency FROM public.class_listing_prices WHERE class_post_id = ${classId}::uuid`
      : offeringId
        ? await tx.$queryRaw<Price[]>`SELECT fee_per_session_minor, currency FROM public.class_listing_prices WHERE tutor_offering_id = ${offeringId}::uuid`
        : [];
    if (!rows[0] || rows[0].fee_per_session_minor <= 0n || rows[0].currency !== 'VND') {
      throw new ConflictException('Class has no valid creator-owned tuition');
    }
    return rows[0];
  }

  private async discipline(tx: Tx, id: string) {
    if (!await tx.disciplines.findFirst({ where: { id, is_active: true }, select: { id: true } })) {
      throw new BadRequestException('Discipline is unavailable');
    }
  }

  private async address(tx: Tx, userId: string, format: string, id?: string | null) {
    if (format === 'in_person' && !id) throw new BadRequestException('In-person classes require an owned address');
    if (!id) return null;
    const address = await tx.user_addresses.findFirst({ where: { id, user_id: userId }, select: { id: true, address_line: true } });
    if (!address) throw new NotFoundException('Address not found');
    return address;
  }

  private validateSlots(slots: ClassSlotDto[], minutes: number) {
    const ordered = slots.map((slot) => ({ starts_at: new Date(slot.startsAt), ends_at: new Date(slot.endsAt) }))
      .sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());
    const now = Date.now();
    for (const [index, slot] of ordered.entries()) {
      if (!Number.isFinite(slot.starts_at.getTime()) || !Number.isFinite(slot.ends_at.getTime()) ||
          slot.starts_at.getTime() <= now || slot.ends_at.getTime() - slot.starts_at.getTime() !== minutes * 60000 ||
          (index > 0 && ordered[index - 1].ends_at > slot.starts_at)) {
        throw new BadRequestException('Class slots must be future, non-overlapping and match session duration');
      }
    }
    return ordered;
  }

  private async offering(tx: Tx, id: string, tutorId?: string, disciplineId?: string) {
    const offering = await tx.tutor_offerings.findFirst({ where: {
      id, status: 'active', ...(tutorId ? { tutor_id: tutorId } : {}), ...(disciplineId ? { discipline_id: disciplineId } : {}),
    } });
    if (!offering) throw new NotFoundException('Published tutor class not found');
    return offering;
  }

  private async availability(tx: Tx, tutorId: string, ids: string[], minutes: number | null): Promise<Slot[]> {
    const slots = await tx.tutor_availability_slots.findMany({ where: { id: { in: ids }, tutor_id: tutorId, status: 'available' }, orderBy: { starts_at: 'asc' } });
    if (!ids.length || new Set(ids).size !== ids.length || slots.length !== ids.length || slots.some((slot) =>
      slot.starts_at <= new Date() || (slot.ends_at.getTime() - slot.starts_at.getTime()) !== (minutes ?? 0) * 60000)) {
      throw new ConflictException('Selected class sessions are unavailable or have another duration');
    }
    return slots;
  }

  async createOffering(userId: string, input: CreateOfferingDto) {
    const fee = creatorFee(input.feePerSessionMinor);
    return this.transaction(async (tx) => {
      const tutor = await this.lockTutor(tx, userId, true);
      await this.discipline(tx, input.disciplineId);
      const row = await tx.tutor_offerings.create({ data: {
        tutor_id: tutor.id, discipline_id: input.disciplineId, title: input.title, description: input.description,
        session_minutes: input.sessionMinutes, status: 'active', fee_minor: null,
        tutor_offering_formats: { create: input.formats.map((format) => ({ format })) },
      }, select: { id: true, status: true } });
      await tx.$executeRaw`INSERT INTO public.class_listing_prices (tutor_offering_id, fee_per_session_minor, currency)
        VALUES (${row.id}::uuid, ${fee}::bigint, 'VND')`;
      return { ...row, feePerSessionMinor: fee.toString(), currency: 'VND' };
    }, { userId, role: 'tutor', kind: 'tutor_class', input });
  }

  async createClass(userId: string, input: CreateClassDto) {
    const fee = creatorFee(input.feePerSessionMinor);
    return this.transaction(async (tx) => {
      const slots = this.validateSlots(input.slots, input.sessionMinutes);
      await lockVerifiedUser(tx, userId, 'learner');
      await this.discipline(tx, input.disciplineId);
      const address = await this.address(tx, userId, input.format, input.addressId);
      const row = await tx.class_posts.create({ data: {
        learner_id: userId, discipline_id: input.disciplineId, title: input.title, learning_goal: input.learningGoal,
        format: input.format, address_id: address?.id, session_minutes: input.sessionMinutes,
        budget_mode: 'fixed', budget_min_minor: fee, budget_max_minor: fee, allow_negotiation: false,
        class_post_schedule_slots: { create: slots },
      }, select: { id: true, status: true, moderation_status: true } });
      // The already-applied AFTER INSERT trigger inserts the canonical Learner price.
      const price = await this.price(tx, row.id, null);
      return { ...row, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
    }, { userId, role: 'learner', kind: 'learner_class', input });
  }

  async apply(userId: string, classId: string, input: ApplyToClassDto) {
    return this.transaction(async (tx) => {
      const found = await tx.class_posts.findFirst({ where: { id: classId }, select: { learner_id: true } });
      if (!found) throw new NotFoundException('Class not found');
      const tutor = await this.lockTutor(tx, userId, true, found.learner_id);
      const post = await this.lockClass(tx, classId);
      if (post.status !== 'open' || post.moderation_status !== 'approved' || (post.expires_at && post.expires_at <= new Date())) {
        throw new ConflictException('Class is not accepting applications');
      }
      if (input.offeringId) await this.offering(tx, input.offeringId, tutor.id, post.discipline_id);
      const price = await this.price(tx, classId, null);
      const setting = await tx.platform_settings.findUnique({ where: { key: 'platform_fee_bps' }, select: { value: true } });
      if (!setting || typeof setting.value !== 'number' || !Number.isInteger(setting.value) || setting.value < 0 || setting.value > 10000) {
        throw new ServiceUnavailableException('Platform fee snapshot configuration unavailable');
      }
      const row = await tx.class_applications.create({ data: {
        class_post_id: classId, tutor_id: tutor.id, offering_id: input.offeringId, cover_note: input.coverNote,
        proposed_fee_minor: price.fee_per_session_minor, currency: price.currency, platform_fee_bps_snapshot: setting.value,
      }, select: { id: true, status: true } });
      return { ...row, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
    });
  }

  async createRequest(userId: string, input: CreateClassRequestDto) {
    return this.transaction(async (tx) => {
      const found = await this.offering(tx, input.offeringId);
      await this.lockTutor(tx, found.tutor_id, false, userId);
      const offering = await this.offering(tx, input.offeringId, found.tutor_id);
      if (!await tx.tutor_offering_formats.findUnique({ where: { offering_id_format: { offering_id: offering.id, format: input.format } }, select: { offering_id: true } })) {
        throw new BadRequestException('Format is not offered by this class');
      }
      const slots = await this.availability(tx, offering.tutor_id, input.availabilitySlotIds, offering.session_minutes);
      const address = await this.address(tx, userId, input.format, input.addressId);
      const price = await this.price(tx, null, offering.id);
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: offering.tutor_id, offering_id: offering.id, discipline_id: offering.discipline_id,
        source_type: 'direct', goal: input.goal, address_id: address?.id, ...price,
        request_formats: { create: { format: input.format } },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at, source_tutor_availability_slot_id: slot.id })) },
      }, select: { id: true, status: true } });
      return { ...request, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
    }, { userId, role: 'learner', kind: 'direct_request', input });
  }

  async acceptApplication(userId: string, classId: string, applicationId: string) {
    return this.transaction(async (tx) => {
      const candidate = await tx.class_applications.findFirst({ where: { id: applicationId, class_post_id: classId }, select: { tutor_id: true } });
      if (!candidate) throw new NotFoundException('Application not found');
      await this.lockTutor(tx, candidate.tutor_id, false, userId);
      const post = await this.lockClass(tx, classId, userId);
      await tx.$queryRaw`SELECT id FROM public.class_applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const application = await tx.class_applications.findUniqueOrThrow({ where: { id: applicationId } });
      const existing = await tx.tutoring_requests.findFirst({ where: { class_application_id: applicationId }, select: { id: true, status: true, fee_per_session_minor: true, currency: true } });
      if (existing?.status === 'accepted') return this.presentRequest(existing);
      if (post.status !== 'open' || post.moderation_status !== 'approved' || application.status !== 'submitted' ||
          post.selected_application_id || (post.expires_at && post.expires_at <= new Date())) {
        throw new ConflictException('Class/application cannot be accepted');
      }
      const price = await this.price(tx, classId, null);
      if (application.proposed_fee_minor !== price.fee_per_session_minor || application.currency !== price.currency) {
        throw new ConflictException('Application does not accept creator tuition');
      }
      const slots = await tx.class_post_schedule_slots.findMany({ where: { class_post_id: classId }, orderBy: { starts_at: 'asc' } });
      if (!slots.length || slots.some((slot) => slot.starts_at <= new Date())) throw new ConflictException('Class sessions are unavailable');
      await tx.class_applications.update({ where: { id: applicationId }, data: { status: 'selected', selected_at: new Date() } });
      await tx.class_posts.update({ where: { id: classId }, data: { selected_application_id: applicationId } });
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: application.tutor_id, source_type: 'class_application',
        class_post_id: classId, class_application_id: applicationId, offering_id: application.offering_id,
        discipline_id: post.discipline_id, address_id: post.address_id, goal: post.learning_goal, ...price,
        request_formats: { create: { format: post.format } },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at, source_class_post_schedule_slot_id: slot.id })) },
      }, select: { id: true } });
      const result = await this.confirm(tx, request.id);
      await tx.class_posts.update({ where: { id: classId }, data: { status: 'matched' } });
      return result;
    });
  }

  async acceptRequest(userId: string, requestId: string) {
    return this.transaction(async (tx) => {
      const found = await tx.tutoring_requests.findFirst({ where: { id: requestId }, select: { tutor_id: true, learner_id: true, source_type: true } });
      if (!found || found.source_type !== 'direct') throw new NotFoundException('Direct request not found');
      const tutor = await this.lockTutor(tx, userId, true, found.learner_id);
      if (tutor.id !== found.tutor_id) throw new NotFoundException('Request not found');
      return this.confirm(tx, requestId);
    });
  }

  async createOffer(userId: string, input: CreateClassOfferDto) {
    return this.transaction(async (tx) => {
      const message = await tx.messages.findFirst({ where: { id: input.sourceMessageId, sender_id: userId, type: 'custom_offer', deleted_at: null },
        select: { id: true, conversation_id: true, conversations: { select: { kind: true, class_post_id: true,
          conversation_participants: { where: { left_at: null }, select: { user_id: true, users: { select: { role: true } } } } } } } });
      const participants = message?.conversations.conversation_participants ?? [];
      const learners = participants.filter((item) => item.users.role === 'learner');
      if (!message || message.conversations.kind !== 'tutoring' || learners.length !== 1 || !participants.some((item) => item.user_id === userId)) {
        throw new NotFoundException('Owned tutoring offer message not found');
      }
      const learnerId = learners[0].user_id;
      const tutor = await this.lockTutor(tx, userId, true, learnerId);
      const classId = message.conversations.class_post_id;
      const post = classId ? await this.lockClass(tx, classId, learnerId) : null;
      if (post && (post.status !== 'open' || post.moderation_status !== 'approved' || post.selected_application_id ||
          (post.expires_at && post.expires_at <= new Date()))) throw new ConflictException('Class is unavailable');
      const offering = input.offeringId ? await this.offering(tx, input.offeringId, tutor.id, post?.discipline_id) : null;
      if (!post && !offering) throw new BadRequestException('Offer requires a published creator-priced class');
      if (post && (input.availabilitySlotIds || input.format !== post.format || (input.addressId ?? null) !== post.address_id)) {
        throw new BadRequestException('Learner class invitations must preserve its exact schedule, format and address');
      }
      if (offering && !await tx.tutor_offering_formats.findUnique({ where: { offering_id_format: { offering_id: offering.id, format: input.format } }, select: { offering_id: true } })) {
        throw new BadRequestException('Format is not offered by this class');
      }
      const slots = post
        ? await tx.class_post_schedule_slots.findMany({ where: { class_post_id: post.id }, orderBy: { starts_at: 'asc' } })
        : await this.availability(tx, tutor.id, input.availabilitySlotIds ?? [], offering!.session_minutes);
      if (!slots.length || slots.some((slot) => slot.starts_at <= new Date())) throw new ConflictException('Offer sessions are unavailable');
      const address = await this.address(tx, learnerId, input.format, post?.address_id ?? input.addressId);
      const price = await this.price(tx, classId, offering?.id ?? null);
      const row = await tx.commercial_offers.create({ data: {
        source_message_id: message.id, conversation_id: message.conversation_id, tutor_user_id: userId, learner_user_id: learnerId,
        class_post_id: classId, offering_id: offering?.id, discipline_id: post?.discipline_id ?? offering!.discipline_id,
        format: input.format, address_id: address?.id, sessions_count: slots.length, ...price,
        offer_session_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at })) },
      }, select: { id: true, status: true } });
      return { ...row, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
    }, { userId, role: 'tutor', kind: 'class_offer', input });
  }

  async acceptOffer(userId: string, offerId: string) {
    return this.transaction(async (tx) => {
      const found = await tx.commercial_offers.findFirst({ where: { id: offerId, learner_user_id: userId }, select: { tutor_user_id: true, class_post_id: true } });
      if (!found) throw new NotFoundException('Offer not found');
      const tutor = await this.lockTutor(tx, found.tutor_user_id, true, userId);
      const post = found.class_post_id ? await this.lockClass(tx, found.class_post_id, userId) : null;
      await tx.$queryRaw`SELECT id FROM public.commercial_offers WHERE id = ${offerId}::uuid FOR UPDATE`;
      const offer = await tx.commercial_offers.findUniqueOrThrow({ where: { id: offerId } });
      const existing = await tx.tutoring_requests.findFirst({ where: { commercial_offer_id: offerId }, select: { id: true, status: true, fee_per_session_minor: true, currency: true } });
      if (existing?.status === 'accepted') return this.presentRequest(existing);
      if (offer.status !== 'pending' || (offer.expires_at && offer.expires_at <= new Date()) ||
          (post && (post.status !== 'open' || post.moderation_status !== 'approved' || post.selected_application_id ||
          (post.expires_at && post.expires_at <= new Date())))) throw new ConflictException('Offer cannot be accepted');
      const price = await this.price(tx, offer.class_post_id, offer.offering_id);
      if (price.fee_per_session_minor !== offer.fee_per_session_minor || price.currency !== offer.currency) throw new ConflictException('Offer tuition differs from class');
      const slots = await tx.offer_session_slots.findMany({ where: { offer_id: offerId }, orderBy: { starts_at: 'asc' } });
      if (!slots.length || slots.length !== offer.sessions_count || slots.some((slot) => slot.starts_at <= new Date())) throw new ConflictException('Offer schedule is unavailable');
      await tx.commercial_offers.update({ where: { id: offerId }, data: { status: 'accepted', accepted_at: new Date() } });
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: tutor.id, source_type: 'chat_offer', commercial_offer_id: offerId,
        class_post_id: offer.class_post_id, offering_id: offer.offering_id, discipline_id: offer.discipline_id, address_id: offer.address_id, ...price,
        request_formats: { create: { format: offer.format! } },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at, source_offer_session_slot_id: slot.id })) },
      }, select: { id: true } });
      const result = await this.confirm(tx, request.id);
      if (post) await tx.class_posts.update({ where: { id: post.id }, data: { status: 'matched' } });
      return result;
    });
  }

  private presentRequest(row: { id: string; status: string } & Price) {
    return { id: row.id, status: row.status, feePerSessionMinor: row.fee_per_session_minor.toString(), currency: row.currency };
  }

  private async confirm(tx: Tx, requestId: string) {
    await tx.$queryRaw`SELECT id FROM public.tutoring_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const request = await tx.tutoring_requests.findUniqueOrThrow({ where: { id: requestId }, include: { request_formats: true } });
    if (request.status === 'accepted') return this.presentRequest(request);
    if (request.status !== 'pending') throw new ConflictException('Request is not pending');
    const price = await this.price(tx, request.class_post_id, request.offering_id);
    if (request.fee_per_session_minor !== price.fee_per_session_minor || request.currency !== price.currency) throw new ConflictException('Request price differs from class');
    const format = request.request_formats[0]?.format;
    if (request.request_formats.length !== 1 || !format) throw new ConflictException('Request requires one fixed teaching format');
    const address = await this.address(tx, request.learner_id, format, request.address_id);
    const slots = await tx.request_schedule_slots.findMany({ where: { request_id: requestId }, orderBy: { starts_at: 'asc' } });
    if (!slots.length || slots.some((slot) => slot.status !== 'proposed' || slot.starts_at <= new Date())) throw new ConflictException('Request sessions are unavailable');
    for (const slot of slots) {
      const confirmed = await tx.confirmed_schedule_slots.create({ data: {
        request_id: requestId, learner_id: request.learner_id, tutor_id: request.tutor_id, source_type: request.source_type,
        source_request_schedule_slot_id: slot.id, source_tutor_availability_slot_id: slot.source_tutor_availability_slot_id,
        source_class_post_schedule_slot_id: slot.source_class_post_schedule_slot_id, starts_at: slot.starts_at, ends_at: slot.ends_at,
        session_minutes_snapshot: (slot.ends_at.getTime() - slot.starts_at.getTime()) / 60000,
      }, select: { id: true } });
      await tx.lessons.create({ data: {
        request_id: requestId, request_schedule_slot_id: slot.id, confirmed_schedule_slot_id: confirmed.id,
        learner_id: request.learner_id, tutor_id: request.tutor_id, discipline_id: request.discipline_id, offering_id: request.offering_id,
        starts_at: slot.starts_at, ends_at: slot.ends_at, format, address_snapshot: address?.address_line,
        fee_per_session_minor: request.fee_per_session_minor, currency: request.currency,
      }, select: { id: true } });
      // Confirmation triggers invalidate overlapping availability; leave source slots untouched here.
    }
    await tx.tutoring_requests.update({ where: { id: requestId }, data: { status: 'accepted', accepted_at: new Date() } });
    return this.presentRequest({ ...request, status: 'accepted' });
  }
}
