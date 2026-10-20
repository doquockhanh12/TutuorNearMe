import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

export async function reconcileStaging(r){
 assert.equal(r.project,'axluynjbepziayabjlnv');assert.match(r.testRun,/^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
 const closeout=r.testRun.startsWith('p0-closeout-');
 const tutorIds=[r.tutor.account.appUserId];
 if(closeout){assert.equal(r.clients.outsiderTutor.account.email,'tnm-stage-tutor03@example.test');tutorIds.push(r.clients.outsiderTutor.account.appUserId);}
 const requests=(await r.asActor(r.learner,tx=>tx.query(`SELECT r.id FROM public.tutoring_requests r
  LEFT JOIN public.class_posts c ON c.id=r.class_post_id LEFT JOIN public.tutor_offerings o ON o.id=r.offering_id
  JOIN public.tutor_profiles t ON t.id=r.tutor_id WHERE r.learner_id=$1 AND t.user_id=ANY($2::uuid[])
  AND (left(r.goal,length($3)+1)=$3||':' OR ($4::boolean AND left(r.goal,length($3)+1)=$3||'-')
   OR left(c.learning_goal,length($3)+1)=$3||':' OR left(o.title,length($3))=$3) ORDER BY r.id`,
  [r.learner.account.appUserId,tutorIds,r.testRun,closeout]))).rows.map(row=>row.id);
 assert.ok(requests.length>0);for(const id of requests)assert.match(id,/^[0-9a-f-]{36}$/);
 const query=fs.readFileSync(new URL('./staging-pre-match-reconciliation.sql',import.meta.url),'utf8')
  .replace("'REPLACE_WITH_RUN_NAMESPACE'::text",`'${r.testRun}'::text`)
  .replace('ARRAY[]::uuid[] AS request_ids',`ARRAY[${requests.map(id=>`'${id}'`).join(',')}]::uuid[] AS request_ids`);
 const cli=fileURLToPath(new URL('../../../node_modules/@supabase/cli-windows-x64/bin/supabase.exe',import.meta.url));
 let queryNumber=0;
 const observe=async sql=>{
  assert.match(sql.trimStart(),/^(?:--[^\n]*\n\s*)*(?:SELECT|WITH)\b/i);
  const file=new URL(`../../../artifacts/staging-test/${r.testRun}/reconciliation-${++queryNumber}.sql`,import.meta.url);
  fs.writeFileSync(file,sql,{mode:0o600});
  const {stdout}=await promisify(execFile)(cli,['db','query','--linked','--project-ref',r.project,'--output','json','--file',fileURLToPath(file)],
   {cwd:fileURLToPath(new URL('../../../',import.meta.url)),timeout:30000,maxBuffer:4*1024*1024,windowsHide:true});
  return JSON.parse(stdout).rows;
 };
 const [result]=await observe(query);assert.equal(result.reconciliation.scope_guard,true);
 assert.equal(result.reconciliation.request_count,requests.length);assert.deepEqual(result.reconciliation.violations,[]);
 assert.deepEqual(result.reconciliation.missing_explicit_request_ids,[]);
 const [totals]=await observe(`SELECT jsonb_build_object(
  'capturedAt',clock_timestamp(),'observerRole',current_user,
  'availableByAccountType',(SELECT jsonb_object_agg(account_type,amount) FROM (SELECT account_type,sum(balance_minor)::text AS amount FROM public.financial_account_balances GROUP BY account_type) b),
  'reservations',(SELECT COALESCE(jsonb_object_agg(status,amount),'{}') FROM (SELECT status,sum(amount_minor)::text AS amount FROM tnm_private.request_tuition_reservations GROUP BY status) f),
  'operations',(SELECT COALESCE(jsonb_object_agg(kind||':'||status,amount),'{}') FROM (SELECT kind,status,sum(amount_minor)::text AS amount FROM tnm_private.wallet_sandbox_operations GROUP BY kind,status) o),
  'postedTransactions',(SELECT count(*) FROM public.ledger_transactions WHERE status='posted'),
  'postedByTransactionType',(SELECT jsonb_object_agg(transaction_type,amount) FROM (SELECT t.transaction_type,COALESCE(sum(e.amount_minor) FILTER(WHERE e.amount_minor>0),0)::text AS amount FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.transaction_type) q),
  'ledgerEntries',(SELECT count(*) FROM public.ledger_entries),
  'postedLedgerNet',(SELECT COALESCE(sum(e.amount_minor),0)::text FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted'),
  'unbalanced',(SELECT count(*) FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING count(e.id)<2 OR COALESCE(sum(e.amount_minor),0)<>0) u),
  'duplicateKeys',(SELECT count(*) FROM (SELECT idempotency_key FROM public.ledger_transactions GROUP BY idempotency_key HAVING count(*)>1) d),
  'orphanEscrows',(SELECT count(*) FROM tnm_private.wallet_sandbox_operations o LEFT JOIN public.lessons l ON l.id=o.lesson_id WHERE o.kind='escrow' AND l.id IS NULL),
  'negativeAvailable',(SELECT count(*) FROM public.financial_account_balances WHERE account_type='user_available' AND balance_minor<0),
  'missingReservationAudit',(SELECT count(*) FROM tnm_private.request_tuition_reservations f WHERE
   (SELECT count(*) FROM public.audit_logs a WHERE a.entity_id=f.request_id AND a.action='request.tuition.reserved')<>1
   OR (f.status='bound' AND (SELECT count(*) FROM public.audit_logs a WHERE a.entity_id=f.request_id AND a.action='request.tuition.bound')<>1)
   OR (f.status IN('refunded','expired') AND (SELECT count(*) FROM public.audit_logs a WHERE a.entity_id=f.request_id AND a.action=CASE WHEN f.status='expired' THEN 'request.tuition.expired' ELSE 'request.tuition.refunded' END)<>1))
 ) AS totals`);
 for(const key of ['unbalanced','duplicateKeys','orphanEscrows','negativeAvailable','missingReservationAudit'])assert.equal(totals.totals[key],0,key);
 assert.equal(totals.totals.postedLedgerNet,'0');
 const checkpoint=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/live-financial-20261018-r1/preflight-finance-checkpoint.local.json',import.meta.url)));
 assert.equal(checkpoint.project_ref,r.project);
 const preserved={};
 for(const table of ['ledger_transactions','ledger_entries']){
  const original=checkpoint[table];const live=(await r.db.query(`SELECT to_jsonb(t) AS data FROM public.${table} t WHERE id=ANY($1::uuid[])`,[original.map(row=>row.id)])).rows.map(row=>row.data);
  assert.deepEqual(live.sort((a,b)=>a.id.localeCompare(b.id)),original.sort((a,b)=>a.id.localeCompare(b.id)));
  preserved[table]=live.length;
 }
 const wallets=[];
 for(const client of [r.learner,r.tutor]){
  const api=(await r.call(client,'wallet/me',200)).data;
  const authoritative=(await r.db.query("SELECT balance_minor::text AS amount FROM public.financial_account_balances WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'",[client.account.appUserId])).rows[0].amount;
  assert.equal(api.data.find(row=>row.currency==='VND').balance_minor,authoritative);
  wallets.push({role:client.role,userId:client.account.appUserId,availableMinor:authoritative,heldMinor:api.held_balance_minor,pendingMinor:api.pending_balance_minor,earnings:api.sandbox?.earnings??null});
 }
 await r.integrity('Final actual PostgreSQL reconciliation');
 const evidence={project:r.project,testRun:r.testRun,requestIds:requests,reconciliation:result.reconciliation,totals:totals.totals,preserved,wallets};
 r.save('final-reconciliation.json',evidence);r.record('Scoped reservations/allocations, audits and all posted ledger reconciled; original ledger unchanged','PASS',{
  requests:requests.length,originalTransactions:preserved.ledger_transactions,originalEntries:preserved.ledger_entries});return evidence;
}
