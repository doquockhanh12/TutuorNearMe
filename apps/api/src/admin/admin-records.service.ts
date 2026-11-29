import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto,pageResult,pagination,dateRange } from '../common/read-api.js';
import { AdminDataService } from './admin-data.service.js';
import { ClassPostModerationDecisionDto } from './admin-class-moderation.dto.js';

type ClassPostModeration = {
  id: string;
  title: string;
  learning_goal: string;
  format: string;
  discipline_id: string;
  status: string;
  moderation_status: 'pending' | 'approved' | 'rejected';
  revision: string;
  queued_at: string | null;
  review_due_at: string | null;
  overdue: boolean;
  moderated_by: string | null;
  moderated_at: string | null;
  moderation_note: string | null;
  risk_codes: string[];
  rules_version: string;
};

type OfferingModeration = Omit<ClassPostModeration, 'learning_goal' | 'format' | 'moderation_status'> & {
  description: string | null;
  moderation_status: ClassPostModeration['moderation_status'] | null;
};

@Injectable()
export class AdminRecordsService {
  constructor(private readonly data:AdminDataService){}
  classes(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.class_posts.findMany({where:{created_at:dateRange(q)},select:{id:true,title:true,learner_id:true,status:true,
      moderation_status:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
  classPostModerationQueue(actor: AuthPrincipal, query: PageQueryDto) {
    if (query.order !== 'desc' || query.from || query.to) {
      throw new BadRequestException('Class post moderation queue has a fixed priority order without date filters');
    }
    const { skip, take } = pagination(query);
    return this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ result: ClassPostModeration }>>`
        SELECT result FROM tnm_private.admin_class_post_moderation(
          ${actor.userId}::uuid, NULL::uuid, ${take}::int, ${skip}::int) AS review(result)`;
      return pageResult(rows.map(row => row.result), query);
    });
  }
  classPostModeration(actor: AuthPrincipal, id: string) {
    return this.data.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ result: ClassPostModeration }>>`
        SELECT result FROM tnm_private.admin_class_post_moderation(
          ${actor.userId}::uuid, ${id}::uuid, 1, 0) AS review(result)`;
      if (!row) throw new NotFoundException('Class post not found');
      return row.result;
    });
  }
  decideClassPostModeration(actor: AuthPrincipal, id: string, input: ClassPostModerationDecisionDto) {
    return this.data.mutate(actor, 'admin.class_post.moderation', id, input, async tx => {
      const [row] = await tx.$queryRaw<Array<{ result: ClassPostModeration | { error: 'not_found' | 'conflict' } }>>`
        SELECT tnm_private.admin_decide_class_post_moderation(
          ${actor.userId}::uuid, ${id}::uuid, ${input.action}::text, ${input.expectedRevision}::text,
          ${input.reason}::text) AS result`;
      if ('error' in row.result) {
        if (row.result.error === 'not_found') throw new NotFoundException('Class post not found');
        throw new ConflictException('Class post changed, is no longer reviewable, or owner is ineligible');
      }
      return row.result;
    });
  }
  offeringModerationQueue(actor: AuthPrincipal, query: PageQueryDto) {
    if (query.order !== 'desc' || query.from || query.to) {
      throw new BadRequestException('Offering moderation queue has a fixed priority order without date filters');
    }
    const { skip, take } = pagination(query);
    return this.data.run(actor, async tx => {
      const rows = await tx.$queryRaw<Array<{ result: OfferingModeration }>>`
        SELECT result FROM tnm_private.admin_offering_moderation(
          ${actor.userId}::uuid, NULL::uuid, ${take}::int, ${skip}::int) AS review(result)`;
      return pageResult(rows.map(row => row.result), query);
    });
  }
  offeringModeration(actor: AuthPrincipal, id: string) {
    return this.data.run(actor, async tx => {
      const [row] = await tx.$queryRaw<Array<{ result: OfferingModeration }>>`
        SELECT result FROM tnm_private.admin_offering_moderation(
          ${actor.userId}::uuid, ${id}::uuid, 1, 0) AS review(result)`;
      if (!row) throw new NotFoundException('Offering not found');
      return row.result;
    });
  }
  decideOfferingModeration(actor: AuthPrincipal, id: string, input: ClassPostModerationDecisionDto) {
    return this.data.mutate(actor, 'admin.offering.moderation', id, input, async tx => {
      const [row] = await tx.$queryRaw<Array<{ result: OfferingModeration | { error: 'not_found' | 'conflict' } }>>`
        SELECT tnm_private.admin_decide_offering_moderation(
          ${actor.userId}::uuid, ${id}::uuid, ${input.action}::text, ${input.expectedRevision}::text,
          ${input.reason}::text) AS result`;
      if ('error' in row.result) {
        if (row.result.error === 'not_found') throw new NotFoundException('Offering not found');
        throw new ConflictException('Offering changed, is no longer reviewable, or owner is ineligible');
      }
      return row.result;
    });
  }
  reviews(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.lesson_reviews.findMany({where:{created_at:dateRange(q)},select:{id:true,lesson_id:true,reviewer_id:true,reviewee_id:true,
      rating:true,comment:true,moderation_status:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
  appeals(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.appeals.findMany({where:{created_at:dateRange(q)},select:{id:true,issue_id:true,appellant_id:true,reason:true,status:true,
      reviewed_at:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
}
