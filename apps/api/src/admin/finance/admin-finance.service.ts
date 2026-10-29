import { BadRequestException,Injectable,NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import { AdminTransactionsQueryDto,AdminPaymentsQueryDto,AdminEscrowsQueryDto,AdminPayoutsQueryDto } from '../admin-query.dto.js';
import { PageQueryDto,dateRange,pageResult,pagination } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

const transactionSelect={id:true,transaction_type:true,currency:true,status:true,reference_type:true,reference_id:true,created_at:true,posted_at:true};

@Injectable()
export class AdminFinanceService {
  constructor(private readonly data:AdminDataService){}
  payments(actor:AuthPrincipal,query:AdminPaymentsQueryDto){
    if(query.from||query.to)throw new BadRequestException('Payment intent listing supports status and pagination');
    return this.data.run(actor,async tx=>{
      const rows=await tx.$queryRaw<Array<{data:object}>>`SELECT x AS data FROM tnm_private.payos_admin_topups(${actor.userId}::uuid,${query.limit+1},${(query.page-1)*query.limit},${query.status??null},${query.order}) x`;
      return pageResult(rows.map(r=>r.data),query);
    });
  }
  summary(actor:AuthPrincipal){return this.data.run(actor,async tx=>{
    const balances=await tx.$queryRaw<Array<{account_type:string;currency:string;balance_minor:string}>>`
      SELECT account_type,currency,COALESCE(sum(balance_minor),0)::text AS balance_minor
      FROM public.financial_account_balances GROUP BY account_type,currency ORDER BY account_type,currency`;
    const [reconciliation]=await tx.$queryRaw<Array<{unbalanced_posted:number;empty_posted:number}>>`
      SELECT count(*) FILTER(WHERE v.total<>0)::int AS unbalanced_posted,count(*) FILTER(WHERE v.entries<2)::int AS empty_posted
      FROM (SELECT t.id,COALESCE(sum(e.amount_minor),0) AS total,count(e.id) AS entries
        FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
        WHERE t.status='posted' GROUP BY t.id) v`;
    return {balances,reconciliation,source:'posted_ledger',moneyMutations:'BLOCKED'};
  });}
  transactions(actor:AuthPrincipal,query:AdminTransactionsQueryDto){return this.data.run(actor,async tx=>pageResult(
    await tx.ledger_transactions.findMany({where:{created_at:dateRange(query),...(query.status?{status:query.status}:{}),
      ...(query.currency?{currency:query.currency}:{}),...(query.type?{transaction_type:query.type}:{})},select:transactionSelect,
      orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)}),query));}
  transaction(actor:AuthPrincipal,id:string){return this.data.run(actor,async tx=>{
    const row=await tx.ledger_transactions.findUnique({where:{id},select:transactionSelect});
    if(!row)throw new NotFoundException('Transaction not found');return row;
  });}
  entries(actor:AuthPrincipal,id:string,query:PageQueryDto){
    if(query.from||query.to)throw new BadRequestException('Ledger entries do not support date filters');
    return this.data.run(actor,async tx=>{
    if(!await tx.ledger_transactions.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('Transaction not found');
    const rows=await tx.ledger_entries.findMany({where:{transaction_id:id},select:{id:true,transaction_id:true,financial_account_id:true,
      amount_minor:true,financial_accounts:{select:{account_type:true,currency:true,owner_user_id:true}}},
      orderBy:{id:query.order},...pagination(query)});
    return pageResult(rows.map(r=>({...r,amount_minor:r.amount_minor.toString()})),query);
  });}
  escrows(actor:AuthPrincipal,query:AdminEscrowsQueryDto){return this.data.run(actor,async tx=>{
    const rows=await tx.escrows.findMany({where:{created_at:dateRange(query),...(query.status?{status:query.status}:{})},
      select:{id:true,learner_id:true,tutor_id:true,currency:true,total_amount_minor:true,status:true,created_at:true,funded_at:true,settled_at:true},
      orderBy:[{created_at:query.order},{id:query.order}],...pagination(query)});
    return pageResult(rows.map(r=>({...r,total_amount_minor:r.total_amount_minor.toString()})),query);
  });}
  payouts(actor:AuthPrincipal,query:AdminPayoutsQueryDto){return this.data.run(actor,async tx=>{
    const rows=await tx.payout_requests.findMany({where:{requested_at:dateRange(query),...(query.status?{status:query.status}:{})},
      select:{id:true,tutor_id:true,amount_minor:true,currency:true,status:true,requested_at:true,reviewed_at:true,processed_at:true},
      orderBy:[{requested_at:query.order},{id:query.order}],...pagination(query)});
    return pageResult(rows.map(r=>({...r,amount_minor:r.amount_minor.toString()})),query);
  });}
}
