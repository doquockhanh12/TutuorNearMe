// Read-only reconciliation using the application database role; no test money mutations.
import fs from 'node:fs';import assert from 'node:assert/strict';import dotenv from 'dotenv';import pg from 'pg';
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url))),base=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/wallet-baseline.local.json',import.meta.url))),m=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(m.projectRef,'axluynjbepziayabjlnv');assert.equal(new URL(env.SUPABASE_URL).hostname,m.projectRef+'.supabase.co');assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),'tnm_backend.'+m.projectRef);
const users=['learner','tutor'].map(role=>m.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`)),ids=users.map(u=>u.appUserId),c=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000});const checks=[];
const pass=label=>checks.push({label,result:'PASS'});let result;
async function verifyHttp(user){
 const jar=new Map();let csrf;let loggedIn=false;
 const call=async(path,expected=200,body)=>{
  const r=await fetch('http://127.0.0.1:3000/api/'+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(20000),headers:{Origin:'http://127.0.0.1:5173',...(jar.size?{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}:{}),...(body?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
  for(const cookie of r.headers.getSetCookie()){const p=cookie.split(';')[0],i=p.indexOf('=');if(p.slice(i+1))jar.set(p.slice(0,i),p.slice(i+1));else jar.delete(p.slice(0,i));}
  let data;try{data=await r.json();}catch{}checks.push({label:user.role+' HTTP '+path,result:r.status===expected?'PASS':'FAIL',expectedStatus:expected,actualStatus:r.status,requestId:data?.requestId||r.headers.get('x-request-id'),code:data?.code});assert.equal(r.status,expected);return data;
 };
 try{
  csrf=(await call('auth/csrf')).csrfToken;csrf=(await call('auth/login',200,{email:user.email,password:user.password})).csrfToken;loggedIn=true;
  const wallet=await call('wallet/me');assert.equal(wallet.data.find(a=>a.currency==='VND').balance_minor,result.balances.find(b=>b.role===user.role).available);
  if(user.role==='tutor'){
   const earnings=await call('wallet/me/earnings?limit=1');
   const {data:_rows,meta:_meta,...totals}=earnings;result.tutorEarnings=totals;
   assert.equal(BigInt(totals.withdrawableEarningsMinor),BigInt(totals.settledEarningsMinor)-BigInt(totals.payoutPendingMinor)-BigInt(totals.paidEarningsMinor));
   assert.ok(BigInt(totals.withdrawableEarningsMinor)<BigInt(wallet.data.find(a=>a.currency==='VND').balance_minor));
  }
  const first=await call('wallet/me/transactions?limit=1&page=1&order=asc'),second=await call('wallet/me/transactions?limit=1&page=2&order=asc');assert.equal(first.data.length,1);assert.equal(second.data.length,1);assert.notEqual(first.data[0].transaction_id,second.data[0].transaction_id);
  const sorted=await call('wallet/me/transactions?limit=20&order=desc');assert.ok(sorted.data.length>1);for(let i=1;i<sorted.data.length;i++)assert.ok(new Date(sorted.data[i-1].posted_at)>=new Date(sorted.data[i].posted_at));
  const filtered=await call('wallet/me/transactions?category=deposits&limit=20');assert.ok(filtered.data.length>0);assert.ok(filtered.data.every(t=>t.transaction_type==='deposit'));
  const empty=await call('wallet/me/transactions?from=2100-01-01T00%3A00%3A00Z&to=2100-01-31T00%3A00%3A00Z&limit=1');assert.equal(empty.data.length,0);assert.equal(empty.meta.hasMore,false);
  const intents=await call('payments/intents?limit=1&status=succeeded');assert.equal(intents.data.length,1);assert.equal(intents.data[0].status,'succeeded');assert.equal(typeof intents.data[0].amountMinor,'string');
  if(user.role==='tutor'){const payouts=await call('payout-requests?status=paid&limit=2');assert.equal(payouts.data.length,2);assert.ok(payouts.data.every(p=>p.status==='paid'));}
  const escrows=await call('wallet/me/escrows?limit=20');assert.ok(escrows.data.length>=2);pass(`${user.role}: filter/sort/pagination values verified against actual nonempty Staging history`);
  const lessons=await call('lessons?q=lesson-evidence-v1%3Ar2%3Aadmin-refund-fixture&limit=20');
  const lesson=lessons.data[0];assert.ok(lesson);
  const completion=await call(`lessons/${lesson.id}/completion`);
  const dispute=await call(`lessons/${lesson.id}/disputes`);assert.equal(dispute.dispute.id,completion.dispute.id);
  const otherProof=completion.evidence.find(e=>e.purpose===(user.role==='learner'?'completion':'response')&&e.status==='ready');assert.ok(otherProof);
  const form=new FormData();form.append('file',new Blob(['not-an-image'],{type:'image/png'}),'forbidden.png');
  const denied=await fetch(`http://127.0.0.1:3000/api/lessons/${lesson.id}/evidence/${otherProof.id}/content`,{method:'POST',headers:{Origin:'http://127.0.0.1:5173','X-CSRF-Token':csrf,Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},body:form,signal:AbortSignal.timeout(20000)});
  const failure=await denied.json();checks.push({label:user.role+' cannot overwrite another participant evidence',result:denied.status===404?'PASS':'FAIL',expectedStatus:404,actualStatus:denied.status,code:failure.code,requestId:failure.requestId});assert.equal(denied.status,404);
  if(user.role==='learner')await call(`lessons/${lesson.id}/notes`,403);
 }finally{if(loggedIn){
  const staleCookie=[...jar].map(([k,v])=>k+'='+v).join('; ');
  await call('auth/logout',204,{});
  const revoked=await fetch('http://127.0.0.1:3000/api/wallet/me',{headers:{Cookie:staleCookie},signal:AbortSignal.timeout(20000)});
  const error=await revoked.json();checks.push({label:user.role+' original cookie rejected after registry revocation',result:revoked.status===401?'PASS':'FAIL',expectedStatus:401,actualStatus:revoked.status,code:error.code,requestId:error.requestId});assert.equal(revoked.status,401);
 }}
}
try{
 await c.connect();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal((await c.query('SELECT current_user AS role')).rows[0].role,'tnm_backend');pass('real restricted runtime role');
 const transactions=(await c.query('SELECT * FROM public.ledger_transactions')).rows,entries=(await c.query('SELECT * FROM public.ledger_entries')).rows;
 const plain=v=>JSON.parse(JSON.stringify(v));
 for(const t of base.ledger_transactions){assert.deepEqual(plain(transactions.find(x=>x.id===t.id)),t);}pass('all original ledger transaction rows unchanged');
 for(const e of base.ledger_entries){assert.deepEqual(plain(entries.find(x=>x.id===e.id)),e);}pass('all original ledger entries unchanged');
 const balances=(await c.query('SELECT owner_user_id,account_type,balance_minor::text AS balance_minor FROM public.financial_account_balances')).rows;
 const owned=balances.filter(b=>b.account_type==='user_available');assert.equal(owned.length,40);pass('exactly 40 owned wallets preserved');
 for(const b of base.financial_account_balances.filter(b=>b.owner_user_id&&!ids.includes(b.owner_user_id)))assert.equal(owned.find(x=>x.owner_user_id===b.owner_user_id).balance_minor,String(b.balance_minor));pass('other 38 wallet balances unchanged');
 for(const b of owned)assert.ok(BigInt(b.balance_minor)>=0n);pass('no negative available balance');assert.equal(balances.reduce((sum,b)=>sum+BigInt(b.balance_minor),0n),0n);pass('all account balances sum to zero');
 const entryMap=new Map();for(const e of entries){const group=entryMap.get(e.transaction_id)||[];group.push(e);entryMap.set(e.transaction_id,group);}
 for(const t of transactions.filter(t=>t.status==='posted')){const rows=entryMap.get(t.id)||[];assert.ok(rows.length>=2);assert.equal(rows.reduce((sum,e)=>sum+BigInt(e.amount_minor),0n),0n);}pass('every posted transaction has balanced double entries');
 const operations=new Map();for(const user of users){await c.query("SELECT set_config('tnm.actor_user_id',$1,true)",[user.appUserId]);for(const o of(await c.query('SELECT id,owner_user_id,beneficiary_user_id,kind,status,amount_minor::text AS amount FROM tnm_private.wallet_sandbox_operations')).rows)operations.set(o.id,o);}
 const deltas=new Map(ids.map(id=>[id,0n]));for(const o of operations.values()){
  assert.ok(ids.includes(o.owner_user_id));const amount=BigInt(o.amount);let delta=0n;
  if(o.kind==='deposit'&&o.status==='succeeded')delta=amount;
  if(o.kind==='escrow'&&['held','disputed','settled'].includes(o.status)){delta=-amount;if(o.status==='settled')deltas.set(o.beneficiary_user_id,deltas.get(o.beneficiary_user_id)+amount);}
  if(o.kind==='payout'&&['pending','paid'].includes(o.status))delta=-amount;
  deltas.set(o.owner_user_id,deltas.get(o.owner_user_id)+delta);
 }
 for(const user of users){const initial=BigInt(base.financial_account_balances.find(b=>b.owner_user_id===user.appUserId).balance_minor);assert.equal(BigInt(owned.find(b=>b.owner_user_id===user.appUserId).balance_minor),initial+deltas.get(user.appUserId));}pass('every change in the two test balances explained by sandbox operations');
 const sandboxTransactions=transactions.filter(t=>t.reference_type==='wallet_staging_sandbox');
 for(const t of sandboxTransactions)assert.equal(t.status,'posted');pass('no leftover pending sandbox ledger posting');
 const control=type=>BigInt(balances.find(b=>b.account_type===type&&!b.owner_user_id).balance_minor);
 assert.equal(control('escrow_liability'),[...operations.values()].filter(o=>o.kind==='escrow'&&['held','disputed'].includes(o.status)).reduce((sum,o)=>sum+BigInt(o.amount),0n));
 assert.equal(control('payout_pending'),[...operations.values()].filter(o=>o.kind==='payout'&&o.status==='pending').reduce((sum,o)=>sum+BigInt(o.amount),0n));pass('held/payout operational subledger matches ledger control accounts');
 assert.equal(sandboxTransactions.length,new Set(sandboxTransactions.map(t=>t.idempotency_key)).size);pass('sandbox posting keys unique');
 for(const t of sandboxTransactions){assert.ok(operations.has(t.reference_id));assert.equal(t.metadata.namespace,'wallet-staging-v1');}pass('every sandbox ledger movement links to a namespaced operation');
 await c.query('ROLLBACK');result={project:m.projectRef,createdAt:new Date().toISOString(),checks,operations:operations.size,postedSandboxTransactions:sandboxTransactions.length,
  postedSandboxEntries:sandboxTransactions.reduce((sum,t)=>sum+(entryMap.get(t.id)||[]).length,0),balances:users.map(u=>({role:u.role,available:owned.find(b=>b.owner_user_id===u.appUserId).balance_minor})),
  controlAccounts:balances.filter(b=>!b.owner_user_id).map(b=>({type:b.account_type,balance:b.balance_minor})),operationCounts:[...operations.values()].reduce((out,o)=>{const key=o.kind+':'+o.status;out[key]=(out[key]||0)+1;return out;},{})};
 for(const user of users)await verifyHttp(user);
}catch(error){checks.push({label:'Postflight unresolved failure',result:'FAIL',code:error.code??error.name});result={checks};process.exitCode=1;}
finally{await c.end();const dir=new URL('../../../artifacts/wallet-staging/',import.meta.url),text=JSON.stringify(result,null,2);fs.writeFileSync(new URL(`postflight-${Date.now()}.json`,dir),text);fs.writeFileSync(new URL('postflight.json',dir),text);console.log(text);}
