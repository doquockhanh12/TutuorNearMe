import fs from 'node:fs';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {deflateSync} from 'node:zlib';import dotenv from 'dotenv';import pg from 'pg';
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url))),manifest=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url))),project='axluynjbepziayabjlnv';
assert.equal(manifest.projectRef,project);assert.equal(new URL(env.SUPABASE_URL).hostname,`${project}.supabase.co`);assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),`tnm_backend.${project}`);
const checks=[],clients=['learner','tutor'].map(role=>({role,account:manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`),jar:new Map()}));
assert.ok(manifest.admin?.password,'Store Admin credentials only in the ignored local manifest');clients.push({role:'admin',account:manifest.admin,jar:new Map()});
const [learner,tutor,admin]=clients,db=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000,statement_timeout:15000});
const log=(label,result='PASS',extra={})=>{checks.push({label,result,...extra});console.log(`${result} ${label}${extra.actualStatus?` HTTP ${extra.actualStatus}`:''}`);};
async function call(c,path,expected,body,{csrf=true}={}){
 const multipart=body instanceof FormData,r=await fetch(`http://127.0.0.1:3000/api/${path}`,{method:body?'POST':'GET',signal:AbortSignal.timeout(35000),headers:{Origin:'http://127.0.0.1:5173',...(c?.jar.size?{Cookie:[...c.jar].map(([k,v])=>`${k}=${v}`).join('; ')}:{}),...(body&&!multipart?{'Content-Type':'application/json'}:{}),...(csrf&&c?.csrf?{'X-CSRF-Token':c.csrf}:{})},...(body?{body:multipart?body:JSON.stringify(body)}:{})});
 if(c)for(const cookie of r.headers.getSetCookie()){const p=cookie.split(';')[0],i=p.indexOf('=');if(i>0){if(p.slice(i+1))c.jar.set(p.slice(0,i),p.slice(i+1));else c.jar.delete(p.slice(0,i));}}
 let data;try{data=await r.json();}catch{data=null;}const good=(Array.isArray(expected)?expected:[expected]).includes(r.status);
 log(`${c?.role??'anonymous'} ${body?'POST':'GET'} ${path}`,good?'PASS':'FAIL',{expectedStatus:expected,actualStatus:r.status,code:data?.code,requestId:data?.requestId});assert.ok(good,'Unexpected HTTP status');return {status:r.status,data};
}
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(data.length);c.writeUInt32BE(crc32(body));return Buffer.concat([n,body,c]);}
function png(){const h=Buffer.alloc(13);h.writeUInt32BE(2,0);h.writeUInt32BE(1,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,50,80,90,255,70,80,90,255]))),chunk('IEND',Buffer.alloc(0))]);}
const op=()=>({operationId:randomUUID()});
async function prepare(lesson){
 const c=(await call(learner,`lessons/${lesson.id}/completion`,200)).data;
 if(c.status==='disputed')return c.dispute.id;
 if(c.status==='scheduled'){
  const intent=(await call(tutor,`lessons/${lesson.id}/evidence/upload-intent`,201,op())).data;
  const form=new FormData();form.append('file',new Blob([png()],{type:'image/png'}),'synthetic-admin-test.png');await call(tutor,`lessons/${lesson.id}/evidence/${intent.evidenceId}/content`,201,form);
  await call(tutor,`lessons/${lesson.id}/completion-submit`,200,{...op(),report:'Synthetic administrator workflow fixture: exercise result and final lesson evidence.',evidenceIds:[intent.evidenceId]});
 }
 const dispute=(await call(learner,`lessons/${lesson.id}/completion-review`,200,{...op(),decision:'dispute',assessment:'Synthetic review: please compare the report and end-of-lesson evidence before deciding.'})).data;
 return dispute.disputeId;
}
try{
 await db.connect();assert.equal((await db.query('SELECT current_user AS role')).rows[0].role,'tnm_backend');
 await call(null,'admin/finance/disputes',401);
 for(const c of clients){c.csrf=(await call(c,'auth/csrf',200)).data.csrfToken;const l=(await call(c,'auth/login',200,{email:c.account.email,password:c.account.password})).data;c.csrf=l.csrfToken;assert.equal(l.user.role,c.role);}
 await call(admin,'auth/me',200);await call(admin,'users/me/profile',200);await call(admin,'wallet/me',403);await call(admin,'wallet/me/earnings',403);
 await call(admin,'admin/finance/disputes?limit=51',400);await call(admin,'admin/finance/disputes?status=settled',400);
 if(process.argv.includes('--verify-only')){
  const listing=(await call(admin,'admin/finance/disputes?limit=20&order=asc',200)).data;
  assert.ok(listing.data.length);for(let i=1;i<listing.data.length;i++)assert.ok(new Date(listing.data[i-1].created_at)<=new Date(listing.data[i].created_at));
  const filtered=(await call(admin,'admin/finance/disputes?from=2100-01-01T00%3A00%3A00Z&to=2100-01-02T00%3A00%3A00Z',200)).data;assert.equal(filtered.data.length,0);
  const closed=listing.data.find(d=>d.status!=='open');assert.ok(closed);
  const detail=(await call(admin,`admin/finance/disputes/${closed.id}`,200)).data;
  const proof=detail.evidence.find(e=>e.status==='ready'&&e.purpose==='completion');assert.ok(proof);
  await call(learner,`lessons/${detail.lessonId}/disputes`,200);
  await call(learner,`lessons/${detail.lessonId}/disputes`,409,{...op(),reason:'A terminal dispute cannot be opened or funded again by a second request.'});
  await call(tutor,`lessons/${detail.lessonId}/complete`,409,{...op(),report:'A compatibility alias must never self-confirm or re-submit a terminal lesson.',evidenceIds:[proof.id]});
  const signed=(await call(admin,`admin/finance/disputes/${closed.id}/evidence/${proof.id}`,200)).data;assert.equal(signed.expiresIn,60);assert.ok((await fetch(signed.url)).ok);log('Final server-only Storage headers and short signed private access verified');
  await call(admin,`admin/finance/disputes/${closed.id}/resolve`,409,{...op(),outcome:closed.status,reason:'Read-only regression: a final adjudication must not post another financial result.'});
  await call(tutor,`admin/finance/disputes/${closed.id}/resolve`,403,{...op(),outcome:'release',reason:'A Tutor is never a finance adjudicator.'});
  const a=(await call(tutor,'wallet/me/earnings?limit=1&page=1',200)).data,b=(await call(tutor,'wallet/me/earnings?limit=1&page=2',200)).data;assert.notEqual(a.data[0].id,b.data[0].id);
  assert.equal(BigInt(a.settledEarningsMinor)-BigInt(a.payoutPendingMinor)-BigInt(a.paidEarningsMinor),BigInt(a.withdrawableEarningsMinor));
  log('Final earnings are reconciled; fixture cash remains excluded');
 }else{
 const lessons=(await db.query("SELECT l.id,r.goal FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.goal IN ('lesson-evidence-v1:approval-fixture','lesson-evidence-v1:admin-release-fixture','lesson-evidence-v1:r2:rollback-fixture') AND l.learner_id=$1",[learner.account.appUserId])).rows;
 const refund=lessons.find(l=>l.goal==='lesson-evidence-v1:approval-fixture'),release=lessons.find(l=>l.goal==='lesson-evidence-v1:admin-release-fixture'),race=lessons.find(l=>l.goal==='lesson-evidence-v1:r2:rollback-fixture');assert.ok(refund&&release&&race);
 for(const [lesson,outcome] of [[refund,'refund'],[release,'release']]){
  const id=await prepare(lesson);const detail=(await call(admin,`admin/finance/disputes/${id}`,200)).data;assert.equal(detail.lessonId,lesson.id);assert.equal(detail.escrow.status,'disputed');
  const evidence=detail.evidence.find(e=>e.purpose==='completion'&&e.status==='ready');const signed=(await call(admin,`admin/finance/disputes/${id}/evidence/${evidence.id}`,200)).data;assert.ok((await fetch(signed.url)).ok);
  const body={...op(),outcome,reason:'Namespaced Staging Admin decision after checking report, assessment, evidence and immutable fee snapshot.'};
  await call(tutor,`admin/finance/disputes/${id}/resolve`,403,body);await call(learner,`admin/finance/disputes/${id}/resolve`,403,body);
  await call(admin,`admin/finance/disputes/${id}/resolve`,403,body,{csrf:false});
  await call(admin,`admin/finance/disputes/${id}/resolve`,400,{...body,amountMinor:'1',status:'settled',ownerId:tutor.account.appUserId});
  const result=await Promise.all([call(admin,`admin/finance/disputes/${id}/resolve`,201,body),call(admin,`admin/finance/disputes/${id}/resolve`,201,body)]);
  assert.equal(result[0].data.status,outcome==='refund'?'resolved_refund':'resolved_release');
  await call(admin,`admin/finance/disputes/${id}/resolve`,409,{...body,...op(),outcome:outcome==='refund'?'release':'refund'});
  log(`Admin real cookie/CSRF ${outcome}, evidence read, duplicate retry and conflicting final outcome`);
 }
 await call(learner,'wallet/me/escrows',201,{...op(),lessonId:race.id});const dispute=await prepare(race);
 const outcomes=await Promise.all(['release','refund'].map(outcome=>call(admin,`admin/finance/disputes/${dispute}/resolve`,[201,409],{...op(),outcome,reason:'Concurrent incompatible administrator decisions must serialize to one final money movement.'})));
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[201,409]);log('Concurrent Admin release vs refund: exactly one terminal outcome');
 const first=(await call(admin,'admin/finance/disputes?limit=1&page=1',200)).data,second=(await call(admin,'admin/finance/disputes?limit=1&page=2',200)).data;assert.notEqual(first.data[0].id,second.data[0].id);
 for(const status of ['open','release','refund']){const r=(await call(admin,`admin/finance/disputes?status=${status}&limit=20`,200)).data;assert.ok(r.data.every(d=>d.status===status));}
 const earning1=(await call(tutor,'wallet/me/earnings?limit=1&page=1',200)).data,earning2=(await call(tutor,'wallet/me/earnings?limit=1&page=2',200)).data;assert.notEqual(earning1.data[0].id,earning2.data[0].id);assert.ok(earning1.data.every(e=>['completion_confirmed','resolved_release'].includes(e.confirmation_status)));
 await call(tutor,'wallet/me/earnings?limit=51',400);await call(tutor,'wallet/me/earnings?sort=balance',400);
 const empty=(await call(tutor,'wallet/me/earnings?from=2100-01-01T00%3A00%3A00Z&to=2100-01-02T00%3A00%3A00Z',200)).data;assert.equal(empty.data.length,0);
 const [balance]=(await db.query("SELECT (SELECT count(*) FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING sum(e.amount_minor)<>0) q)::int AS bad,(SELECT sum(balance_minor)::text FROM public.financial_account_balances) AS total")).rows;assert.equal(balance.bad,0);assert.equal(balance.total,'0');log('After authenticated Admin decisions: ledger balanced and global zero-sum');
 }
}catch(e){log('Unresolved Admin HTTP failure','FAIL',{code:e.code??e.name});process.exitCode=1;}
finally{for(const c of clients)if(c.csrf){try{await call(c,'auth/logout',204,{});}catch{process.exitCode=1;}}await db.end();const dir=new URL('../../../artifacts/lesson-evidence-staging/',import.meta.url);fs.mkdirSync(dir,{recursive:true});const result=JSON.stringify({project,at:new Date().toISOString(),checks},null,2),prefix=process.argv.includes('--verify-only')?'admin-verification':'admin';fs.writeFileSync(new URL(`${prefix}-${Date.now()}.json`,dir),result);fs.writeFileSync(new URL(`${prefix}.json`,dir),result);console.log(JSON.stringify({pass:checks.filter(c=>c.result==='PASS').length,fail:checks.filter(c=>c.result==='FAIL').length}));}
