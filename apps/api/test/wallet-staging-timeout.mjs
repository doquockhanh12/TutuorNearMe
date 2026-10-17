import fs from 'node:fs';import assert from 'node:assert/strict';import {randomUUID}from'node:crypto';import dotenv from'dotenv';import pg from'pg';
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url))),m=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/full-run.local.json',import.meta.url)));
assert.equal(m.projectRef,'axluynjbepziayabjlnv');assert.equal(new URL(env.SUPABASE_URL).hostname,m.projectRef+'.supabase.co');assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),'tnm_backend.'+m.projectRef);
const a=m.accounts.find(a=>a.email==='tnm-stage-learner02@example.test'),jar=new Map(),checks=[],db=new pg.Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000});let csrf;
async function call(path,status,body){
 const r=await fetch('http://127.0.0.1:3000/api/'+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(20000),headers:{Origin:'http://127.0.0.1:5173',...(jar.size?{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}:{}),...(body?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
 for(const cookie of r.headers.getSetCookie()){const p=cookie.split(';')[0],i=p.indexOf('=');if(p.slice(i+1))jar.set(p.slice(0,i),p.slice(i+1));else jar.delete(p.slice(0,i));}
 let data;try{data=await r.json();}catch{}checks.push({path,expected:status,actual:r.status,result:r.status===status?'PASS':'FAIL',code:data?.code,requestId:data?.requestId||r.headers.get('x-request-id')});assert.equal(r.status,status);return data;
}
const balance=w=>BigInt(w.data.find(a=>a.currency==='VND').balance_minor);
try{
 await db.connect();csrf=(await call('auth/csrf',200)).csrfToken;csrf=(await call('auth/login',200,{email:a.email,password:a.password})).csrfToken;
 const before=balance(await call('wallet/me',200)),intent=await call('payments/intents',201,{operationId:randomUUID(),amountMinor:'1000',currency:'VND'});
 await db.query('BEGIN');await db.query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE',[a.appUserId]);
 try{const r=await call(`payments/${intent.id}/process`,503,{operationId:randomUUID()});assert.equal(r.code,'SANDBOX_PROVIDER_DELIVERY_PENDING');}finally{await db.query('ROLLBACK');}
 let state;for(let i=0;i<10;i++){state=await call(`payments/${intent.id}`,200);if(state.status==='succeeded')break;await new Promise(resolve=>setTimeout(resolve,200));}
 assert.equal(state.status,'succeeded');assert.equal(balance(await call('wallet/me',200)),before+1000n);
 await call(`payments/${intent.id}/process`,201,{operationId:randomUUID()});assert.equal(balance(await call('wallet/me',200)),before+1000n);
 checks.push({label:'Provider continues after callback deadline; retry never credits twice',result:'PASS'});
 await call(`payments/${intent.id}/refund-request`,201,{operationId:randomUUID(),reason:'Return delayed provider sandbox test funds'});assert.equal(balance(await call('wallet/me',200)),before);
}catch(error){checks.push({label:'Timeout runner unresolved failure',result:'FAIL',code:error.code??error.name});process.exitCode=1;}
finally{try{await db.query('ROLLBACK');if(csrf)await call('auth/logout',204,{});}finally{await db.end();const out=new URL('../../../artifacts/wallet-staging/',import.meta.url);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(new URL(`timeout-${Date.now()}.json`,out),JSON.stringify({project:m.projectRef,checks},null,2));for(const c of checks)console.log(`${c.result} ${c.path??c.label} ${c.actual??''} ${c.code??''}`);}}
