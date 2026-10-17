import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { dateRange, pageResult, pagination, PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateInvitationDto, CreateMessageDto, StartConversationDto } from './message.dto.js';
import { ClassesService } from '../classes/classes.service.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import type { ConversationQueryDto } from './conversation-query.dto.js';

const messageSelect = {id:true,conversation_id:true,sender_id:true,type:true,body:true,created_at:true} satisfies Prisma.messagesSelect;
const transcriptSelect = {...messageSelect,commercial_offers_commercial_offers_source_message_id_conversation_idTomessages:{select:{
  id:true,status:true,class_post_id:true,offering_id:true,format:true,sessions_count:true,fee_per_session_minor:true,currency:true,
  offer_session_slots:{select:{starts_at:true,ends_at:true},orderBy:{starts_at:'asc'}}}}} satisfies Prisma.messagesSelect;
const membership = (userId: string) => ({kind:'tutoring',conversation_participants:{some:{user_id:userId,left_at:null}}});

@Injectable()
export class MessagingService {
  constructor(private readonly prisma: PrismaService, private readonly classes: ClassesService) {}

  private async lockPair(tx: Prisma.TransactionClient, actor: AuthPrincipal, otherId: string) {
    const otherUserId=otherId.toLowerCase();
    if (!['learner','tutor'].includes(actor.role) || actor.userId.toLowerCase() === otherUserId) throw new ForbiddenException('Learner and Tutor participants required');
    const other = await tx.public_users.findUnique({ where:{id:otherUserId},select:{role:true} });
    const otherRole = actor.role === 'learner' ? 'tutor' : 'learner';
    if (!other || other.role !== otherRole) throw new NotFoundException('Counterparty not found');
    for (const id of [actor.userId,otherUserId].sort()) await lockVerifiedUser(tx,id,id === actor.userId ? actor.role === 'tutor' ? 'tutor' : 'learner' : otherRole);
    const tutorUserId = actor.role === 'tutor' ? actor.userId : otherUserId;
    const tutors = await tx.$queryRaw<Array<{id:string;moderation_status:string}>>`
      SELECT id,moderation_status FROM public.tutor_profiles WHERE user_id=${tutorUserId}::uuid FOR UPDATE`;
    if (!tutors[0]) throw new NotFoundException('Tutor not found');
    if (tutors[0].moderation_status !== 'approved') throw new ConflictException('Tutor profile must be approved');
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
    return {learnerId:actor.role === 'learner' ? actor.userId : otherUserId,tutorUserId};
  }

  async start(actor: AuthPrincipal, input: StartConversationDto) {
    return this.prisma.$transaction(async tx=>{
      const authorize = async()=>{
        const pair = await this.lockPair(tx,actor,input.counterpartyUserId);
        if (input.classId) {
          const rows = await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM public.class_posts
            WHERE id=${input.classId}::uuid AND learner_id=${pair.learnerId}::uuid AND status='open'
            AND moderation_status='approved' AND selected_application_id IS NULL
            AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR UPDATE`;
          if (!rows[0]) throw new NotFoundException('Available owned class not found');
        }
      };
      return withMutationReceipt(tx,{userId:actor.userId,kind:'conversation_start',input},authorize,async()=>{
        await authorize();
        // Participant locks serialize creation of the same two-person context.
        const existing = await tx.conversations.findFirst({where:{kind:'tutoring',closed_at:null,class_post_id:input.classId ?? null,
          AND:[{conversation_participants:{some:{user_id:actor.userId,left_at:null}}},
            {conversation_participants:{some:{user_id:input.counterpartyUserId,left_at:null}}}],
          conversation_participants:{every:{user_id:{in:[actor.userId,input.counterpartyUserId]},left_at:null}}},
          select:{id:true,kind:true,class_post_id:true},orderBy:{created_at:'asc'}});
        if (existing) return existing;
        const rows = await tx.$queryRaw<Array<{id:string;kind:string;class_post_id:string|null}>>`
          INSERT INTO public.conversations(kind,class_post_id,tutor_user_id,learner_user_id)
          VALUES('tutoring',${input.classId ?? null}::uuid,${actor.role === 'tutor' ? actor.userId : input.counterpartyUserId}::uuid,
            ${actor.role === 'learner' ? actor.userId : input.counterpartyUserId}::uuid)
          RETURNING id,kind,class_post_id`;
        if (!rows[0]) throw new ConflictException('Conversation was not created');
        await tx.$executeRaw`INSERT INTO public.conversation_participants(conversation_id,user_id)
          VALUES(${rows[0].id}::uuid,${actor.userId}::uuid),(${rows[0].id}::uuid,${input.counterpartyUserId}::uuid)`;
        return rows[0];
      });
    },{maxWait:5000,timeout:15000});
  }

  async invite(actor: AuthPrincipal, id: string, input: CreateInvitationDto) {
    if (actor.role !== 'tutor') throw new ForbiddenException('Tutor invitation required');
    return this.prisma.$transaction(async tx=>{
      const authorize=async()=>{
        const conversation=await tx.conversations.findFirst({where:{id,...membership(actor.userId)},select:{
          conversation_participants:{where:{left_at:null},select:{user_id:true,users:{select:{role:true}}}}}});
        const participants=conversation?.conversation_participants ?? [];
        const learner=participants.find(p=>p.users.role === 'learner');
        if (participants.length !== 2 || !learner || !participants.some(p=>p.user_id === actor.userId && p.users.role === 'tutor')) {
          throw new NotFoundException('Tutoring conversation not found');
        }
        await this.lockPair(tx,actor,learner.user_id);
        const rows=await tx.$queryRaw<Array<{closed_at:Date|null}>>`SELECT closed_at FROM public.conversations
          WHERE id=${id}::uuid AND kind='tutoring' FOR UPDATE`;
        if (!rows[0]) throw new NotFoundException('Tutoring conversation not found');
        if (rows[0].closed_at) throw new ConflictException('Conversation is closed');
      };
      const receiptInput={operationId:input.operationId,conversationId:id,offeringId:input.offeringId,
        availabilitySlotIds:input.availabilitySlotIds,format:input.format,addressId:input.addressId};
      return withMutationReceipt(tx,{userId:actor.userId,kind:'fixed_invitation',input:receiptInput},authorize,async()=>{
        await authorize();
        const rows=await tx.$queryRaw<Array<{id:string;created_at:Date}>>`
          INSERT INTO public.messages(conversation_id,sender_id,type,body)
          VALUES(${id}::uuid,${actor.userId}::uuid,'custom_offer',NULL) RETURNING id,created_at`;
        if (!rows[0]) throw new ConflictException('Invitation message was not created');
        const offer=await this.classes.createOfferInTransaction(tx,actor.userId,{operationId:input.operationId,
          sourceMessageId:rows[0].id,offeringId:input.offeringId,availabilitySlotIds:input.availabilitySlotIds,
          format:input.format,addressId:input.addressId});
        await tx.conversations.update({where:{id},data:{last_message_at:rows[0].created_at}});
        return {messageId:rows[0].id,offerId:offer.id,status:offer.status,feePerSessionMinor:offer.feePerSessionMinor,currency:offer.currency};
      });
    },{maxWait:5000,timeout:15000});
  }

  async terminateInvitation(actor: AuthPrincipal, id: string) {
    if (!['learner','tutor'].includes(actor.role)) throw new ForbiddenException('Participant required');
    return this.prisma.$transaction(async tx=>{
      const found=await tx.commercial_offers.findFirst({where:{id,
        ...(actor.role==='learner' ? {learner_user_id:actor.userId} : {tutor_user_id:actor.userId})},
        select:{tutor_user_id:true,learner_user_id:true}});
      if (!found) throw new NotFoundException('Invitation not found');
      for (const userId of [found.tutor_user_id,found.learner_user_id].sort()) {
        if (userId===actor.userId) await lockVerifiedUser(tx,userId,actor.role==='tutor' ? 'tutor' : 'learner');
        else await tx.$queryRaw`SELECT id FROM public.users WHERE id=${userId}::uuid FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM public.tutor_profiles WHERE user_id=${found.tutor_user_id}::uuid FOR UPDATE`;
      await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
      const rows=await tx.$queryRaw<Array<{status:string}>>`SELECT status FROM public.commercial_offers WHERE id=${id}::uuid FOR UPDATE`;
      if (!rows[0]) throw new NotFoundException('Invitation not found');
      const status=actor.role==='learner' ? 'declined' : 'withdrawn';
      if (rows[0].status===status) return {id,status};
      if (rows[0].status!=='pending') throw new ConflictException('Only a pending invitation can be declined');
      if (actor.role==='learner') await tx.$executeRaw`
        UPDATE public.commercial_offers SET status='declined',declined_at=clock_timestamp() WHERE id=${id}::uuid`;
      else await tx.$executeRaw`UPDATE public.commercial_offers SET status='withdrawn' WHERE id=${id}::uuid`;
      return {id,status};
    },{maxWait:5000,timeout:15000});
  }

  async list(actor: AuthPrincipal, query: ConversationQueryDto) {
    const q = query.q?.trim().replace(/[\\%_]/g, value => '\\' + value);
    const rows = await this.prisma.conversations.findMany({where:{...membership(actor.userId),created_at:dateRange(query),
      ...(query.id ? { id:query.id } : {}),
      ...(q ? { AND:[{ OR:[
        {conversation_participants:{some:{user_id:{not:actor.userId},left_at:null,users:{display_name:{contains:q,mode:'insensitive' as const}}}}},
        {messages:{some:{deleted_at:null,type:{in:['text','custom_offer']},body:{contains:q,mode:'insensitive' as const}}}},
      ]}] } : {})},
      select:{id:true,kind:true,class_post_id:true,created_at:true,last_message_at:true,closed_at:true},
      orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)});
    return pageResult(rows,query);
  }

  async messages(actor: AuthPrincipal, id: string, query: PageQueryDto) {
    return this.prisma.$transaction(async tx=>{
      const conversation=await tx.conversations.findFirst({where:{id,...membership(actor.userId)},select:{id:true}});
      if(!conversation) throw new NotFoundException('Conversation not found');
      const rows=await tx.messages.findMany({where:{conversation_id:id,deleted_at:null,created_at:dateRange(query),
        type:{in:['text','custom_offer']}},select:transcriptSelect,orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)});
      return pageResult(rows.map(row=>{
        const {commercial_offers_commercial_offers_source_message_id_conversation_idTomessages:offer,...message}=row;
        return {...message,invitation:offer ? {...offer,fee_per_session_minor:offer.fee_per_session_minor.toString()} : null};
      }),query);
    },{isolationLevel:'RepeatableRead'});
  }

  async send(actor: AuthPrincipal, id: string, input: CreateMessageDto) {
    return this.prisma.$transaction(async tx=>{
      const authorize=async()=>{
        await lockActiveActor(tx,actor);
        const rows=await tx.$queryRaw<Array<{id:string;closed_at:Date|null}>>`
          SELECT c.id,c.closed_at FROM public.conversations c WHERE c.id=${id}::uuid AND c.kind='tutoring'
          AND EXISTS (SELECT 1 FROM public.conversation_participants p
            WHERE p.conversation_id=c.id AND p.user_id=${actor.userId}::uuid AND p.left_at IS NULL) FOR UPDATE OF c`;
        if(!rows[0]) throw new NotFoundException('Conversation not found');
        if(rows[0].closed_at) throw new ConflictException('Conversation is closed');
      };
      const receiptInput={operationId:input.operationId,text:input.text,conversationId:id};
      return withMutationReceipt(tx,{userId:actor.userId,kind:'chat_message',input:receiptInput},authorize,async()=>{
        await authorize();
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        const inserted=await tx.$queryRaw<Array<Prisma.messagesGetPayload<{select:typeof messageSelect}>>>`
          INSERT INTO public.messages(conversation_id,sender_id,type,body)
          VALUES(${id}::uuid,${actor.userId}::uuid,'text',${input.text.trim()})
          RETURNING id,conversation_id,sender_id,type,body,created_at`;
        const message=inserted[0];
        if(!message) throw new ConflictException('Message was not created');
        await tx.conversations.update({where:{id},data:{last_message_at:message.created_at}});
        return message;
      });
    },{maxWait:5000,timeout:15000});
  }
}
