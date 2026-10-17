import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { PageQueryDto,pageResult,pagination,dateRange } from '../common/read-api.js';
import { AdminDataService } from './admin-data.service.js';

@Injectable()
export class AdminRecordsService {
  constructor(private readonly data:AdminDataService){}
  classes(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.class_posts.findMany({where:{created_at:dateRange(q)},select:{id:true,title:true,learner_id:true,status:true,
      moderation_status:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
  reviews(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.lesson_reviews.findMany({where:{created_at:dateRange(q)},select:{id:true,lesson_id:true,reviewer_id:true,reviewee_id:true,
      rating:true,comment:true,moderation_status:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
  appeals(actor:AuthPrincipal,q:PageQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.appeals.findMany({where:{created_at:dateRange(q)},select:{id:true,issue_id:true,appellant_id:true,reason:true,status:true,
      reviewed_at:true,created_at:true},orderBy:[{created_at:q.order},{id:q.order}],...pagination(q)}),q));}
}
