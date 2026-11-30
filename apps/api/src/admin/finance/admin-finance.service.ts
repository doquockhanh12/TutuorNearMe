import { BadRequestException,Injectable,NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin-data.service.js';
import { AdminTransactionsQueryDto,AdminEscrowsQueryDto,AdminPayoutsQueryDto } from '../admin-query.dto.js';
import { PageQueryDto,dateRange,pageResult,pagination } from '../../common/read-api.js';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';

const transactionSelect={id:true,transaction_type:true,currency:true,status:true,reference_type:true,reference_id:true,created_at:true,posted_at:true};

@Injectable()
export class AdminFinanceService {
  constructor(private readonly data:AdminDataService){}
  classReconciliation(actor:AuthPrincipal,query:PageQueryDto){
    const range=dateRange(query);
    return this.data.run(actor,async tx=>{
      const rows=await tx.$queryRaw<Array<{request_id:string;failure_count:number;updated_at:Date;platform_fee_bps_snapshot:number|null}>>`
        SELECT * FROM tnm_private.admin_class_reconciliation_with_fee(
          ${actor.userId}::uuid,${actor.sessionId}::uuid,${range?.gte??null}::timestamptz,${range?.lte??null}::timestamptz,
          ${query.order}::text,${query.limit+1}::integer,${(query.page-1)*query.limit}::integer)`;
      return pageResult(rows,query);
    });
  }
  summary(actor:AuthPrincipal){return this.data.run(actor,async tx=>{
    const setting=await tx.platform_settings.findUnique({where:{key:'platform_fee_bps'},select:{value:true}});
    const rawFee=setting?.value;
    const platformFeeBps=typeof rawFee==='number'&&Number.isInteger(rawFee)&&rawFee>=0&&rawFee<=10000?rawFee:null;
    const balances=await tx.$queryRaw<Array<{account_type:string;currency:string;balance_minor:string;balance_exact:string}>>`
      SELECT account_type,currency,COALESCE(sum(balance_minor),0)::text AS balance_minor,
        COALESCE(sum(balance_exact),0.00)::text AS balance_exact
      FROM public.financial_account_balances GROUP BY account_type,currency ORDER BY account_type,currency`;
    const [reconciliation]=await tx.$queryRaw<Array<{unbalanced_posted:number;empty_posted:number}>>`
      SELECT count(*) FILTER(WHERE v.total<>0)::int AS unbalanced_posted,count(*) FILTER(WHERE v.entries<2)::int AS empty_posted
      FROM (SELECT t.id,COALESCE(sum(e.amount_exact),0) AS total,count(e.id) AS entries
        FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
        WHERE t.status='posted' GROUP BY t.id) v`;
    return {balances,reconciliation,platformFeeBps,source:'posted_ledger',moneyMutations:'BLOCKED'};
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
    const rows = await tx.$queryRaw<Array<{
      id: string; transaction_id: string; financial_account_id: string; amount_minor: string; amount_exact: string;
      financial_accounts: { account_type: string; currency: string; owner_user_id: string | null };
    }>>`
      SELECT e.id, e.transaction_id, e.financial_account_id, e.amount_minor::text AS amount_minor,
        e.amount_exact::text AS amount_exact, jsonb_build_object(
          'account_type', a.account_type, 'currency', a.currency, 'owner_user_id', a.owner_user_id
        ) AS financial_accounts
      FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE e.transaction_id=${id}::uuid
      ORDER BY CASE WHEN ${query.order}='asc' THEN e.id END ASC, CASE WHEN ${query.order}='desc' THEN e.id END DESC
      LIMIT ${query.limit+1} OFFSET ${(query.page-1)*query.limit}`;
    return pageResult(rows,query);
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
