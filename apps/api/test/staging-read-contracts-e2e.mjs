import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function runFinancialReadContracts(r){
 const {learner,tutor,admin,call}=r;
 const completed=JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${r.testRun}/completion-objects.local.json`,import.meta.url)));
 const before=await r.securitySnapshot();
 for(const actor of [learner,tutor]){
  await call(actor,'wallet/me/transactions?page=1&limit=20&order=asc',200);
  for(const query of ['limit=51','order=sideways','category=not-a-type','from=2026-10-20T00:00:00Z&to=2026-10-01T00:00:00Z'])await call(actor,`wallet/me/transactions?${query}`,400);
  await call(actor,'wallet/me/escrows?limit=20&status=held',200);
  await call(actor,'payments/intents?limit=20&status=failed',200);
 }
 await call(tutor,'payout-requests?limit=20&status=paid',200);
 await call(learner,'payout-requests?limit=20',403);
 const depositId=r.objects.deposit.deposit.id;
 await call(learner,`payments/${depositId}/process`,201,{operationId:randomUUID()});
 await call(tutor,`payments/${depositId}/process`,404,{operationId:randomUUID()});
 const lesson=completed.lessons.approval;
 await call(learner,`lessons/${lesson.id}/disputes`,200);
 await call(learner,`lessons/${lesson.id}/disputes`,409,{operationId:randomUUID(),reason:'A settled lesson cannot be disputed through this sandbox transition.'});
 await call(tutor,`lessons/${lesson.id}/complete`,400,{operationId:randomUUID(),completed:true,status:'settled',amountMinor:'1',ownerId:learner.account.appUserId});
 if(admin?.authenticated){
  for(const path of ['admin/finance','admin/finance/escrows?limit=20','admin/finance/payouts?limit=20','admin/finance/disputes?status=refund&limit=20','admin/finance/disputes?status=release&limit=20'])await call(admin,path,200);
  const dispute=completed.lessons['admin-refund'];
  await call(admin,`admin/finance/disputes/${dispute.disputeId}/evidence/${dispute.evidenceIds[0]}`,200);
 }
 assert.deepEqual(await r.securitySnapshot(),before);
 r.record('Additional read contracts, legacy bypass denial and terminal provider processing leave financial state unchanged','PASS');
}
