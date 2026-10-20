import { isUUID } from 'class-validator';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ApplyToClassDto, ClassSlotDto, CreateClassDto, CreateClassOfferDto, CreateClassRequestDto, CreateOfferingDto } from './class-tuition.dto.js';
import type { EditClassTextDto, LearnerFundingConsentDto } from './class-management.dto.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { databaseErrorCode } from '../common/database-error.js';
import { lockActiveActor } from '../common/active-actor.js';
import type { PatchOfferingDto } from '../offerings/offering.dto.js';
import { expandFourWeekSchedule } from '../scheduling/scheduling.js';

type Tx = Prisma.TransactionClient;
type CreationOperation = {
  userId: string; role: 'learner' | 'tutor';
  kind: 'learner_class' | 'tutor_class' | 'direct_request' | 'class_offer' | 'class_application' | 'request_tuition_funding' | 'class_application_acceptance' | 'class_offer_acceptance';
  input: { operationId: string; requestId?: string; classId?: string; applicationId?: string; offerId?: string; paymentConsent?: true };
  resourceId?: string;
  draft?: boolean;
};

type Price = { fee_per_session_minor: bigint; currency: string };
type Slot = { id: string; starts_at: Date; ends_at: Date };
type RequestTuitionFunding = { requestId: string; fundingStatus: 'reserved'; amountMinor: string; currency: 'VND'; sessionCount: number; expiresAt: string };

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
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${operation.userId},true)`;
        const input = { ...operation.input, ...(operation.resourceId ? { classId: operation.resourceId } : {}) };
        return withMutationReceipt(tx, { ...operation, input },
          async () => {
            if (operation.draft) await lockActiveActor(tx, { userId: operation.userId, role: operation.role });
            else if (operation.role === 'tutor') await this.lockTutor(tx, operation.userId, true);
            else await lockVerifiedUser(tx, operation.userId, operation.role);
            if (operation.kind === 'request_tuition_funding' && !await tx.tutoring_requests.findFirst({
              where: { id: operation.input.requestId, learner_id: operation.userId, source_type: 'direct' }, select: { id: true },
            })) throw new NotFoundException('Direct request not found');
            if (operation.kind === 'class_application_acceptance' && !await tx.class_posts.findFirst({
              where: { id: operation.input.classId, learner_id: operation.userId }, select: { id: true },
            })) throw new NotFoundException('Class not found');
            if (operation.kind === 'class_offer_acceptance' && !await tx.commercial_offers.findFirst({
              where: { id: operation.input.offerId, learner_user_id: operation.userId }, select: { id: true },
            })) throw new NotFoundException('Offer not found');
          }, () => work(tx));
      }, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const code=databaseErrorCode(error);
      if (code === 'TF001') throw new BadRequestException({ code: 'INVALID_FINANCIAL_INPUT', message: 'Request tuition is outside its valid range' });
      if (code === 'TF002') throw new ForbiddenException({ code: 'FINANCIAL_ELIGIBILITY_REQUIRED', message: 'Request participants are not eligible for funding or matching' });
      if (code === 'TF003') throw new NotFoundException('Request not found');
      if (code === 'TF005') throw new ConflictException({ code: 'INSUFFICIENT_BALANCE', message: 'Available balance must cover every class session' });
      if (code === 'TF004') throw new ConflictException({ code: 'TUITION_NOT_FUNDED', message: 'Class tuition reservation is missing, stale or incomplete' });
      if (code === 'TF008') throw new ConflictException({ code: 'PRE_MATCH_FUNDING_REQUIRED', message: 'Tuition must be funded before the class is matched' });
      if (code === 'TF009') throw new ConflictException({ code: 'FUNDING_EXPIRED', message: 'Tuition reservation has expired' });
      if (code === 'TF010') throw new ConflictException({ code: 'INVALID_REQUEST_STATE', message: 'Request no longer satisfies its tuition contract' });
      if (typeof code === 'string' && ['23505', '23P01', '40001', '40P01', 'P2002', 'P2034'].includes(code)) {
        throw new ConflictException('Class or session changed; reload before retrying');
      }
      if (typeof code === 'string' && ['23514', '23503', 'P0001', 'P2003', 'P2004'].includes(code)) {
        throw new ConflictException('Class, price or schedule no longer satisfies its fixed contract');
      }
      throw new ServiceUnavailableException('Class operation unavailable',{cause:error});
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
    if (!minutes || !ids.length || new Set(ids).size !== ids.length || slots.length !== ids.length || slots.some((slot) =>
      slot.starts_at <= new Date() || (slot.ends_at.getTime() - slot.starts_at.getTime()) < minutes * 60000)) {
      throw new ConflictException('Selected published slots are unavailable or shorter than the offering');
    }
    return slots.map(slot => ({ ...slot, ends_at: new Date(slot.starts_at.getTime() + minutes * 60000) }));
  }

  async createOffering(userId: string, input: CreateOfferingDto) {
    const fee = creatorFee(input.feePerSessionMinor);
    return this.transaction(async (tx) => {
      const tutor = input.status === 'draft' ? await this.lockOfferingOwner(tx, userId) : await this.lockTutor(tx, userId, true);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      await this.discipline(tx, input.disciplineId);
      await this.offeringLevels(tx, input.disciplineId, input.educationLevelIds ?? []);
      const row = await tx.tutor_offerings.create({ data: {
        tutor_id: tutor.id, discipline_id: input.disciplineId, title: input.title, description: input.description,
        session_minutes: input.sessionMinutes, status: 'draft', fee_minor: null,
        tutor_offering_formats: { create: input.formats.map((format) => ({ format })) },
        ...(input.educationLevelIds?.length ? { tutor_offering_education_levels: { create: input.educationLevelIds.map(education_level_id => ({ education_level_id })) } } : {}),
      }, select: { id: true, status: true } });
      await tx.$executeRaw`INSERT INTO public.class_listing_prices (tutor_offering_id, fee_per_session_minor, currency)
        VALUES (${row.id}::uuid, ${fee}::bigint, 'VND')`;
      if (input.schedule) await tx.$queryRaw`SELECT tnm_private.set_offering_schedule(${row.id}::uuid,${JSON.stringify(input.schedule)}::jsonb)`;
      if (input.status !== 'draft') await tx.tutor_offerings.update({ where: { id: row.id }, data: { status: 'active' }, select: { id: true } });
      return { ...row, status: input.status ?? 'active', feePerSessionMinor: fee.toString(), currency: 'VND' };
    }, { userId, role: 'tutor', kind: 'tutor_class', input, draft: input.status === 'draft' });
  }

  private async lockOfferingOwner(tx: Tx, userId: string) {
    await lockActiveActor(tx, { userId, role: 'tutor' });
    const tutor = await tx.tutor_profiles.findUnique({ where: { user_id: userId }, select: { id: true } });
    if (!tutor) throw new NotFoundException('Tutor profile not found');
    await tx.$queryRaw`SELECT id FROM public.tutor_profiles WHERE id=${tutor.id}::uuid FOR UPDATE`;
    return tutor;
  }

  private async offeringLevels(tx: Tx, disciplineId: string, ids: string[]) {
    if (!ids.length) return;
    const discipline = await tx.disciplines.findFirst({ where: { id: disciplineId, is_active: true }, select: { level_scheme: true } });
    if (!discipline || !['academic', 'mixed'].includes(discipline.level_scheme)) throw new BadRequestException('Discipline does not support education levels');
    const levels = await tx.education_levels.findMany({ where: { id: { in: ids }, is_active: true, is_selectable: true }, select: { id: true } });
    if (levels.length !== ids.length || new Set(ids).size !== ids.length) throw new BadRequestException('Education levels must be active selectable catalog entries');
  }

  async offeringDetail(userId: string, id: string) {
    const row = await this.prisma.tutor_offerings.findFirst({ where: { id, tutor_profiles: { user_id: userId } }, select: {
      id: true, title: true, description: true, discipline_id: true, session_minutes: true, status: true, created_at: true, updated_at: true,
      disciplines: { select: { name: true } }, tutor_offering_formats: { select: { format: true } },
      tutor_offering_education_levels: { select: { education_level_id: true, education_levels: { select: { name: true } } } },
      class_listing_prices: { select: { fee_per_session_minor: true, currency: true } },
    } });
    if (!row) throw new NotFoundException('Offering not found');
    const { class_listing_prices: price, ...offering } = row;
    return { ...offering, feePerSessionMinor: price?.fee_per_session_minor.toString() ?? null, currency: price?.currency ?? null };
  }

  async patchOffering(userId: string, id: string, input: PatchOfferingDto) {
    if (!Object.keys(input).length) throw new BadRequestException('Offering update cannot be empty');
    return this.transaction(async tx => {
      const tutor = await this.lockOfferingOwner(tx, userId);
      const rows = await tx.$queryRaw<Array<{ id: string; status: string; discipline_id: string }>>`
        SELECT id,status,discipline_id FROM public.tutor_offerings WHERE id=${id}::uuid AND tutor_id=${tutor.id}::uuid FOR UPDATE`;
      const row = rows[0];
      if (!row) throw new NotFoundException('Offering not found');
      if (row.status !== 'draft') throw new ConflictException('Only draft offering content may be edited; published tuition and contract are immutable');
      const disciplineId = input.disciplineId ?? row.discipline_id;
      await this.discipline(tx, disciplineId);
      const levels = input.educationLevelIds ?? (await tx.tutor_offering_education_levels.findMany({ where: { offering_id: id }, select: { education_level_id: true } })).map(level => level.education_level_id);
      await this.offeringLevels(tx, disciplineId, levels);
      if (input.educationLevelIds !== undefined) {
        await tx.$executeRaw`DELETE FROM public.tutor_offering_education_levels WHERE offering_id=${id}::uuid`;
        // Change the discipline after removing associations that its old scheme may reject.
      }
      await tx.tutor_offerings.update({ where: { id }, data: {
        ...(input.disciplineId !== undefined ? { discipline_id: input.disciplineId } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.sessionMinutes !== undefined ? { session_minutes: input.sessionMinutes } : {}),
      }, select: { id: true } });
      if (input.educationLevelIds !== undefined) for (const level of input.educationLevelIds) {
        await tx.$executeRaw`INSERT INTO public.tutor_offering_education_levels (offering_id,education_level_id) VALUES (${id}::uuid,${level}::uuid)`;
      }
      if (input.formats !== undefined) {
        await tx.$executeRaw`DELETE FROM public.tutor_offering_formats WHERE offering_id=${id}::uuid`;
        for (const format of input.formats) await tx.$executeRaw`INSERT INTO public.tutor_offering_formats (offering_id,format) VALUES (${id}::uuid,${format})`;
      }
      if (input.schedule) {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
        await tx.$queryRaw`SELECT tnm_private.set_offering_schedule(${id}::uuid,${JSON.stringify(input.schedule)}::jsonb)`;
      }
      return { id, status: 'draft' };
    });
  }

  async publishOffering(userId: string, id: string) {
    return this.transaction(async tx => {
      const tutor = await this.lockTutor(tx, userId, true);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const rows = await tx.$queryRaw<Array<{ id: string; status: string; discipline_id: string; session_minutes: number | null }>>`
        SELECT id,status,discipline_id,session_minutes FROM public.tutor_offerings WHERE id=${id}::uuid AND tutor_id=${tutor.id}::uuid FOR UPDATE`;
      const row = rows[0];
      if (!row) throw new NotFoundException('Offering not found');
      if (row.status === 'active') return { id, status: 'active' };
      if (row.status !== 'draft') throw new ConflictException('Only draft offerings can be published');
      await this.discipline(tx, row.discipline_id);
      await this.offeringLevels(tx, row.discipline_id, (await tx.tutor_offering_education_levels.findMany({ where: { offering_id: id }, select: { education_level_id: true } })).map(level => level.education_level_id));
      if (!row.session_minutes || !(await tx.tutor_offering_formats.count({ where: { offering_id: id } }))) throw new ConflictException('Offering requires duration and formats');
      await this.price(tx, null, id);
      return tx.tutor_offerings.update({ where: { id }, data: { status: 'active' }, select: { id: true, status: true } });
    });
  }

  async createClass(userId: string, input: CreateClassDto) {
    const fee = creatorFee(input.feePerSessionMinor);
    return this.transaction(async (tx) => {
      const slots = input.schedule ? expandFourWeekSchedule({timezone:input.schedule.timezone,weeklySlots:input.schedule.slots.map(slot=>({...slot,sessionMinutes:input.sessionMinutes}))},new Date()).map(slot=>({starts_at:slot.startsAt,ends_at:slot.endsAt})) : this.validateSlots(input.slots, input.sessionMinutes);
      await lockVerifiedUser(tx, userId, 'learner');
      await this.discipline(tx, input.disciplineId);
      await this.offeringLevels(tx, input.disciplineId, input.educationLevelIds ?? []);
      const address = await this.address(tx, userId, input.format, input.addressId);
      const row = await tx.class_posts.create({ data: {
        learner_id: userId, discipline_id: input.disciplineId, title: input.title, learning_goal: input.learningGoal,
        format: input.format, address_id: address?.id, session_minutes: input.sessionMinutes,
        budget_mode: 'fixed', budget_min_minor: fee, budget_max_minor: fee, allow_negotiation: false,
        class_post_schedule_slots: { create: slots },
        ...(input.educationLevelIds?.length ? { class_post_education_levels: { create: input.educationLevelIds.map(education_level_id => ({ education_level_id })) } } : {}),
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
      await this.classExpertise(tx, post, tutor.id, input.offeringId);
      const availabilityWarnings = await this.classAvailability(tx, post.id, tutor.id);
      const price = await this.price(tx, classId, null);
      const setting = await tx.platform_settings.findUnique({ where: { key: 'platform_fee_bps' }, select: { value: true } });
      if (!setting || typeof setting.value !== 'number' || !Number.isInteger(setting.value) || setting.value < 0 || setting.value > 10000) {
        throw new ServiceUnavailableException('Platform fee snapshot configuration unavailable');
      }
      const row = await tx.class_applications.create({ data: {
        class_post_id: classId, tutor_id: tutor.id, offering_id: input.offeringId, cover_note: input.coverNote,
        proposed_fee_minor: price.fee_per_session_minor, currency: price.currency, platform_fee_bps_snapshot: setting.value,
      }, select: { id: true, status: true } });
      return { ...row, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency, availabilityWarnings };
    }, { userId, role: 'tutor', kind: 'class_application', input, resourceId: classId });
  }

  async createRequest(userId: string, input: CreateClassRequestDto) {
    return this.transaction(async (tx) => {
      const found = await this.offering(tx, input.offeringId);
      await this.lockTutor(tx, found.tutor_id, false, userId);
      const offering = await this.offering(tx, input.offeringId, found.tutor_id);
      if (!await tx.tutor_offering_formats.findUnique({ where: { offering_id_format: { offering_id: offering.id, format: input.format } }, select: { offering_id: true } })) {
        throw new BadRequestException('Format is not offered by this class');
      }
      const proposalIds = input.scheduleSlotIds ?? input.availabilitySlotIds;
      if (!proposalIds?.length || new Set(proposalIds).size !== proposalIds.length) throw new BadRequestException('Select independent offering schedule proposals');
      const [proposal] = await tx.$queryRaw<Array<{data:{timezone:string;weeklySlots:Array<{id:string;weekday:number;startsAt:string;sessionMinutes:number}>}|null}>>`SELECT tnm_private.offering_schedule_public(${offering.id}::uuid) AS data`;
      const selected = proposal?.data?.weeklySlots.filter(slot=>proposalIds.includes(slot.id)) ?? [];
      if (selected.length !== proposalIds.length) throw new ConflictException({code:'OFFERING_SCHEDULE_REQUIRED',message:'Selected schedule must belong to this offering; legacy global availability is not bookable'});
      const slots = expandFourWeekSchedule({timezone:proposal!.data!.timezone,weeklySlots:selected.map(slot=>({...slot,sourceId:slot.id}))},new Date());
      const address = await this.address(tx, userId, input.format, input.addressId);
      const price = await this.price(tx, null, offering.id);
      const levels = await tx.tutor_offering_education_levels.findMany({ where: { offering_id: offering.id }, select: { education_level_id: true } });
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: offering.tutor_id, offering_id: offering.id, discipline_id: offering.discipline_id,
        source_type: 'direct', goal: input.goal, address_id: address?.id, ...price,
        request_formats: { create: { format: input.format } },
        request_levels: { create: levels.map(({ education_level_id }) => ({ education_level_id })) },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.startsAt, ends_at: slot.endsAt })) },
      }, select: { id: true, status: true } });
      // Unpaid direct requests remain pending. Funding requires a separate,
      // explicit Learner-authorized operation; creation never debits a wallet.
      return { ...request, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
    }, { userId, role: 'learner', kind: 'direct_request', input });
  }

  async fundPendingRequest(userId: string, requestId: string, operationId: string) {
    const id = requestId.toLowerCase();
    return this.transaction(async tx => {
      const found = await tx.tutoring_requests.findFirst({
        where: { id, learner_id: userId, source_type: 'direct' }, select: { tutor_id: true, learner_id: true },
      });
      if (!found || found.learner_id !== userId) throw new NotFoundException('Direct request not found');
      await this.lockTutor(tx, found.tutor_id, false, userId);
      await tx.$queryRaw`SELECT id FROM public.tutoring_requests WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.tutoring_requests.findUniqueOrThrow({ where: { id } });
      if (row.learner_id !== userId || row.source_type !== 'direct') throw new NotFoundException('Direct request not found');
      if (row.status !== 'pending') throw new ConflictException({ code: row.status==='accepted'?'REQUEST_ALREADY_MATCHED':'INVALID_REQUEST_STATE', message: 'Only a pending direct request can be funded' });
      return this.reserveTuition(tx, id);
    }, { userId, role: 'learner', kind: 'request_tuition_funding', input: { operationId, requestId: id } });
  }

  async acceptApplication(userId: string, classId: string, applicationId: string, consent: LearnerFundingConsentDto) {
    if (consent?.paymentConsent !== true) throw new BadRequestException('Explicit tuition payment consent is required');
    return this.transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const candidate = await tx.class_applications.findFirst({ where: { id: applicationId, class_post_id: classId }, select: { tutor_id: true } });
      if (!candidate) throw new NotFoundException('Application not found');
      await this.lockTutor(tx, candidate.tutor_id, false, userId);
      const post = await this.lockClass(tx, classId, userId);
      await tx.$queryRaw`SELECT id FROM public.class_applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const application = await tx.class_applications.findUniqueOrThrow({ where: { id: applicationId } });
      const existing = await tx.tutoring_requests.findFirst({ where: { class_application_id: applicationId }, select: { id: true, status: true, fee_per_session_minor: true, currency: true } });
      if (existing?.status === 'accepted') {
        await this.assertTuitionReserved(tx, existing.id);
        return this.presentRequest(existing);
      }
      if (post.status !== 'open' || post.moderation_status !== 'approved' || application.status !== 'submitted' ||
          post.selected_application_id || (post.expires_at && post.expires_at <= new Date())) {
        throw new ConflictException('Class/application cannot be accepted');
      }
      const price = await this.price(tx, classId, null);
      if (application.proposed_fee_minor !== price.fee_per_session_minor || application.currency !== price.currency) {
        throw new ConflictException('Application does not accept creator tuition');
      }
      await this.classExpertise(tx, post, application.tutor_id, application.offering_id ?? undefined);
      await this.classAvailability(tx, post.id, application.tutor_id);
      const levels = await tx.class_post_education_levels.findMany({ where: { class_post_id: post.id }, select: { education_level_id: true } });
      const slots = await tx.class_post_schedule_slots.findMany({ where: { class_post_id: classId }, orderBy: { starts_at: 'asc' } });
      if (!slots.length || slots.some((slot) => slot.starts_at <= new Date())) throw new ConflictException('Class sessions are unavailable');
      // Existing source-integrity triggers require selection before inserting the
      // pending request. These writes remain uncommitted and roll back if funding fails.
      await tx.class_applications.update({ where: { id: applicationId }, data: { status: 'selected', selected_at: new Date() } });
      await tx.class_posts.update({ where: { id: classId }, data: { selected_application_id: applicationId } });
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: application.tutor_id, source_type: 'class_application',
        class_post_id: classId, class_application_id: applicationId, offering_id: application.offering_id,
        discipline_id: post.discipline_id, address_id: post.address_id, goal: post.learning_goal, ...price,
        request_formats: { create: { format: post.format } },
        request_levels: { create: levels.map(({ education_level_id }) => ({ education_level_id })) },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at, source_class_post_schedule_slot_id: slot.id })) },
      }, select: { id: true } });
      await this.reserveTuition(tx, request.id);
      const result = await this.confirm(tx, request.id);
      await tx.class_posts.update({ where: { id: classId }, data: { status: 'matched' } });
      return result;
    }, { userId, role: 'learner', kind: 'class_application_acceptance', input: { operationId:consent.operationId,paymentConsent:consent.paymentConsent,classId,applicationId } });
  }

  async acceptRequest(userId: string, requestId: string) {
    return this.transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const found = await tx.tutoring_requests.findFirst({ where: { id: requestId }, select: { tutor_id: true, learner_id: true, source_type: true } });
      if (!found || found.source_type !== 'direct') throw new NotFoundException('Direct request not found');
      const tutor = await this.lockTutor(tx, userId, true, found.learner_id);
      if (tutor.id !== found.tutor_id) throw new NotFoundException('Request not found');
      return this.confirm(tx, requestId);
    });
  }

  async createOffer(userId: string, input: CreateClassOfferDto) {
    return this.transaction(tx => this.createOfferInTransaction(tx, userId, input), { userId, role: 'tutor', kind: 'class_offer', input });
  }

  async createOfferInTransaction(tx: Tx, userId: string, input: CreateClassOfferDto) {
      const messageQuery = { where: { id: input.sourceMessageId, sender_id: userId, type: 'custom_offer', deleted_at: null },
        select: { id: true, conversation_id: true, conversations: { select: { kind: true, closed_at: true, class_post_id: true,
          conversation_participants: { where: { left_at: null }, select: { user_id: true, users: { select: { role: true } } } } } } } } as const;
      const message = await tx.messages.findFirst(messageQuery);
      const participants = message?.conversations.conversation_participants ?? [];
      const learners = participants.filter((item) => item.users.role === 'learner');
      if (!message || message.conversations.kind !== 'tutoring' || participants.length !== 2 || learners.length !== 1 || !participants.some((item) => item.user_id === userId && item.users.role === 'tutor')) {
        throw new NotFoundException('Owned tutoring offer message not found');
      }
      const learnerId = learners[0].user_id;
      const tutor = await this.lockTutor(tx, userId, true, learnerId);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      await tx.$queryRaw`SELECT id FROM public.conversations WHERE id=${message.conversation_id}::uuid FOR UPDATE`;
      const lockedMessage = await tx.messages.findFirst(messageQuery);
      const lockedParticipants = lockedMessage?.conversations.conversation_participants ?? [];
      if (!lockedMessage || lockedMessage.conversations.kind !== 'tutoring' ||
        lockedParticipants.length !== 2 || !lockedParticipants.some(item => item.user_id === learnerId && item.users.role === 'learner') ||
        !lockedParticipants.some(item => item.user_id === userId && item.users.role === 'tutor')) throw new NotFoundException('Owned tutoring offer message not found');
      if (lockedMessage.conversations.closed_at) throw new ConflictException('Conversation is closed');
      const classId = lockedMessage.conversations.class_post_id;
      const post = classId ? await this.lockClass(tx, classId, learnerId) : null;
      if (post && (post.status !== 'open' || post.moderation_status !== 'approved' || post.selected_application_id ||
          (post.expires_at && post.expires_at <= new Date()))) throw new ConflictException('Class is unavailable');
      const offering = input.offeringId ? await this.offering(tx, input.offeringId, tutor.id, post?.discipline_id) : null;
      if (post) {
        await this.classExpertise(tx, post, tutor.id, input.offeringId);
        await this.classAvailability(tx, post.id, tutor.id);
      }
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
        offer_session_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at,
          ...(!post ? { source_tutor_availability_slot_id: slot.id } : {}) })) },
      }, select: { id: true, status: true } });
      return { ...row, feePerSessionMinor: price.fee_per_session_minor.toString(), currency: price.currency };
  }

  async acceptOffer(userId: string, offerId: string, consent: LearnerFundingConsentDto) {
    if (consent?.paymentConsent !== true) throw new BadRequestException('Explicit tuition payment consent is required');
    return this.transaction(async (tx) => {
      const found = await tx.commercial_offers.findFirst({ where: { id: offerId, learner_user_id: userId }, select: { tutor_user_id: true, class_post_id: true } });
      if (!found) throw new NotFoundException('Offer not found');
      const tutor = await this.lockTutor(tx, found.tutor_user_id, true, userId);
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const post = found.class_post_id ? await this.lockClass(tx, found.class_post_id, userId) : null;
      await tx.$queryRaw`SELECT id FROM public.commercial_offers WHERE id = ${offerId}::uuid FOR UPDATE`;
      const offer = await tx.commercial_offers.findUniqueOrThrow({ where: { id: offerId } });
      const existing = await tx.tutoring_requests.findFirst({ where: { commercial_offer_id: offerId }, select: { id: true, status: true, fee_per_session_minor: true, currency: true } });
      if (existing?.status === 'accepted') {
        await this.assertTuitionReserved(tx, existing.id);
        return this.presentRequest(existing);
      }
      if (offer.status !== 'pending' || (offer.expires_at && offer.expires_at <= new Date()) ||
          (post && (post.status !== 'open' || post.moderation_status !== 'approved' || post.selected_application_id ||
          (post.expires_at && post.expires_at <= new Date())))) throw new ConflictException('Offer cannot be accepted');
      const price = await this.price(tx, offer.class_post_id, offer.offering_id);
      if (price.fee_per_session_minor !== offer.fee_per_session_minor || price.currency !== offer.currency) throw new ConflictException('Offer tuition differs from class');
      if (post) {
        await this.classExpertise(tx, post, tutor.id, offer.offering_id ?? undefined);
        await this.classAvailability(tx, post.id, tutor.id);
      } else await this.offering(tx, offer.offering_id!, tutor.id);
      const levels = post
        ? await tx.class_post_education_levels.findMany({ where: { class_post_id: post.id }, select: { education_level_id: true } })
        : await tx.tutor_offering_education_levels.findMany({ where: { offering_id: offer.offering_id! }, select: { education_level_id: true } });
      const slots = await tx.offer_session_slots.findMany({ where: { offer_id: offerId }, orderBy: { starts_at: 'asc' } });
      if (!slots.length || slots.length !== offer.sessions_count || slots.some((slot) => slot.starts_at <= new Date())) throw new ConflictException('Offer schedule is unavailable');
      // The source must be accepted for its pending Request FK contract. Funding
      // failure aborts this same transaction, including this uncommitted status.
      await tx.commercial_offers.update({ where: { id: offerId }, data: { status: 'accepted', accepted_at: new Date() } });
      const request = await tx.tutoring_requests.create({ data: {
        learner_id: userId, tutor_id: tutor.id, source_type: 'chat_offer', commercial_offer_id: offerId,
        class_post_id: offer.class_post_id, offering_id: offer.offering_id, discipline_id: offer.discipline_id, address_id: offer.address_id, ...price,
        request_formats: { create: { format: offer.format! } },
        request_levels: { create: levels.map(({ education_level_id }) => ({ education_level_id })) },
        request_schedule_slots: { create: slots.map((slot) => ({ starts_at: slot.starts_at, ends_at: slot.ends_at, source_offer_session_slot_id: slot.id })) },
      }, select: { id: true } });
      await this.reserveTuition(tx, request.id);
      const result = await this.confirm(tx, request.id);
      if (post) await tx.class_posts.update({ where: { id: post.id }, data: { status: 'matched' } });
      return result;
    }, { userId, role: 'learner', kind: 'class_offer_acceptance', input: { operationId:consent.operationId,paymentConsent:consent.paymentConsent,offerId } });
  }

  private async lockTerminalParticipants(tx: Tx, userId: string, role: 'learner' | 'tutor', tutorId: string, learnerId: string) {
    const tutor = await tx.tutor_profiles.findUnique({ where: { id: tutorId }, select: { user_id: true } });
    if (!tutor || (role === 'learner' ? learnerId !== userId : tutor.user_id !== userId)) {
      throw new NotFoundException('Relationship not found');
    }
    for (const participant of [...new Set([learnerId, tutor.user_id])].sort()) {
      if (participant === userId) await lockVerifiedUser(tx, userId, role);
      else await tx.$queryRaw`SELECT id FROM public.users WHERE id = ${participant}::uuid FOR UPDATE`;
    }
    await tx.$queryRaw`SELECT id FROM public.tutor_profiles WHERE id = ${tutorId}::uuid FOR UPDATE`;
  }

  async terminateRequest(userId: string, role: 'learner' | 'tutor', id: string) {
    return this.transaction(async tx => {
      // The terminal-status trigger releases only an unbound pending reservation.
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${userId},true)`;
      const found = await tx.tutoring_requests.findFirst({ where: { id }, select: { tutor_id: true, learner_id: true, source_type: true } });
      if (!found || found.source_type !== 'direct') throw new NotFoundException('Direct request not found');
      await this.lockTerminalParticipants(tx, userId, role, found.tutor_id, found.learner_id);
      await tx.$queryRaw`SELECT id FROM public.tutoring_requests WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.tutoring_requests.findUniqueOrThrow({ where: { id } });
      const status = role === 'learner' ? 'cancelled' : 'rejected';
      // Availability reconciliation already closed this request and released any hold.
      if (row.status === status || row.status === 'schedule_conflict') return this.presentRequest(row);
      if (row.status !== 'pending') throw new ConflictException('Only a pending direct request can be declined');
      await tx.tutoring_requests.update({ where: { id }, data: {
        status, ...(role === 'learner' ? { cancelled_at: new Date() } : { rejected_at: new Date() }),
      } });
      return this.presentRequest({ ...row, status });
    });
  }

  async terminateApplication(userId: string, role: 'learner' | 'tutor', classId: string, id: string) {
    return this.transaction(async tx => {
      const found = await tx.class_applications.findFirst({ where: { id, class_post_id: classId }, select: { tutor_id: true } });
      const post = await tx.class_posts.findFirst({ where: { id: classId }, select: { learner_id: true } });
      if (!found || !post) throw new NotFoundException('Application not found');
      await this.lockTerminalParticipants(tx, userId, role, found.tutor_id, post.learner_id);
      const listing = await this.lockClass(tx, classId);
      await tx.$queryRaw`SELECT id FROM public.class_applications WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.class_applications.findUniqueOrThrow({ where: { id } });
      const status = role === 'learner' ? 'rejected' : 'withdrawn';
      if (row.status === status) return { id, status };
      if (row.status !== 'submitted' || listing.selected_application_id === id) throw new ConflictException('Only a submitted application can be declined');
      return tx.class_applications.update({ where: { id }, data: {
        status, ...(role === 'tutor' ? { withdrawn_at: new Date() } : {}),
      }, select: { id: true, status: true } });
    });
  }

  async editClassText(userId: string, id: string, input: EditClassTextDto) {
    if (input.title === undefined && input.learningGoal === undefined) throw new BadRequestException('Editable text is required');
    return this.transaction(async tx => {
      await lockVerifiedUser(tx, userId, 'learner');
      const listing = await this.lockClass(tx, id, userId);
      if (listing.status !== 'open' || listing.moderation_status !== 'pending' || listing.selected_application_id) {
        throw new ConflictException('Only an unmatched listing awaiting moderation can be edited');
      }
      const [application, request, offer, escrow] = await Promise.all([
        tx.class_applications.findFirst({ where: { class_post_id: id }, select: { id: true } }),
        tx.tutoring_requests.findFirst({ where: { class_post_id: id }, select: { id: true } }),
        tx.commercial_offers.findFirst({ where: { class_post_id: id }, select: { id: true } }),
        tx.escrows.findFirst({ where: { class_post_id: id }, select: { id: true } }),
      ]);
      if (application || request || offer || escrow) throw new ConflictException('Listing already has relationship history');
      return tx.class_posts.update({ where: { id }, data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.learningGoal !== undefined ? { learning_goal: input.learningGoal } : {}),
      }, select: { id: true, title: true, learning_goal: true, status: true, moderation_status: true } });
    });
  }

  async archiveOffering(userId: string, id: string) {
    return this.transaction(async tx => {
      const tutor = await this.lockOfferingOwner(tx, userId);
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id, status FROM public.tutor_offerings WHERE id = ${id}::uuid AND tutor_id = ${tutor.id}::uuid FOR UPDATE`;
      if (!rows[0]) throw new NotFoundException('Offering not found');
      if (rows[0].status === 'archived') return rows[0];
      return tx.tutor_offerings.update({ where: { id }, data: { status: 'archived' }, select: { id: true, status: true } });
    });
  }

  private presentRequest(row: { id: string; status: string } & Price) {
    return { id: row.id, status: row.status, feePerSessionMinor: row.fee_per_session_minor.toString(), currency: row.currency };
  }

  private async classExpertise(tx: Tx, post: { id: string; discipline_id: string; format: string }, tutorId: string, offeringId?: string) {
    // An optional offering reference must not bypass expertise validation. Legacy
    // nullable references may use any current matching offering without changing
    // their stored contract; an explicit reference must match that exact offering.
    const levels = await tx.class_post_education_levels.findMany({ where: { class_post_id: post.id }, select: { education_level_id: true } });
    const matching = await tx.tutor_offerings.findFirst({ where: {
      ...(offeringId ? { id: offeringId } : {}), tutor_id: tutorId, discipline_id: post.discipline_id, status: 'active',
      tutor_offering_formats: { some: { format: post.format } },
      AND: levels.map(({ education_level_id }) => ({ tutor_offering_education_levels: { some: { education_level_id } } })),
    }, select: { id: true } });
    if (!matching) throw new ConflictException('No published offering matches this class subject, education levels and format');
  }

  private async classAvailability(tx: Tx, classId: string, tutorId: string) {
    const slots = await tx.class_post_schedule_slots.findMany({ where: { class_post_id: classId }, orderBy: { starts_at: 'asc' } });
    const availability = await tx.tutor_availability_slots.findMany({ where: { tutor_id: tutorId, status: 'available' }, orderBy: { starts_at: 'asc' } });
    if (!slots.length || slots.some(slot => slot.starts_at <= new Date() || !availability.some(free => free.starts_at <= slot.starts_at && free.ends_at >= slot.ends_at))) {
      throw new ConflictException('Current Tutor availability must contain every Learner session; outside-availability policy is unresolved');
    }
    return availability.filter(free => slots.some(slot => free.starts_at < slot.ends_at && free.ends_at > slot.starts_at))
      .map(free => ({ slotId: free.id, startsAt: free.starts_at.toISOString(), endsAt: free.ends_at.toISOString(),
        code: 'ENTIRE_AVAILABILITY_SLOT_INVALIDATED', message: 'Acceptance invalidates this entire free slot; remaining time is not reopened automatically.' }));
  }

  private async reserveTuition(tx: Tx, requestId: string) {
    // SQL derives fee × every immutable request slot and locks the wallet. Only
    // the Learner actor may authorize a debit; Tutor acceptance never calls this.
    const rows = await tx.$queryRaw<Array<{ result: RequestTuitionFunding }>>`SELECT tnm_private.reserve_request_tuition(${requestId}::uuid) AS result`;
    const result = rows[0]?.result;
    if (!result || result.requestId !== requestId || result.fundingStatus !== 'reserved' || result.currency !== 'VND' ||
        typeof result.amountMinor !== 'string' || !/^[1-9]\d{0,18}$/.test(result.amountMinor) ||
        BigInt(result.amountMinor) > 9223372036854775807n || !Number.isInteger(result.sessionCount) || result.sessionCount <= 0 ||
        typeof result.expiresAt !== 'string' || !Number.isFinite(new Date(result.expiresAt).getTime())) {
      throw new ServiceUnavailableException('Tuition reservation response unavailable');
    }
    return result;
  }

  private async assertTuitionReserved(tx: Tx, requestId: string) {
    // Missing primitive, absent/partial funding or mismatched snapshots must throw.
    await tx.$queryRaw`SELECT tnm_private.assert_request_tuition_reserved(${requestId}::uuid)::text`;
  }

  private async confirm(tx: Tx, requestId: string) {
    await tx.$queryRaw`SELECT id FROM public.tutoring_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const request = await tx.tutoring_requests.findUniqueOrThrow({ where: { id: requestId }, include: { request_formats: true } });
    if (request.status === 'accepted') {
      await this.assertTuitionReserved(tx, requestId);
      return this.presentRequest(request);
    }
    if (request.status !== 'pending') throw new ConflictException('Request is not pending');
    const price = await this.price(tx, request.class_post_id, request.offering_id);
    if (request.fee_per_session_minor !== price.fee_per_session_minor || request.currency !== price.currency) throw new ConflictException('Request price differs from class');
    const format = request.request_formats[0]?.format;
    if (request.request_formats.length !== 1 || !format) throw new ConflictException('Request requires one fixed teaching format');
    const address = await this.address(tx, request.learner_id, format, request.address_id);
    if (request.offering_id) await this.offering(tx, request.offering_id, request.tutor_id);
    const levels = await tx.request_levels.findMany({ where: { request_id: requestId }, select: { education_level_id: true }, orderBy: { education_level_id: 'asc' } });
    const slots = await tx.request_schedule_slots.findMany({ where: { request_id: requestId }, orderBy: { starts_at: 'asc' } });
    if (!slots.length || slots.some((slot) => slot.status !== 'proposed' || slot.starts_at <= new Date())) throw new ConflictException('Request sessions are unavailable');
    // Never create even the first confirmed slot until ALL tuition is held.
    // This only verifies the existing Learner authorization, even for a Tutor actor.
    await this.assertTuitionReserved(tx, requestId);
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
        education_level_ids_snapshot: levels.map(level => level.education_level_id),
        education_level_id: levels.length === 1 ? levels[0].education_level_id : null,
        starts_at: slot.starts_at, ends_at: slot.ends_at, format, address_snapshot: address?.address_line,
        fee_per_session_minor: request.fee_per_session_minor, currency: request.currency,
      }, select: { id: true } });
      // Confirmation triggers invalidate overlapping availability; leave source slots untouched here.
    }
    // Allocate the existing hold across every lesson/escrow without a second debit.
    // Any failure rolls back slots, lessons, reservation and acceptance together.
    await tx.$queryRaw`SELECT tnm_private.bind_request_tuition(${requestId}::uuid)::text`;
    await tx.tutoring_requests.update({ where: { id: requestId }, data: { status: 'accepted', accepted_at: new Date() } });
    return this.presentRequest({ ...request, status: 'accepted' });
  }
}
