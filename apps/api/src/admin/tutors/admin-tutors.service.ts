import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import { AdminTutorsQueryDto, TutorDecisionDto } from '../admin-query.dto.js';
import { dateRange, pagination, pageResult } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import type { Prisma } from '../../generated/prisma/client.js';

const select = { id:true,user_id:true,university:true,major:true,bio:true,experience_months:true,
  moderation_status:true,submitted_at:true,approved_at:true,rejected_at:true,rejection_reason:true,created_at:true,
  users_tutor_profiles_user_idTousers:{select:{id:true,display_name:true,full_name:true,status:true,identity_verification_status:true}},
} satisfies Prisma.tutor_profilesSelect;

@Injectable()
export class AdminTutorsService {
  constructor(private readonly data: AdminDataService) {}
  list(actor: AuthPrincipal, query: AdminTutorsQueryDto) {
    const search=query.search?.trim();
    return this.data.run(actor, async tx => {
      const where: Prisma.tutor_profilesWhereInput={created_at:dateRange(query),
        ...(query.status?{moderation_status:query.status}:{}), users_tutor_profiles_user_idTousers:{is:{role:'tutor',
          ...(search?{OR:[{full_name:{contains:search,mode:'insensitive'}},{display_name:{contains:search,mode:'insensitive'}}]}:{})}}};
      const [rows,total]=await Promise.all([tx.tutor_profiles.findMany({where,select,
        orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)}),tx.tutor_profiles.count({where})]);
      const result=pageResult(rows,query);return {...result,meta:{...result.meta,total}};
    });
  }
  detail(actor: AuthPrincipal,id:string) { return this.data.run(actor,async tx=>{
    const row=await tx.tutor_profiles.findFirst({where:{id,users_tutor_profiles_user_idTousers:{is:{role:'tutor'}}},select});
    if(!row)throw new NotFoundException('Tutor not found');return row;
  }); }
  decide(actor: AuthPrincipal,id:string,input:TutorDecisionDto) {
    return this.data.mutate(actor,'admin.tutor.review',id,input,async tx=>{
      if(!await tx.tutor_profiles.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('Tutor not found');
      const rows=await tx.$queryRaw<Array<{id:string;moderation_status:string}>>`
        SELECT * FROM tnm_private.admin_review_tutor(${actor.userId}::uuid,${id}::uuid,${input.status}::text,${input.reason.trim()}::text)`;
      if(!rows[0])throw new ConflictException('Tutor is no longer pending');return rows[0];
    });
  }
}
