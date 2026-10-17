import { ConflictException,Injectable,NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import { AdminReportsQueryDto,ReportDecisionDto } from '../admin-query.dto.js';
import { dateRange,pageResult,pagination } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import type { Prisma } from '../../generated/prisma/client.js';

const select={id:true,code:true,reporter_id:true,target_user_id:true,category:true,priority:true,status:true,
  assigned_admin_id:true,created_at:true,updated_at:true,resolved_at:true};

@Injectable()
export class AdminReportsService {
  constructor(private readonly data:AdminDataService){}
  list(actor:AuthPrincipal,query:AdminReportsQueryDto){return this.data.run(actor,async tx=>{
    const where:Prisma.issuesWhereInput={created_at:dateRange(query),...(query.status?{status:query.status}:{}),
      ...(query.priority?{priority:query.priority}:{}),...(query.search?.trim()?{OR:[
        {code:{contains:query.search.trim(),mode:'insensitive'}},{description:{contains:query.search.trim(),mode:'insensitive'}}]}:{})};
    const rows=await tx.issues.findMany({where,select,orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)});
    return pageResult(rows,query);
  });}
  detail(actor:AuthPrincipal,id:string){return this.data.run(actor,async tx=>{
    const row=await tx.issues.findUnique({where:{id},select:{...select,description:true,resolution_action:true,resolution_note:true,
      request_id:true,lesson_id:true,review_id:true}});
    if(!row)throw new NotFoundException('Report not found');return row;
  });}
  decide(actor:AuthPrincipal,id:string,input:ReportDecisionDto){return this.data.mutate(actor,'admin.report.resolve',id,input,async tx=>{
    if(!await tx.issues.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('Report not found');
    const rows=await tx.$queryRaw<Array<{id:string;status:string}>>`
      SELECT * FROM tnm_private.admin_update_report(${actor.userId}::uuid,${id}::uuid,${input.expectedStatus}::text,
        ${input.status}::text,${input.reason.trim()}::text,${input.assignedAdminId??null}::uuid)`;
    if(!rows[0])throw new ConflictException('Report changed concurrently or is already closed');return rows[0];
  });}
}
