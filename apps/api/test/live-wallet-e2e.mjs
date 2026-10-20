import assert from 'node:assert/strict';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { createPreMatchFixtures,preparePreMatchCompletion,runPreMatchStaging } from './pre-match-staging.mjs';
import { runSecurityChecks } from './staging-pre-match-security.mjs';
import { runDepositStaging } from './staging-deposits-e2e.mjs';
import { runCompletionStaging } from './staging-completion-e2e.mjs';
import { prepareMarketplaceFixtures } from './staging-marketplace-fixtures.mjs';
import { runExactDoubleSpend,runExpiryAcceptRace,runFundingReceiptEdges } from './staging-extra-races-e2e.mjs';
import { runHttpFinancialFailureRollback,runFundingLostResponse } from './staging-financial-failure-e2e.mjs';
import { randomUUID } from 'node:crypto';
import { reconcileStaging } from './staging-final-reconciliation.mjs';
import { runFinancialReadContracts } from './staging-read-contracts-e2e.mjs';

const runtime=await createStagingRuntime({testRun:process.env.TNM_E2E_RUN??`pre-match-20261018-${Date.now()}`});
const {call,learner,tutor,record,objects}=runtime;
try{
 await call(null,'health',401);await call(null,'wallet/me',401);
 const pairOnly=['--prepare-only','--marketplace-prepare-only','--extra-only','--failure-only','--expiry-only','--expiry-race-only','--reconcile-only','--idempotency-only'].some(flag=>process.argv.includes(flag));
 for(const client of (pairOnly?[learner,tutor]:process.argv.includes('--read-contracts-only')?[learner,tutor,runtime.admin]:Object.values(runtime.clients)))await runtime.login(client);
 await call(learner,'health',200);
 await runtime.integrity('Initial baseline');
 const futureBase=process.argv.includes('--extra-only')?'2034-02-01T00:00:00.000Z':process.argv.includes('--failure-only')?'2035-02-01T00:00:00.000Z':process.argv.includes('--idempotency-only')?'2036-02-01T00:00:00.000Z':undefined;
 const fixtures=await createPreMatchFixtures(runtime,{testRun:runtime.testRun,futureBase});
 objects.fixtureCatalog={disciplineId:fixtures.disciplineId,educationLevelId:fixtures.educationLevelId};
 if(!objects.completionLessons?.length)objects.completionLessons=await preparePreMatchCompletion(runtime,fixtures,{labels:['approval','admin-refund','admin-release'],leadSeconds:120});
 assert.equal(objects.completionLessons.length,3,'Resume only a complete preparation checkpoint');
 runtime.save('objects.json',objects);
 record('Completion fixtures booked through real full-course funding; server time will elapse naturally','PASS',{
  lessons:objects.completionLessons.map(({id,requestId,ends_at})=>({id,requestId,endsAt:ends_at}))});
 if(process.argv.includes('--marketplace-prepare-only')){
  const result=await prepareMarketplaceFixtures(runtime,fixtures);runtime.save('marketplace-preparation.json',result);
 }else if(process.argv.includes('--prepare-only')){
  record('Remaining live groups','NOT RUN',{reason:'Prepare-only checkpoint; resume with same testRun and saved objects'});
 }else if(process.argv.includes('--completion-only')){
  await runCompletionStaging(runtime,objects.completionLessons);
 }else if(process.argv.includes('--expiry-only')){
  fixtures.groups=['expiry'];objects.expiry=await runPreMatchStaging(runtime,fixtures);
 }else if(process.argv.includes('--security-only')){
  const fs=await import('node:fs');
  const completed=JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${runtime.testRun}/completion-objects.local.json`,import.meta.url)));
  const lesson=objects.completionLessons[0];
  const completion=(await call(learner,`lessons/${lesson.id}/completion`,200)).data;
  const marketplace=objects.marketplaceFixtures;
  await runSecurityChecks(runtime,{requestId:lesson.requestId,lessonId:lesson.id,escrowId:completion.escrow.id,
   transactionId:objects.deposit.transactionId,payoutId:completed.payouts.at(-1)?.id,evidenceId:completed.lessons.approval.evidenceIds[0],
   ...marketplace.application,...marketplace.offer});
 }else if(process.argv.includes('--extra-only')){
  objects.exactRace=await runExactDoubleSpend(runtime,fixtures);
 }else if(process.argv.includes('--expiry-race-only')){
  objects.expiryRace=await runExpiryAcceptRace(runtime,fixtures);
 }else if(process.argv.includes('--reconcile-only')){
  await reconcileStaging(runtime);
 }else if(process.argv.includes('--idempotency-only')){
  objects.receiptEdges=await runFundingReceiptEdges(runtime,fixtures);
 }else if(process.argv.includes('--read-contracts-only')){
  await runFinancialReadContracts(runtime);
 }else if(process.argv.includes('--failure-only')){
  const {ConfigService}=await import('@nestjs/config');const {PrismaService}=await import('../dist/prisma/prisma.service.js');
  const fs=await import('node:fs');const {default:dotenv}=await import('dotenv');
  const config=new ConfigService(dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url))));config.skipProcessEnv=true;
  assert.equal(new URL(config.getOrThrow('SUPABASE_URL')).origin,`https://${runtime.project}.supabase.co`);
  assert.equal(decodeURIComponent(new URL(config.getOrThrow('DATABASE_URL')).username),`tnm_backend.${runtime.project}`);
  const prisma=new PrismaService(config);
  await prisma.onModuleInit();
  const create=async label=>{
   const f=await fixtures.makeDirect(`${runtime.testRun}:${label}`,{feeMinor:'200000',sessionCount:3});
   return (await call(learner,'requests',201,{operationId:randomUUID(),offeringId:f.offeringId,availabilitySlotIds:f.availabilitySlotIds,format:'online',goal:`${runtime.testRun}:${label}`})).data.id;
  };
  try{
   const requestId=await create('http-failure-injection');objects.httpFailureRequestId=requestId;runtime.save('objects.json',objects);
   await call(learner,`requests/${requestId}/fund`,200,{operationId:randomUUID()});
   objects.httpFailure=await runHttpFinancialFailureRollback(runtime,{requestId},prisma);
   await call(tutor,`requests/${requestId}/accept`,200,{});await call(tutor,`requests/${requestId}/accept`,200,{});
   const lostId=await create('lost-funding-response');objects.lostResponseRequestId=lostId;runtime.save('objects.json',objects);
   const operationId=randomUUID();objects.lostResponse=await runFundingLostResponse({prisma,projectRef:runtime.project,testRun:runtime.testRun,requestId:lostId,
    learnerId:learner.account.appUserId,tutorUserId:tutor.account.appUserId,operationId,record});
   await call(learner,`requests/${lostId}/fund`,200,{operationId});await call(learner,`requests/${lostId}/cancel`,200,{});
   await runtime.integrity('After HTTP rollback and committed receipt replay');
  }finally{await prisma.onModuleDestroy();}
 }else{
  if(!objects.deposit){objects.deposit=await runDepositStaging(runtime);runtime.save('objects.json',objects);}
  const marketplace=await prepareMarketplaceFixtures(runtime,fixtures);
  assert.equal(marketplace.result,'PASS','New namespaced class moderation fixture is required before this phase');
  fixtures.groups=['budget','rollback','matching'];
  const result=await runPreMatchStaging(runtime,fixtures);objects.preMatch=result;
  runtime.save('objects.json',objects);await runtime.integrity('After pre-match');
 }
}catch(error){
 record('Live orchestration stopped at a reproducible failure','FAIL',{reason:error.code??error.name,
  assertion:error instanceof assert.AssertionError?String(error.message).slice(0,240):undefined});
 process.exitCode=1;
}finally{runtime.save('objects.json',objects);await runtime.close();}
