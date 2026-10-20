// Live Staging only. Imports are side-effect free; secrets never enter evidence.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID,createHash,createHmac } from 'node:crypto';
import dotenv from 'dotenv';
import pg from 'pg';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

export const project='axluynjbepziayabjlnv';
export async function createStagingRuntime({testRun=`financial-e2e-${Date.now()}-${randomUUID().slice(0,8)}`}={}){
 const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
 const manifest=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
 const url=new URL(env.DATABASE_URL);
 assert.equal(manifest.projectRef,project);assert.equal(new URL(env.SUPABASE_URL).origin,`https://${project}.supabase.co`);
 assert.equal(decodeURIComponent(url.username),`tnm_backend.${project}`);assert.ok(url.hostname.endsWith('.pooler.supabase.com'));
 assert.equal(url.pathname,'/postgres');
 for(const name of url.searchParams.keys())assert.ok(!['host','hostaddr','port','user','username','password','dbname','database','options','service'].includes(name.toLowerCase()));
 const db=new pg.Pool({connectionString:env.DATABASE_URL,max:10,connectionTimeoutMillis:12000,statement_timeout:20000});
 assert.equal((await db.query('SELECT current_user AS role')).rows[0].role,'tnm_backend');
 const dir=new URL(`../../../artifacts/staging-test/${testRun}/`,import.meta.url);fs.mkdirSync(dir,{recursive:true});
 const checks=fs.existsSync(new URL('checks.json',dir))?JSON.parse(fs.readFileSync(new URL('checks.json',dir))):[];
 const objects=fs.existsSync(new URL('objects.json',dir))?JSON.parse(fs.readFileSync(new URL('objects.json',dir))):{};
 const clients={};
 for(const role of ['learner','tutor']){
  const account=manifest.accounts.find(a=>a.email===`tnm-stage-${role}02@example.test`);assert.ok(account?.password);
  clients[role]={role,account,jar:new Map(),csrf:null};
 }
 if(manifest.admin?.password)clients.admin={role:'admin',account:manifest.admin,jar:new Map(),csrf:null};
 const outsider=manifest.accounts.find(a=>a.email==='tnm-stage-learner03@example.test');
 if(outsider?.password)clients.outsiderLearner={role:'learner',account:outsider,jar:new Map(),csrf:null};
 const outsiderTutor=manifest.accounts.find(a=>a.email==='tnm-stage-tutor03@example.test');
 if(outsiderTutor?.password)clients.outsiderTutor={role:'tutor',account:outsiderTutor,jar:new Map(),csrf:null};
 const record=(label,result='PASS',extra={})=>{
  if(typeof result==='boolean')result=result?'PASS':'FAIL';
  const row={testRunId:testRun,at:new Date().toISOString(),label,result,...extra};checks.push(row);
  fs.writeFileSync(new URL('checks.json',dir),JSON.stringify(checks,null,2));
  console.log(`${result} ${label}${row.actualStatus?` HTTP ${row.actualStatus}`:''}${row.code?` ${row.code}`:''}`);
  return row;
 };
 const base='http://127.0.0.1:3000/api/',origin='http://127.0.0.1:5173';
 const request=async(client,method,path,{body,csrf=true,headers={},signal}={})=>{
  const multipart=body instanceof FormData;
  const response=await fetch(base+path,{method,redirect:'error',signal:signal??AbortSignal.timeout(35000),headers:{Origin:origin,Accept:'application/json',
   ...(client?.jar.size?{Cookie:[...client.jar].map(([key,value])=>`${key}=${value}`).join('; ')}:{}),
   ...(body!==undefined&&!multipart?{'Content-Type':'application/json'}:{}),...(csrf&&client?.csrf?{'X-CSRF-Token':client.csrf}:{}),...headers},
   ...(body!==undefined?{body:multipart?body:JSON.stringify(body)}:{})});
  if(client)for(const cookie of response.headers.getSetCookie()){
   const pair=cookie.split(';')[0],i=pair.indexOf('=');if(i>0){if(pair.slice(i+1))client.jar.set(pair.slice(0,i),pair.slice(i+1));else client.jar.delete(pair.slice(0,i));}
  }
  let data;try{data=await response.json();}catch{data=null;}
  return {status:response.status,data,requestId:response.headers.get('x-request-id')??data?.requestId};
 };
 const call=async(client,path,expected,body,options={})=>{
  const method=options.method??(body===undefined?'GET':'POST'),result=await request(client,method,path,{body,...options});
  const valid=(Array.isArray(expected)?expected:[expected]).includes(result.status);
  record(options.label??`${client?.role??'anonymous'} ${method} ${path}`,valid?'PASS':'FAIL',{
   expectedStatus:expected,actualStatus:result.status,code:result.data?.code,requestId:result.requestId});
  assert.ok(valid,'Unexpected HTTP status; see sanitized evidence');return result;
 };
 const asActor=async(client,work)=>{
  const connection=await db.connect();
  try{await connection.query('BEGIN');await connection.query("SELECT set_config('tnm.actor_user_id',$1,true)",[client.account.appUserId]);
   const result=await work(connection);await connection.query('COMMIT');return result;
  }catch(error){await connection.query('ROLLBACK');throw error;}finally{connection.release();}
 };
 const baseline=fs.existsSync(new URL('baseline.local.json',dir))?JSON.parse(fs.readFileSync(new URL('baseline.local.json',dir))):(await db.query(`SELECT
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.financial_account_id) FROM public.financial_account_balances a) AS balances,
  (SELECT count(*)::int FROM public.ledger_transactions) AS transaction_count,
  (SELECT count(*)::int FROM public.ledger_entries) AS entry_count,
  (SELECT md5(COALESCE(string_agg(to_jsonb(t)::text,'|' ORDER BY t.id),'')) FROM public.ledger_transactions t WHERE t.status='posted') AS transaction_digest,
  (SELECT md5(COALESCE(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id),'')) FROM public.ledger_entries e) AS entry_digest,
  clock_timestamp() AS captured_at`)).rows[0];
 if(!fs.existsSync(new URL('baseline.local.json',dir)))fs.writeFileSync(new URL('baseline.local.json',dir),JSON.stringify(baseline,null,2),{mode:0o600});
 const securitySnapshot=async()=>{
  const row=(await db.query(`SELECT
   (SELECT md5(COALESCE(string_agg(to_jsonb(t)::text,'|' ORDER BY t.id),'')) FROM public.ledger_transactions t) AS transactions,
   (SELECT md5(COALESCE(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id),'')) FROM public.ledger_entries e) AS entries,
   (SELECT count(*)::int FROM public.core_api_mutation_receipts) AS receipts`)).rows[0];
  return row;
 };
 const integrity=async(label)=>{
  const row=(await db.query(`SELECT
   (SELECT count(*)::int FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING count(e.id)<2 OR COALESCE(sum(e.amount_minor),0)<>0) q) AS unbalanced,
   (SELECT count(*)::int FROM public.financial_account_balances WHERE account_type='user_available' AND balance_minor<0) AS negative,
   (SELECT count(*)::int FROM (SELECT idempotency_key FROM public.ledger_transactions GROUP BY idempotency_key HAVING count(*)>1) q) AS duplicates`)).rows[0];
  assert.deepEqual(row,{unbalanced:0,negative:0,duplicates:0});
  const current=(await db.query('SELECT financial_account_id,owner_user_id,balance_minor::text AS balance_minor FROM public.financial_account_balances')).rows;
  const pair=new Set([clients.learner.account.appUserId,clients.tutor.account.appUserId]);let protectedWallets=0;
  for(const previous of baseline.balances.filter(a=>a.owner_user_id&&!pair.has(a.owner_user_id))){
   assert.equal(current.find(a=>a.financial_account_id===previous.financial_account_id)?.balance_minor,String(previous.balance_minor));protectedWallets++;
  }
  assert.equal(protectedWallets,38);
  record(`${label}: posted ledger balanced, no overdraft or duplicate keys; other 38 wallets unchanged`,'PASS',row);
  return row;
 };
 const provider=async(operation,status,{eventId=randomUUID(),timestamp=Math.floor(Date.now()/1000).toString(),signature,amountMinor=operation.amountMinor,currency='VND',expected=200}={})=>{
  const body={operationId:operation.id,eventId,status,amountMinor,currency},raw=JSON.stringify(body);
  const key=createHmac('sha256',Buffer.from(env.CSRF_HMAC_KEY,'base64url')).update(`tnm.wallet.provider.sandbox.v1:${project}`).digest();
  const mac=createHmac('sha256',key).update(timestamp+'.'+raw).digest('hex');
  return call(null,'payments/webhooks/provider',expected,body,{headers:{'X-Provider-Timestamp':timestamp,'X-Provider-Signature':signature??mac}});
 };
 const login=async(client)=>{
  client.csrf=(await call(client,'auth/csrf',200)).data.csrfToken;
  let result;
  for(let attempt=0;attempt<3;attempt++){
   const response=await call(client,'auth/login',[200,429],{email:client.account.email,password:client.account.password});
   if(response.status===200){result=response.data;break;}
   record('Login rate limit enforced; respecting next window','PASS',{actualStatus:429});await wait(61000);
  }
  assert.ok(result,'Login remained rate limited after bounded retries');client.authenticated=true;
  assert.equal(result.user.role,client.role);if(client.account.appUserId)assert.equal(result.user.id,client.account.appUserId);else client.account.appUserId=result.user.id;
  client.csrf=result.csrfToken;return result.user;
 };
 const wait=async(ms)=>{const end=Date.now()+ms;let next=Date.now()+30000;while(Date.now()<end){await new Promise(resolve=>setTimeout(resolve,Math.min(2000,end-Date.now())));if(Date.now()>=next){console.log(`WAIT ${Math.ceil((end-Date.now())/1000)}s; respecting server clock/rate limits`);next=Date.now()+30000;}}};
 const save=(name,data)=>{assert.match(name,/^[a-zA-Z0-9_.-]+$/);fs.writeFileSync(new URL(name,dir),JSON.stringify(data,null,2),{mode:0o600});};
 // Audit tables stay inaccessible to tnm_backend; this separate privileged observer executes SELECT only.
 const readRequestAudits=async id=>{
  assert.match(id,/^[0-9a-f-]{36}$/);
  assert.match(testRun,/^(?:pre-match-|p0-closeout-)[A-Za-z0-9_-]{6,80}$/);
  const query=`SELECT a.action,a.metadata FROM public.audit_logs a JOIN public.tutoring_requests r ON r.id=a.entity_id
   WHERE a.entity_type='tutoring_requests' AND a.entity_id='${id}'::uuid AND a.action LIKE 'request.tuition.%'
   AND r.learner_id='${clients.learner.account.appUserId}'::uuid ORDER BY a.created_at,a.id`;
  const {stdout}=await promisify(execFile)(fileURLToPath(new URL('../../../node_modules/@supabase/cli-windows-x64/bin/supabase.exe',import.meta.url)),
   ['db','query','--linked','--project-ref',project,'--output','json',query],
   {cwd:fileURLToPath(new URL('../../../',import.meta.url)),timeout:30000,maxBuffer:1024*1024,windowsHide:true});
  const result=JSON.parse(stdout).rows;assert.ok(Array.isArray(result));return result;
 };
 const close=async()=>{
  for(const client of Object.values(clients))if(client.authenticated&&client.jar.size&&client.csrf){try{
   const cookie=[...client.jar].map(([key,value])=>`${key}=${value}`).join('; ');
   await call(client,'auth/logout',204,{});client.authenticated=false;
   const replay=await request(null,'GET','wallet/me',{headers:{Cookie:cookie}});
   record(`${client.role}: revoked cookie replay denied`,replay.status===401?'PASS':'FAIL',{expectedStatus:401,actualStatus:replay.status,code:replay.data?.code,requestId:replay.requestId});
   assert.equal(replay.status,401);
  }catch{record(`${client.role} logout cleanup`,'FAIL');}}
  await db.end();save('summary.json',{testRun,project,checks,objects,counts:Object.fromEntries(['PASS','FAIL','BLOCKED','NOT RUN'].map(status=>[status,checks.filter(row=>row.result===status).length]))});
 };
 return {project,projectRef:project,testRun,db,clients,...clients,checks,objects,record,request,call,asActor,baseline,integrity,securitySnapshot,provider,login,wait,save,close,readRequestAudits,
  fingerprint:()=>createHash('sha256').update(JSON.stringify(baseline)).digest('hex')};
}
