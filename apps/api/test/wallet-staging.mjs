// Real HTTP + restricted-role PostgreSQL verification. Never starts Docker or changes Auth identities.
import fs from 'node:fs';import assert from 'node:assert/strict';import { randomUUID,createHmac,createHash } from 'node:crypto';import dotenv from 'dotenv';import pg from 'pg';
const project='axluynjbepziayabjlnv',env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
const manifest=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
const dbUrl=new URL(env.DATABASE_URL);
assert.equal(manifest.projectRef,project);assert.equal(new URL(env.SUPABASE_URL).hostname,`${project}.supabase.co`);
assert.equal(decodeURIComponent(dbUrl.username),`tnm_backend.${project}`);assert.ok(dbUrl.hostname.endsWith('.pooler.supabase.com'));
const base='http://127.0.0.1:3000/api/',origin='http://127.0.0.1:5173',evidence=[],objects={};
const baseline=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/wallet-baseline.local.json',import.meta.url)));
const clients=['learner','tutor'].map(role=>({role,account:manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`),jar:new Map(),csrf:null}));
const [learner,tutor]=clients,key=createHmac('sha256',Buffer.from(env.CSRF_HMAC_KEY,'base64url')).update(`tnm.wallet.provider.sandbox.v1:${project}`).digest();
const db=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:10000});
function record(label,passed,extra={}){evidence.push({label,result:passed?'PASS':'FAIL',...extra});console.log(`${passed?'PASS':'FAIL'} ${label}${extra.actualStatus?` HTTP ${extra.actualStatus}`:''}${extra.code?` ${extra.code}`:''}`);}
async function http(client,method,path,expected,{body,csrf=true,headers={},signal}={}){
  const r=await fetch(base+path,{method,redirect:'error',signal:signal??AbortSignal.timeout(35000),headers:{Accept:'application/json',Origin:origin,
    ...(client?.jar.size?{Cookie:[...client.jar].map(([k,v])=>`${k}=${v}`).join('; ')}:{}),...(body?{'Content-Type':'application/json'}:{}),
    ...(csrf&&client?.csrf?{'X-CSRF-Token':client.csrf}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  if(client)for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');if(i>0){if(p.slice(i+1))client.jar.set(p.slice(0,i),p.slice(i+1));else client.jar.delete(p.slice(0,i));}}
  let data;try{data=await r.json();}catch{data=null;}
  record(`${client?.role??'provider'} ${method} ${path}`,r.status===expected,{expectedStatus:expected,actualStatus:r.status,code:data?.code,requestId:data?.requestId||r.headers.get('x-request-id')});
  assert.equal(r.status,expected,'Unexpected HTTP status; see sanitized evidence');return data;
}
async function event(op,status,{eventId=randomUUID(),timestamp=Math.floor(Date.now()/1000).toString(),signature,amount=op.amountMinor,currency='VND',expected=200}={}){
  const body={eventId,operationId:op.id,status,amountMinor:amount,currency};const raw=JSON.stringify(body);
  const mac=createHmac('sha256',key).update(timestamp+'.'+raw).digest('hex');
  const result=await http(null,'POST','payments/webhooks/provider',expected,{body,headers:{'X-Provider-Timestamp':timestamp,'X-Provider-Signature':signature??mac}});
  return {result,eventId,body};
}
const getWallet=c=>http(c,'GET','wallet/me',200);
const balance=w=>BigInt(w.data.find(a=>a.currency==='VND').balance_minor);
async function integrity(group){
  const bad=(await db.query(`SELECT count(*)::int AS count FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING COALESCE(sum(e.amount_minor),0)<>0 OR count(e.id)<2) z`)).rows[0].count;
  assert.equal(bad,0);record(`${group}: all posted transactions balanced`,true);
  const balances=(await db.query('SELECT owner_user_id,balance_minor::text AS balance FROM public.financial_account_balances WHERE account_type=\'user_available\'')).rows;
  for(const b of balances)assert.ok(BigInt(b.balance)>=0n);record(`${group}: no negative available wallet`,true);
  const targetIds=clients.map(c=>c.account.appUserId);let untouched=0;
  for(const b of baseline.financial_account_balances.filter(b=>b.owner_user_id&&!targetIds.includes(b.owner_user_id))){assert.equal(balances.find(x=>x.owner_user_id===b.owner_user_id).balance,String(b.balance_minor));untouched++;}
  assert.equal(untouched,38);record(`${group}: other 38 balances unchanged`,true);
  for(const c of clients){const w=await getWallet(c);assert.equal(balance(w).toString(),balances.find(b=>b.owner_user_id===c.account.appUserId).balance);record(`${group}: ${c.role} HTTP balance equals posted DB ledger`,true);}
  const [recon]=(await db.query(`SELECT
    (SELECT COALESCE(sum(balance_minor),0)::text FROM public.financial_account_balances WHERE account_type='escrow_liability') AS escrow,
    (SELECT COALESCE(sum(amount_minor),0)::text FROM tnm_private.wallet_sandbox_operations WHERE kind='escrow' AND status IN ('held','disputed')) AS held,
    (SELECT COALESCE(sum(balance_minor),0)::text FROM public.financial_account_balances WHERE account_type='payout_pending') AS payout,
    (SELECT COALESCE(sum(amount_minor),0)::text FROM tnm_private.wallet_sandbox_operations WHERE kind='payout' AND status='pending') AS pending`)).rows;
  // Operational RLS is tested separately; reconciliation uses aggregate helper via each verified actor below.
  const sums={held:0n,pending:0n};for(const c of clients){await db.query('BEGIN READ ONLY');await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[c.account.appUserId]);const [r]=(await db.query("SELECT COALESCE(sum(amount_minor) FILTER(WHERE kind='escrow' AND status IN ('held','disputed') AND owner_user_id=$1),0)::text AS held,COALESCE(sum(amount_minor) FILTER(WHERE kind='payout' AND status='pending'),0)::text AS pending FROM tnm_private.wallet_sandbox_operations",[c.account.appUserId])).rows;sums.held+=BigInt(r.held);sums.pending+=BigInt(r.pending);await db.query('ROLLBACK');}
  assert.equal(recon.escrow,sums.held.toString());assert.equal(recon.payout,sums.pending.toString());record(`${group}: escrow/payout subledger equals control accounts`,true);
}
try{
  await db.connect();assert.equal((await db.query('SELECT current_user AS role')).rows[0].role,'tnm_backend');
  await http(null,'GET','wallet/me',401);
  for(const c of clients){const nonce=await http(c,'GET','auth/csrf',200);c.csrf=nonce.csrfToken;const login=await http(c,'POST','auth/login',200,{body:{email:c.account.email,password:c.account.password}});c.csrf=login.csrfToken;assert.equal(login.user.role,c.role);assert.equal(login.user.id,c.account.appUserId);}
  await integrity('A');
  for(const c of clients){const first=await http(c,'GET','wallet/me/transactions?page=1&limit=1&order=asc',200);const second=await http(c,'GET','wallet/me/transactions?page=2&limit=1&order=asc',200);
    if(first.data.length&&second.data.length)assert.notEqual(first.data[0].transaction_id,second.data[0].transaction_id);record(`${c.role}: stable history pagination`,true);
    if(first.data[0]){await http(c,'GET',`wallet/me/transactions/${first.data[0].transaction_id}`,200);await http(c===learner?tutor:learner,'GET',`wallet/me/transactions/${first.data[0].transaction_id}`,404);}
  }
  await http(learner,'POST','payout-requests',403,{body:{operationId:randomUUID(),amountMinor:'1',currency:'VND'}});
  await http(tutor,'POST',`payments/${randomUUID()}/refund-request`,403,{body:{operationId:randomUUID(),reason:'Denied wrong role check'}});
  for(const amountMinor of ['0','-1','1.5','1e5','999999999999999999'])await http(learner,'POST','payments/intents',400,{body:{operationId:randomUUID(),amountMinor,currency:'VND'}});
  await http(learner,'POST','payments/intents',400,{body:{operationId:randomUUID(),amountMinor:'100',currency:'USD'}});
  await http(learner,'POST','payments/intents',400,{body:{operationId:randomUUID(),amountMinor:'100',currency:'VND',status:'succeeded'}});
  await http(learner,'POST','payments/intents',403,{csrf:false,body:{operationId:randomUUID(),amountMinor:'100',currency:'VND'}});
  await http(learner,'GET','wallet/me/transactions?limit=51',400);
  const before=balance(await getWallet(learner)),input={operationId:randomUUID(),amountMinor:'100000',currency:'VND'};
  const dup=await Promise.all([http(learner,'POST','payments/intents',201,{body:input}),http(learner,'POST','payments/intents',201,{body:input})]);assert.equal(dup[0].id,dup[1].id);objects.deposit=dup[0];
  await http(tutor,'GET',`payments/${objects.deposit.id}`,404);
  await http(learner,'POST','payments/intents',409,{body:{...input,amountMinor:'100001'}});
  await event(objects.deposit,'succeeded',{signature:'0'.repeat(64),expected:401});
  await event(objects.deposit,'succeeded',{timestamp:Math.floor(Date.now()/1000-301).toString(),expected:401});
  await event(objects.deposit,'succeeded',{amount:'100001',expected:400});
  const eid=randomUUID();const webhook=await Promise.all([event(objects.deposit,'succeeded',{eventId:eid}),event(objects.deposit,'succeeded',{eventId:eid})]);
  assert.ok(webhook.some(e=>e.result.duplicate));assert.equal(balance(await getWallet(learner)),before+100000n);record('B: duplicate intent/webhook credits exactly once',true);
  await event(objects.deposit,'failed');await event(objects.deposit,'pending');assert.equal((await http(learner,'GET',`payments/${objects.deposit.id}`,200)).status,'succeeded');
  const failed=await http(learner,'POST','payments/intents',201,{body:{operationId:randomUUID(),amountMinor:'100000',currency:'VND'}});await event(failed,'failed');assert.equal(balance(await getWallet(learner)),before+100000n);record('B: failed payment does not credit wallet',true);
  await integrity('B');
  const payoutInput={operationId:randomUUID(),amountMinor:'100000',currency:'VND'},tutorBefore=balance(await getWallet(tutor));
  objects.payout=await http(tutor,'POST','payout-requests',201,{body:payoutInput});await http(tutor,'POST','payout-requests',201,{body:payoutInput});assert.equal(balance(await getWallet(tutor)),tutorBefore-100000n);
  await event(objects.payout,'failed');assert.equal(balance(await getWallet(tutor)),tutorBefore);record('E: failed payout returns reserved funds once',true);
  const paid=await http(tutor,'POST','payout-requests',201,{body:{...payoutInput,operationId:randomUUID()}});await event(paid,'succeeded');await event(paid,'succeeded');assert.equal(balance(await getWallet(tutor)),tutorBefore-100000n);
  const cancel=await http(tutor,'POST','payout-requests',201,{body:{...payoutInput,operationId:randomUUID()}});await http(tutor,'POST',`payout-requests/${cancel.id}/cancel`,201,{body:{operationId:randomUUID()}});await http(tutor,'POST',`payout-requests/${paid.id}/cancel`,409,{body:{operationId:randomUUID()}});
  await http(tutor,'POST','payout-requests',409,{body:{operationId:randomUUID(),amountMinor:'50000000',currency:'VND'}});
  const eligible=(await http(tutor,'GET','wallet/me/earnings',200)).withdrawableEarningsMinor;
  const competitionAmount=(BigInt(eligible)/2n+1n).toString();
  const races=await Promise.all([0,1].map(async()=>{const body={operationId:randomUUID(),amountMinor:competitionAmount,currency:'VND'};const r=await fetch(base+'payout-requests',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-CSRF-Token':tutor.csrf,Cookie:[...tutor.jar].map(([k,v])=>`${k}=${v}`).join('; ')},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};}));
  assert.deepEqual(races.map(r=>r.status).sort(),[201,409]);record('F: concurrent withdrawals cannot double-spend',true);await event(races.find(r=>r.status===201).data,'failed');
  await integrity('E/F');
  const refundInput={operationId:randomUUID(),reason:'Return authorized sandbox test funds'};
  await http(learner,'POST',`payments/${objects.deposit.id}/refund-request`,201,{body:refundInput});await http(learner,'POST',`payments/${objects.deposit.id}/refund-request`,201,{body:refundInput});
  await http(learner,'POST',`payments/${objects.deposit.id}/refund-request`,409,{body:{...refundInput,operationId:randomUUID()}});assert.equal(balance(await getWallet(learner)),before);record('D: top-up refund once with idempotent replay',true);
  await http(learner,'GET','lessons?status=scheduled&page=1&limit=20',200);
  // Select by participant through the restricted-role database, not a fabricated Tutor identity.
  await db.query('BEGIN READ ONLY');await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[learner.account.appUserId]);
  const [lesson]=(await db.query('SELECT l.id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.learner_id=$1 AND t.user_id=$2 AND l.status=\'scheduled\' AND l.starts_at>now() AND NOT EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations o WHERE o.lesson_id=l.id) ORDER BY l.starts_at LIMIT 1',[learner.account.appUserId,tutor.account.appUserId])).rows;
  await db.query('ROLLBACK');
  if(lesson){objects.escrow=await http(learner,'POST','wallet/me/escrows',201,{body:{operationId:randomUUID(),lessonId:lesson.id}});
    await http(tutor,'POST',`wallet/me/escrows/${objects.escrow.id}/settle`,403,{body:{operationId:randomUUID()}});
    await http(learner,'POST',`payments/${objects.escrow.id}/refund-request`,201,{body:{operationId:randomUUID(),reason:'Release sandbox reserve before scheduled start'}});
    await http(learner,'POST',`payments/${objects.escrow.id}/refund-request`,409,{body:{operationId:randomUUID(),reason:'Duplicate release must be rejected safely'}});
  }else evidence.push({label:'C/D future lesson escrow/refund',result:'BLOCKED',reason:'No unused future lesson fixture'});
  await integrity('C/D');
  const countBefore=(await db.query('SELECT count(*)::int AS count FROM public.ledger_transactions')).rows[0].count;
  await db.query('BEGIN');try{await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[tutor.account.appUserId]);await db.query("SELECT tnm_private.wallet_sandbox_command($1,'payout',$2::jsonb)",[tutor.account.appUserId,JSON.stringify({operationId:randomUUID(),amountMinor:'1000',currency:'VND'})]);await db.query('SELECT 1/0');assert.fail('Expected rollback failure');}catch(error){assert.equal(error.code,'22012');}finally{await db.query('ROLLBACK');}
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public.ledger_transactions')).rows[0].count,countBefore);record('F: database failure rolls back posting and operation atomically',true);
  await db.query('BEGIN READ ONLY');await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[tutor.account.appUserId]);const leaked=(await db.query('SELECT id FROM tnm_private.wallet_sandbox_operations WHERE id=$1',[objects.deposit.id])).rows;await db.query('ROLLBACK');assert.equal(leaked.length,0);record('Security: private operational RLS blocks cross-account reads',true);
  await integrity('Final');
}catch(error){record('Runner stopped at first unresolved error',false,{reason:error instanceof assert.AssertionError?'Assertion failed; see preceding evidence':error.code??error.name});process.exitCode=1;}
finally{
  for(const c of clients)if(c.csrf&&c.jar.size){try{await http(c,'POST','auth/logout',204,{body:{}});await http(c,'GET','wallet/me',401);}catch{process.exitCode=1;}}
  await db.end();const dir=new URL('../../../artifacts/wallet-staging/',import.meta.url);fs.mkdirSync(dir,{recursive:true});
  const report={project,createdAt:new Date().toISOString(),checks:evidence,objects,warning:'SANDBOX TEST MONEY; real bank acceptance not tested'};
  fs.writeFileSync(new URL(`http-${Date.now()}.json`,dir),JSON.stringify(report,null,2));
  console.log(JSON.stringify({pass:evidence.filter(e=>e.result==='PASS').length,fail:evidence.filter(e=>e.result==='FAIL').length,blocked:evidence.filter(e=>e.result==='BLOCKED').length}));
  if(!process.exitCode&&evidence.some(e=>e.result==='BLOCKED'))process.exitCode=2;
}
