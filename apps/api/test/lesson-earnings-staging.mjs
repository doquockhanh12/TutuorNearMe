// Real cookie/CSRF HTTP and PostgreSQL tnm_backend checks, restricted to the authorized Staging pair.
import fs from 'node:fs';import assert from 'node:assert/strict';import {randomUUID,createHmac} from 'node:crypto';import {deflateSync} from 'node:zlib';import dotenv from 'dotenv';import pg from 'pg';
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url))),project='axluynjbepziayabjlnv';
const manifest=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(manifest.projectRef,project);assert.equal(new URL(env.SUPABASE_URL).hostname,`${project}.supabase.co`);assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),`tnm_backend.${project}`);
const db=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:15000});
const clients=['learner','tutor'].map(role=>({role,account:manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`),jar:new Map()})),[learner,tutor]=clients;
const checks=[],objects={},base='http://127.0.0.1:3000/api/';
const log=(label,result='PASS',extra={})=>{checks.push({label,result,...extra});console.log(`${result} ${label}${extra.actualStatus?` HTTP ${extra.actualStatus}`:''}${extra.code?` ${extra.code}`:''}`);};
async function call(c,path,expected,body,options={}){
 const multipart=body instanceof FormData;
 const r=await fetch(base+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(35000),headers:{Origin:'http://127.0.0.1:5173',...(c?.jar.size?{Cookie:[...c.jar].map(([k,v])=>`${k}=${v}`).join('; ')}:{}),...(body&&!multipart?{'Content-Type':'application/json'}:{}),...(c?.csrf&&options.csrf!==false?{'X-CSRF-Token':c.csrf}:{}),...options.headers},...(body?{body:multipart?body:JSON.stringify(body)}:{})});
 if(c)for(const cookie of r.headers.getSetCookie()){const p=cookie.split(';')[0],i=p.indexOf('=');if(i>0){if(p.slice(i+1))c.jar.set(p.slice(0,i),p.slice(i+1));else c.jar.delete(p.slice(0,i));}}
 let data;try{data=await r.json();}catch{data=null;}
 const expectedStatuses=Array.isArray(expected)?expected:[expected];
 log(`${c?.role??'anonymous'} ${body?'POST':'GET'} ${path}`,expectedStatuses.includes(r.status)?'PASS':'FAIL',{expectedStatus:expected,actualStatus:r.status,code:data?.code,requestId:data?.requestId});
 assert.ok(expectedStatuses.includes(r.status),'Unexpected status; see sanitized HTTP evidence');return {status:r.status,data};
}
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(body));return Buffer.concat([size,body,crc]);}
function png(){const h=Buffer.alloc(13);h.writeUInt32BE(2,0);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,30,100,70,255,60,120,80,255]))),chunk('IEND',Buffer.alloc(0))]);}
const op=()=>({operationId:randomUUID()}),submit=(id,ids)=>call(tutor,`lessons/${id}/completion-submit`,200,{...op(),report:'Synthetic Staging evidence: completed the agreed exercises and reviewed learning outcomes.',evidenceIds:ids});
async function upload(c,id){const intent=(await call(c,`lessons/${id}/evidence/upload-intent`,201,op())).data;const body=new FormData();body.append('file',new Blob([png()],{type:'image/png'}),'synthetic-test.png');await call(c,`lessons/${id}/evidence/${intent.evidenceId}/content`,201,body);return intent.evidenceId;}
async function provider(operation,status,eventId=randomUUID()){
 const body={eventId,operationId:operation.id,status,amountMinor:operation.amountMinor,currency:'VND'},raw=JSON.stringify(body),timestamp=Math.floor(Date.now()/1000).toString();
 const key=createHmac('sha256',Buffer.from(env.CSRF_HMAC_KEY,'base64url')).update(`tnm.wallet.provider.sandbox.v1:${project}`).digest();
 return call(null,'payments/webhooks/provider',200,body,{headers:{'X-Provider-Timestamp':timestamp,'X-Provider-Signature':createHmac('sha256',key).update(timestamp+'.'+raw).digest('hex')}});
}
async function bind(actor){await db.query('BEGIN');await db.query("SELECT set_config('tnm.actor_user_id',$1,true)",[actor]);}
async function integrity(label){
 const [x]=(await db.query("SELECT (SELECT count(*) FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING COALESCE(sum(e.amount_minor),0)<>0 OR count(e.id)<2) q)::int AS bad,(SELECT COALESCE(sum(balance_minor),0)::text FROM public.financial_account_balances) AS total,(SELECT count(*) FROM public.financial_account_balances WHERE account_type='user_available' AND balance_minor<0)::int AS negative")).rows;
 assert.equal(x.bad,0);assert.equal(x.total,'0');assert.equal(x.negative,0);
 const baseline=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/lesson-earnings-baseline.local.json',import.meta.url)));
 const current=(await db.query('SELECT * FROM public.financial_account_balances')).rows;
 let untouched=0;for(const old of baseline.balances.filter(b=>b.owner_user_id&&!clients.some(c=>c.account.appUserId===b.owner_user_id))){assert.equal(current.find(b=>b.financial_account_id===old.financial_account_id).balance_minor,String(old.balance_minor));untouched++;}assert.equal(untouched,38);
 const tx=(await db.query('select * from public.ledger_transactions')).rows,entries=(await db.query('select * from public.ledger_entries')).rows;
 for(const old of baseline.transactions)assert.deepEqual(JSON.parse(JSON.stringify(tx.find(t=>t.id===old.id))),old);
 for(const old of baseline.entries)assert.deepEqual(JSON.parse(JSON.stringify(entries.find(t=>t.id===old.id))),old);
 log(`${label}: balanced ledger, no overdraft, historical rows immutable, other 38 wallets unchanged`);
}
try{
 await db.connect();assert.equal((await db.query('select current_user as role')).rows[0].role,'tnm_backend');
 await call(null,'wallet/me/earnings',401);
 for(const c of clients){c.csrf=(await call(c,'auth/csrf',200)).data.csrfToken;const r=(await call(c,'auth/login',200,{email:c.account.email,password:c.account.password})).data;c.csrf=r.csrfToken;assert.equal(r.user.role,c.role);}
 const resume=process.argv.includes('--resume');
 const initial=(await call(tutor,'wallet/me/earnings',200)).data;objects.initialEarnings=initial;
 if(!resume){
 assert.equal(initial.withdrawableEarningsMinor,'0','First run must not credit historical fixture/self-completed settlement');log('Fixture/top-up/old self-settlement gives zero eligible earnings');
 await call(tutor,'payout-requests',409,{...op(),amountMinor:'1',currency:'VND'});
 }
 await call(learner,'wallet/me/earnings',403);await call(tutor,'admin/finance/disputes',403);
 const lessons=(await db.query("SELECT l.id,l.status,l.fee_per_session_minor::text AS fee,r.goal FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.goal LIKE 'lesson-evidence-v1:r2:%-fixture' AND l.learner_id=$1 ORDER BY r.goal",[learner.account.appUserId])).rows;
 assert.equal(lessons.length,4);objects.lessons=lessons;
 const approval=lessons.find(l=>l.goal.includes(':approval-')),refund=lessons.find(l=>l.goal.includes(':admin-refund-')),release=lessons.find(l=>l.goal.includes(':admin-release-')),rollback=lessons.find(l=>l.goal.includes(':rollback-'));
 for(const lesson of lessons.slice(0,3)){if(resume){await bind(learner.account.appUserId);const [r]=(await db.query('SELECT id FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=$1',[lesson.id])).rows;await db.query('ROLLBACK');objects[lesson.id]=(await call(learner,`payments/${r.id}`,200)).data;}else objects[lesson.id]=(await call(learner,'wallet/me/escrows',201,{...op(),lessonId:lesson.id})).data;}
 const hold=objects[approval.id];
 let intent;
 if(!resume){
 await call(tutor,`wallet/me/escrows/${hold.id}/settle`,403,op());
 await call(tutor,`lessons/${approval.id}/complete`,400,op());
 await call(tutor,`lessons/${approval.id}/completion-submit`,400,{...op(),report:'Complete lesson report with no supporting image.',evidenceIds:[]});
 const [future]=(await db.query("SELECT l.id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.learner_id=$1 AND t.user_id=$2 AND l.ends_at>now() AND l.status='scheduled' ORDER BY l.starts_at LIMIT 1",clients.map(c=>c.account.appUserId))).rows;
 if(future)await call(tutor,`lessons/${future.id}/evidence/upload-intent`,409,op());else log('Before end-time evidence rejection','BLOCKED',{reason:'No future scheduled participant fixture'});
 intent=(await call(tutor,`lessons/${approval.id}/evidence/upload-intent`,201,op())).data;
 let form=new FormData();form.append('file',new Blob(['<svg onload="alert(1)"/>'],{type:'image/png'}),'spoof.png');await call(tutor,`lessons/${approval.id}/evidence/${intent.evidenceId}/content`,400,form);
 form=new FormData();form.append('file',new Blob([Buffer.alloc(5242881)],{type:'image/png'}),'too-big.png');await call(tutor,`lessons/${approval.id}/evidence/${intent.evidenceId}/content`,413,form);
 await call(learner,`lessons/${approval.id}/evidence/${intent.evidenceId}`,404);
 form=new FormData();form.append('file',new Blob([png()],{type:'image/png'}),'synthetic-test.png');await call(tutor,`lessons/${approval.id}/evidence/${intent.evidenceId}/content`,201,form);
 await call(learner,`lessons/${approval.id}/evidence/${intent.evidenceId}`,404);
 const submission={...op(),report:'Synthetic Staging report: learner exercises completed and reviewed at end of lesson.',evidenceIds:[intent.evidenceId]};
 await call(tutor,`lessons/${approval.id}/completion-submit`,400,{...submission,status:'completed',amountMinor:'1',ownerId:learner.account.appUserId});
 await call(tutor,`lessons/${approval.id}/completion-submit`,200,submission);await call(tutor,`lessons/${approval.id}/completion-submit`,200,submission);
 const waiting=(await call(learner,`lessons/${approval.id}/completion`,200)).data;assert.equal(waiting.status,'awaiting_learner_confirmation');assert.equal(waiting.escrow.status,'held');
 assert.equal((await call(tutor,'wallet/me/earnings',200)).data.withdrawableEarningsMinor,'0');
 await call(tutor,`wallet/me/escrows/${hold.id}/settle`,403,op());
 const signed=(await call(learner,`lessons/${approval.id}/evidence/${intent.evidenceId}`,200)).data;
 assert.equal(signed.expiresIn,60);assert.ok((await fetch(signed.url)).ok);log('Participant signed evidence readable; short 60-second URL');
 const publicUrl=new URL(signed.url);publicUrl.pathname=publicUrl.pathname.replace('/object/sign/','/object/public/');publicUrl.search='';assert.ok(!(await fetch(publicUrl)).ok);log('Private evidence unavailable through public bucket URL');
 form=new FormData();form.append('file',new Blob([png()],{type:'image/png'}),'unchanged.png');await call(tutor,`lessons/${approval.id}/evidence/${intent.evidenceId}/content`,201,form);
 }else{const state=(await call(learner,`lessons/${approval.id}/completion`,200)).data;intent={evidenceId:state.evidence.find(e=>e.status==='ready').id};}
 // The review and its final ledger posting share one transaction and one idempotency identity.
 const review={...op(),decision:'approve',assessment:'The agreed lesson was completed; I reviewed the report and evidence.',rating:1};
 await call(tutor,`lessons/${approval.id}/completion-review`,403,review);
 await call(learner,`lessons/${approval.id}/completion-review`,403,review,{csrf:false});
 const races=await Promise.all([call(learner,`lessons/${approval.id}/completion-review`,200,review),call(learner,`lessons/${approval.id}/completion-review`,200,review)]);
 assert.equal(races[0].data.status,'completion_confirmed');assert.equal(races[1].data.status,'completion_confirmed');
 assert.equal((await call(tutor,'wallet/me/earnings',200)).data.withdrawableEarningsMinor,approval.fee);log('Learner confirmation settles exactly once; low quality rating does not confiscate fee');
 await call(learner,`lessons/${approval.id}/completion-review`,409,{...review,...op()});
 await call(learner,`payments/${hold.id}/refund-request`,409,{...op(),reason:'Already settled cannot be refunded again'});
 await integrity('Confirmed settlement');
 // No escrow: failed review rolls its assessment, completion state and receipt back together.
 const rollImage=await upload(tutor,rollback.id);await submit(rollback.id,[rollImage]);
 await call(learner,`lessons/${rollback.id}/completion-review`,409,{...review,...op()});
 const rolled=(await call(learner,`lessons/${rollback.id}/completion`,200)).data;assert.equal(rolled.status,'awaiting_learner_confirmation');assert.equal(rolled.assessment,null);log('Missing escrow: review transaction rollback leaves no assessment/settlement');
 for(const lesson of [refund,release]){
  const image=await upload(tutor,lesson.id);await submit(lesson.id,[image]);
  const r=(await call(learner,`lessons/${lesson.id}/completion-review`,200,{...op(),decision:'dispute',assessment:'Synthetic Staging dispute: the agreed lesson result requires administrator review.'})).data;
  objects[`dispute-${lesson.id}`]=r.disputeId;
  const d=(await call(learner,`lessons/${lesson.id}/completion`,200)).data;assert.equal(d.escrow.status,'disputed');
  await call(tutor,`wallet/me/escrows/${objects[lesson.id].id}/settle`,403,op());
  await call(learner,`payments/${objects[lesson.id].id}/refund-request`,409,{...op(),reason:'Disputed funds require administrator decision'});
 }
 const responseImage=await upload(learner,refund.id);await call(learner,`lessons/${refund.id}/disputes/evidence`,201,{...op(),evidenceId:responseImage});
 await call(tutor,`lessons/${refund.id}/evidence/${responseImage}`,200);log('Learner response evidence shared only after immutable dispute attachment');
 // Database role evidence is distinct from Admin HTTP authentication, which requires an Admin secret.
 const [admin]=(await db.query("SELECT id FROM public.users WHERE role='admin' AND status='active' ORDER BY id LIMIT 1")).rows;
 assert.ok(admin,'Active existing Admin required; never provision/escalate roles in this test');
 for(const [lesson,outcome] of [[refund,'refund'],[release,'release']]){
  await bind(admin.id);try{await db.query('SELECT tnm_private.lesson_workflow($1::uuid,$2::uuid,$3,$4::jsonb)',[admin.id,lesson.id,'resolve',JSON.stringify({disputeId:objects[`dispute-${lesson.id}`],outcome,reason:'Namespaced Staging adjudication: reviewed report, image and participant assessment.'})]);await db.query('COMMIT');log(`Restricted-role SQL: existing Admin full ${outcome}`);}catch(e){await db.query('ROLLBACK');throw e;}
  const d=(await call(learner,`lessons/${lesson.id}/completion`,200)).data;assert.equal(d.escrow.status,outcome==='refund'?'refunded':'settled');
  await call(tutor,`wallet/me/escrows/${objects[lesson.id].id}/settle`,403,op());
  await bind(admin.id);try{await assert.rejects(()=>db.query('SELECT tnm_private.lesson_workflow($1::uuid,$2::uuid,$3,$4::jsonb)',[admin.id,lesson.id,'resolve',JSON.stringify({disputeId:objects[`dispute-${lesson.id}`],outcome:outcome==='refund'?'release':'refund',reason:'Conflicting final decision must not post again'})]),e=>e.code==='TF004');}finally{await db.query('ROLLBACK');}log(`Final ${outcome} cannot be reversed into another outcome`);
 }
 log('Admin authenticated HTTP approve/refund','BLOCKED',{reason:'Only participant accounts in manifest; AUTH_STAGING_TEST_PASSWORD not configured. SQL tnm_backend authorization verified separately.'});
 const earned=BigInt(approval.fee)+BigInt(release.fee);assert.equal((await call(tutor,'wallet/me/earnings',200)).data.withdrawableEarningsMinor,earned.toString());
 await call(tutor,'payout-requests',409,{...op(),amountMinor:'30000000',currency:'VND'});
 const payoutBody={...op(),amountMinor:(earned/2n+1n).toString(),currency:'VND'};
 const payouts=await Promise.all([call(tutor,'payout-requests',[201,409],payoutBody),call(tutor,'payout-requests',[201,409],{...payoutBody,...op()})]);assert.deepEqual(payouts.map(x=>x.status).sort(),[201,409]);
 const pending=payouts.find(p=>p.status===201).data;await provider(pending,'failed');assert.equal((await call(tutor,'wallet/me/earnings',200)).data.withdrawableEarningsMinor,earned.toString());
 const cancel=(await call(tutor,'payout-requests',201,{...op(),amountMinor:'10000',currency:'VND'})).data;await call(tutor,`payout-requests/${cancel.id}/cancel`,201,op());
 const paid=(await call(tutor,'payout-requests',201,{...op(),amountMinor:'10000',currency:'VND'})).data;const eventId=randomUUID();await provider(paid,'succeeded',eventId);await provider(paid,'succeeded',eventId);
 assert.equal((await call(tutor,'wallet/me/earnings',200)).data.withdrawableEarningsMinor,(earned-10000n).toString());log('Concurrent payouts, failure release, cancel release, duplicate success consume only attributed earnings');
 const [other]=(await db.query('SELECT l.id FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.learner_id<>$1 AND t.user_id<>$2 ORDER BY l.id LIMIT 1',clients.map(c=>c.account.appUserId))).rows;
 if(other){for(const c of clients){await call(c,`lessons/${other.id}/completion`,404);await call(c,`lessons/${other.id}/evidence/upload-intent`,404,op());}}else log('Cross-account real lesson IDOR','BLOCKED',{reason:'No third-party lesson exists; no change to other accounts allowed'});
 await bind(learner.account.appUserId);try{
  const [grants]=(await db.query("SELECT has_table_privilege(current_user,'tnm_private.tutor_earning_lots','INSERT') AS earnings_write,has_function_privilege(current_user,'tnm_private.lesson_escrow_finalize(uuid,uuid,text)','EXECUTE') AS direct_settle,has_function_privilege(current_user,'tnm_private.wallet_sandbox_legacy_command(uuid,text,jsonb)','EXECUTE') AS legacy,has_table_privilege('anon','tnm_private.lesson_evidence','SELECT') AS anon_read")).rows;
  assert.deepEqual(grants,{earnings_write:false,direct_settle:false,legacy:false,anon_read:false});
 }finally{await db.query('ROLLBACK');}log('Runtime grants prevent direct ledger/earnings/settlement bypass; evidence private');
 await integrity('Final earnings/dispute/payout');
}catch(e){log('Unresolved workflow failure','FAIL',{code:e.code??e.name});process.exitCode=1;}
finally{
 for(const c of clients)if(c.csrf){try{await call(c,'auth/logout',204,{});}catch{process.exitCode=1;}}
 await db.end();const dir=new URL('../../../artifacts/lesson-evidence-staging/',import.meta.url);fs.mkdirSync(dir,{recursive:true});
 const result=JSON.stringify({project,at:new Date().toISOString(),checks,objects},null,2);fs.writeFileSync(new URL(`checks-${Date.now()}.json`,dir),result);fs.writeFileSync(new URL('checks.json',dir),result);
 console.log(JSON.stringify({pass:checks.filter(c=>c.result==='PASS').length,fail:checks.filter(c=>c.result==='FAIL').length,blocked:checks.filter(c=>c.result==='BLOCKED').length}));
}
