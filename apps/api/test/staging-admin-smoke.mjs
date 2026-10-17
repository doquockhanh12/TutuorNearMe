// Read-only/negative HTTP checks against an already-running Staging-connected backend. No containers or server startup.
import fs from 'node:fs';
import dotenv from 'dotenv';
import { decodeJwt } from 'jose';
import { fileURLToPath } from 'node:url';

const project='axluynjbepziayabjlnv';
let configuration;let database;
try{configuration=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));database=new URL(configuration.DATABASE_URL);
  if(new URL(configuration.SUPABASE_URL).hostname!==`${project}.supabase.co`||
    decodeURIComponent(database.username)!==`tnm_backend.${project}`||!database.hostname.endsWith('.pooler.supabase.com'))throw new Error();
}catch{throw new Error('Refusing backend configuration that is not the designated Staging project');}
const password=process.env.AUTH_STAGING_TEST_PASSWORD;
const base='http://127.0.0.1:3000',origin='http://127.0.0.1:5173';
const jar=new Map(),evidence=[];let sessionCsrf;let loggedIn=false;
async function call(method,endpoint,expected,{body,csrf,anonymous=false,check}={}){
  try{
    const response=await fetch(`${base}${endpoint}`,{method,redirect:'error',signal:AbortSignal.timeout(35000),
      headers:{Accept:'application/json',Origin:origin,...(!anonymous&&jar.size?{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; ')}:{}),
        ...(csrf?{'X-CSRF-Token':csrf}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(!anonymous)for(const cookie of response.headers.getSetCookie()){
      const [pair]=cookie.split(';');const at=pair.indexOf('=');if(at>0){if(pair.slice(at+1))jar.set(pair.slice(0,at),pair.slice(at+1));else jar.delete(pair.slice(0,at));}
    }
    let data;try{data=await response.json();}catch{data=null;}
    const valid=response.status===expected&&(!check||check(data));
    evidence.push({method,endpoint,expectedStatus:expected,actualStatus:response.status,
      code:typeof data?.code==='string'?data.code:undefined,requestId:data?.requestId||response.headers.get('x-request-id')||undefined,
      result:valid?'PASS':response.status===503?'BLOCKED':'FAIL'});
    return {response,data,valid};
  }catch{evidence.push({method,endpoint,expectedStatus:expected,actualStatus:null,result:'BLOCKED',code:'BACKEND_UNREACHABLE'});return null;}
}
try{
  await call('GET','/api/admin/users',401,{anonymous:true});
  const nonce=await call('GET','/api/auth/csrf',200,{check:d=>typeof d?.csrfToken==='string'});
  if(!password)evidence.push({method:'POST',endpoint:'/api/auth/login',expectedStatus:200,result:'BLOCKED',code:'SECURE_PASSWORD_ENV_NOT_CONFIGURED'});
  if(nonce?.valid&&password){
    const login=await call('POST','/api/auth/login',200,{body:{email:'dquockhanh2005@gmail.com',password},csrf:nonce.data.csrfToken,
      check:d=>d?.user?.role==='admin'&&typeof d.csrfToken==='string'});
    if(login?.valid){
      sessionCsrf=login.data.csrfToken;loggedIn=true;
      const access=jar.get('tnm_access_dev');
      if(!access||decodeJwt(access).iss!==`https://${project}.supabase.co/auth/v1`)throw new Error('Backend session issuer is not Staging; stopping');
      await call('GET','/api/auth/me',200,{check:d=>d?.user?.role==='admin'});
      await call('GET','/api/users/me/profile',200,{check:d=>d?.role==='admin'});
      const routes=['dashboard','users','tutors','identity','reports','finance','finance/transactions','finance/escrows','finance/payouts','classes','reviews','appeals','audit'];
      const lists=new Map();
      for(const route of routes){const single=['dashboard','finance'].includes(route);
        const result=await call('GET',`/api/admin/${route}${single?'':'?page=1&limit=2'}`,200,
          {check:d=>single?typeof d==='object'&&d!==null:Array.isArray(d?.data)&&d.meta?.limit===2&&d.data.length<=2});
        if(result?.valid&&Array.isArray(result.data.data))lists.set(route,result.data.data);
      }
      for(const route of ['users','tutors','identity','reports','finance/transactions']){
        const id=lists.get(route)?.[0]?.id;
        if(!id){evidence.push({method:'GET',endpoint:`/api/admin/${route}/:id`,result:'BLOCKED',code:'NO_CONFIRMED_TEST_TARGET'});continue;}
        await call('GET',`/api/admin/${route}/${id}`,200);
        if(route!=='finance/transactions')await call('GET',`/api/admin/${route}/${id}/history?page=1&limit=2`,200);
        else await call('GET',`/api/admin/${route}/${id}/entries?page=1&limit=2`,200);
      }
      await call('GET','/api/wallet/me',403);
      await call('GET','/api/wallet/me/transactions?page=1&limit=2',403);
      await call('GET','/api/super-admin/admins?page=1&limit=2',403);
      await call('GET','/api/admin/users?role=super_admin',400);
      await call('GET','/api/admin/users?limit=51',400);
      await call('GET','/api/admin/users/not-a-uuid',400);
      await call('PATCH','/api/admin/users/00000000-0000-4000-8000-000000000000/status',400,{csrf:sessionCsrf,body:{role:'super_admin'}});
      await call('PATCH','/api/admin/users/00000000-0000-4000-8000-000000000000/status',403,{body:{status:'suspended',reason:'No mutation: missing CSRF'}});
    }
  }
}finally{
  if(loggedIn)await call('POST','/api/auth/logout',204,{csrf:sessionCsrf});
  const output=new URL('../../../artifacts/admin-wallet-staging/',import.meta.url);fs.mkdirSync(output,{recursive:true});
  const filename=fileURLToPath(new URL(`http-${Date.now()}.json`,output));
  fs.writeFileSync(filename,JSON.stringify({project,createdAt:new Date().toISOString(),checks:evidence,mutations:'None except login/logout; negative requests invalid or CSRF-denied'},null,2));
  for(const row of evidence)console.log(`${row.result} ${row.method} ${row.endpoint} expected=${row.expectedStatus??'-'} actual=${row.actualStatus??'-'} code=${row.code??'-'} requestId=${row.requestId??'-'}`);
  console.log('Evidence written without credentials, tokens, cookies or response bodies.');
  process.exitCode=evidence.some(row=>row.result==='FAIL')?1:evidence.some(row=>row.result==='BLOCKED')?2:0;
}
