import { createHash,createHmac,timingSafeEqual } from 'node:crypto';
export const STAGING_PROJECT='gxplhjprdiomwdrmjwge';
export const PROVIDER_WEBHOOK_KEY='payments:signed-provider-webhook';

export function sandboxEnvironment(nodeEnv:string|undefined,authUrl:string|undefined,dbUrl:string|undefined){
  try{
    const auth=new URL(authUrl??''),db=new URL(dbUrl??'');
    const forbidden=new Set(['host','hostaddr','port','user','username','password','database','dbname','options','service','ssl']);
    const seen=new Set<string>();
    for(const name of db.searchParams.keys()){
      if(name!==name.toLowerCase()||forbidden.has(name)||seen.has(name))return false;seen.add(name);
    }
    return nodeEnv!=='production'&&auth.origin===`https://${STAGING_PROJECT}.supabase.co`&&auth.pathname==='/'&&!auth.search&&!auth.hash&&!auth.username&&!auth.password
      &&['postgres:','postgresql:'].includes(db.protocol)
      &&decodeURIComponent(db.username)===`tnm_backend.${STAGING_PROJECT}`
      &&db.hostname.endsWith('.pooler.supabase.com')&&db.pathname==='/postgres';
  }catch{return false;}
}
export function providerKey(csrfKey:string){
  return createHmac('sha256',Buffer.from(csrfKey,'base64url')).update(`tnm.wallet.provider.sandbox.v1:${STAGING_PROJECT}`).digest();
}
export function providerSignature(key:Buffer,timestamp:string,body:Buffer){
  return createHmac('sha256',key).update(timestamp).update('.').update(body).digest('hex');
}
export function verifyProviderSignature(key:Buffer,timestamp:unknown,signature:unknown,body:Buffer,now=Date.now()){
  if(typeof timestamp!=='string'||!/^\d{10}$/.test(timestamp)||Math.abs(now-Number(timestamp)*1000)>300000
    ||typeof signature!=='string'||! /^[a-f0-9]{64}$/.test(signature)||body.length>16384)return false;
  return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(providerSignature(key,timestamp,body),'hex'));
}
export const payloadHash=(body:Buffer)=>createHash('sha256').update(body).digest('hex');
