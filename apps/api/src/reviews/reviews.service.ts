import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockVerifiedUser } from '../authorization/identity-verification.policy.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import { dateRange, pageResult, pagination, PageQueryDto } from '../common/read-api.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateReviewDto } from './review.dto.js';

const reviewSelect={id:true,rating:true,comment:true,created_at:true} satisfies Prisma.lesson_reviewsSelect;
const createdReviewSelect={...reviewSelect,lesson_id:true,moderation_status:true} satisfies Prisma.lesson_reviewsSelect;

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma:PrismaService) {}
  async list(tutorId:string,query:PageQueryDto,ownerId?:string) {
    const tutor=await this.prisma.tutor_profiles.findFirst({where:ownerId?{user_id:ownerId}:{id:tutorId,moderation_status:'approved',
      users_tutor_profiles_user_idTousers:{status:'active',identity_verification_status:'verified'}},select:{id:true,user_id:true}});
    if(!tutor) throw new NotFoundException('Tutor not found');
    const rows=await this.prisma.lesson_reviews.findMany({where:{reviewee_id:tutor.user_id,direction:'learner_to_tutor',
      moderation_status:'approved',created_at:dateRange(query)},select:reviewSelect,orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)});
    return pageResult(rows,query);
  }

  async create(actor:AuthPrincipal,lessonId:string,input:CreateReviewDto) {
    return this.prisma.$transaction(async tx=>{
      const authorize=async()=>{
        await lockVerifiedUser(tx,actor.userId,'learner');
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        const rows=await tx.$queryRaw<Array<{id:string;status:string;tutor_id:string}>>`
          SELECT * FROM tnm_private.lock_review_lesson(${lessonId}::uuid)`;
        if(!rows[0]) throw new NotFoundException('Lesson not found');
        if(rows[0].status!=='completed') throw new ConflictException('Only completed lessons can be reviewed');
        return rows[0];
      };
      const receiptInput={operationId:input.operationId,rating:input.rating,comment:input.comment,lessonId};
      return withMutationReceipt(tx,{userId:actor.userId,kind:'lesson_review',input:receiptInput},async()=>{await authorize();},async()=>{
        const lesson=await authorize();
        const prior=await tx.lesson_reviews.findUnique({where:{lesson_id_reviewer_id:{lesson_id:lessonId,reviewer_id:actor.userId}},select:{id:true}});
        if(prior) throw new ConflictException('Lesson already reviewed');
        const tutor=await tx.tutor_profiles.findUniqueOrThrow({where:{id:lesson.tutor_id},select:{user_id:true}});
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${actor.userId},true)`;
        const inserted=await tx.$queryRaw<Array<Prisma.lesson_reviewsGetPayload<{select:typeof createdReviewSelect}>>>`
          INSERT INTO public.lesson_reviews(lesson_id,reviewer_id,reviewee_id,direction,rating,comment,moderation_status)
          VALUES(${lessonId}::uuid,${actor.userId}::uuid,${tutor.user_id}::uuid,'learner_to_tutor',${input.rating}::smallint,${input.comment?.trim()??null},'pending')
          RETURNING id,lesson_id,rating,comment,created_at,moderation_status`;
        if(!inserted[0]) throw new ConflictException('Review was not created');
        return inserted[0];
      });
    },{maxWait:5000,timeout:15000});
  }
}
