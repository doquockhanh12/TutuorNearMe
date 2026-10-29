// Real NestJS guards on an ephemeral loopback listener; no login, payment or provider call.
import 'reflect-metadata';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
const env = { ...dotenv.parse(fs.readFileSync(new URL('../.env', import.meta.url))), ...process.env };
assert.equal(new URL(env.SUPABASE_URL).origin,'https://gxplhjprdiomwdrmjwge.supabase.co');
assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),'tnm_backend.gxplhjprdiomwdrmjwge');
// Enable only this process to exercise the real HMAC rejection path, not the disabled-feature branch.
for (const key of ['PAYOS_CLIENT_ID','PAYOS_API_KEY','PAYOS_CHECKSUM_KEY']) assert.ok(env[key]);
process.env.PAYOS_ENABLED='true';
let app;
try {
  const { AppModule } = await import('../dist/app.module.js');
  app = await NestFactory.create(AppModule,{logger:false,rawBody:true});
  app.setGlobalPrefix('api'); app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.listen(0,'127.0.0.1');
  const origin = await app.getUrl(), results=[];
  for (const [method,path,body] of [
    ['GET','/api/wallet/me'],
    ['POST','/api/payments/intents',{operationId:'00000000-0000-4000-8000-000000000001',amountMinor:'10000',currency:'VND'}],
    ['GET','/api/admin/finance/payments'],
    ['POST','/api/payments/webhooks/payos',{data:{},signature:'invalid'}],
  ]) {
    const response = await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(5000),
      ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const data = await response.json();
    assert.equal(response.status,401);
    if(path.endsWith('/webhooks/payos'))assert.equal(data.code,'INVALID_PROVIDER_SIGNATURE');
    assert.ok(typeof data.requestId==='string');
    results.push({method,path,status:response.status,code:data.code,requestId:data.requestId,result:'PASS'});
  }
  console.log(JSON.stringify({source:'real NestJS + Staging runtime DB, anonymous only',results}));
} catch (e) {
  console.error(JSON.stringify({result:'FAIL',error:e.name,code:e.code??null}));process.exitCode=1;
} finally { if(app) await app.close(); }
