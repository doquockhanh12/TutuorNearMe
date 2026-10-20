import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function runExactDoubleSpend(r,fixtures){
 const {learner,tutor,call,record}=r;const pending=new Set();
 const balance=async()=>BigInt((await call(learner,'wallet/me',200)).data.data.find(a=>a.currency==='VND').balance_minor);
 const original=await balance();assert.ok(original>1000000n);
 const create=async(label,fee,count)=>{
  const f=await fixtures.makeDirect(`${fixtures.testRun}:${label}`,{feeMinor:fee,sessionCount:count});
  const row=(await call(learner,'requests',201,{operationId:randomUUID(),offeringId:f.offeringId,availabilitySlotIds:f.availabilitySlotIds,format:'online',goal:`${fixtures.testRun}:${label}`})).data;
  pending.add(row.id);return row.id;
 };
 const cancel=async id=>{await call(learner,`requests/${id}/cancel`,200,{});pending.delete(id);};
 try{
  const ballast=await create('exact-d1-ballast',(original-1000000n).toString(),1);
  await call(learner,`requests/${ballast}/fund`,200,{operationId:randomUUID()});assert.equal(await balance(),1000000n);
  const ids=[await create('exact-d1-first','160000',5),await create('exact-d1-second','160000',5)];
  const started=Date.now();const results=await Promise.all(ids.map(id=>call(learner,`requests/${id}/fund`,[200,409],{operationId:randomUUID()})));
  assert.equal(results.filter(x=>x.status===200).length,1);assert.equal(results.filter(x=>x.data.code==='INSUFFICIENT_BALANCE').length,1);
  assert.equal(await balance(),200000n);
  record('D1 exact: concurrent 800k requests on 1m leave exactly 200k','PASS',{workers:2,requests:2,success:1,validConflicts:1,durationMs:Date.now()-started,finalBalanceMinor:'200000',requestIds:ids});
  const winner=ids[results.findIndex(x=>x.status===200)];
  const cancelStarted=Date.now();await Promise.all(Array.from({length:5},()=>call(learner,`requests/${winner}/cancel`,200,{})));
  pending.delete(winner);assert.equal(await balance(),1000000n);
  const refunds=(await r.db.query("SELECT count(*)::int AS count FROM public.ledger_transactions WHERE reference_id=$1 AND transaction_type='refund' AND status='posted'",[winner])).rows[0];assert.equal(refunds.count,1);
  record('D3: five simultaneous cancellations refund once','PASS',{workers:5,requests:5,success:5,refundPostings:1,durationMs:Date.now()-cancelStarted,requestId:winner});
  await cancel(ids.find(id=>id!==winner));await cancel(ballast);assert.equal(await balance(),original);
  await r.integrity('Exact double spending/refund race');return {requestIds:[ballast,...ids]};
 }finally{for(const id of pending)await cancel(id);}
}

export async function runExpiryAcceptRace(r,fixtures){
 const {learner,tutor,call,record}=r;
 const before=BigInt((await call(learner,'wallet/me',200)).data.data.find(a=>a.currency==='VND').balance_minor);
 const [clock]=(await r.db.query('SELECT clock_timestamp() AS now')).rows;
 const startsAt=new Date(new Date(clock.now).getTime()+100000).toISOString();
 const free=await fixtures.makeDirect(`${fixtures.testRun}:expiry-accept-boundary`,{feeMinor:'200000',sessionCount:1,startsAt});
 const request=(await call(learner,'requests',201,{operationId:randomUUID(),offeringId:free.offeringId,availabilitySlotIds:free.availabilitySlotIds,format:'online',goal:`${fixtures.testRun}:expiry-accept-boundary`})).data;
 const funding=(await call(learner,`requests/${request.id}/fund`,200,{operationId:randomUUID()})).data;
 const [time]=(await r.db.query('SELECT clock_timestamp() AS now')).rows;
 await r.wait(Math.max(0,Date.parse(funding.expiresAt)-new Date(time.now).getTime()-100));
 const started=Date.now();const outcomes=await Promise.all([
  r.request(tutor,'POST',`requests/${request.id}/accept`,{body:{}}),
  r.asActor(learner,tx=>tx.query('SELECT tnm_private.expire_request_tuition($1::uuid) AS expired',[request.id])),
 ]);
 assert.ok([200,409].includes(outcomes[0].status));
 const state=await r.asActor(learner,async tx=>(await tx.query(`SELECT status,tnm_private.request_tuition_summary(id) AS funding,
  (SELECT count(*)::int FROM public.lessons WHERE request_id=r.id) AS lessons,
  (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id=r.id AND transaction_type='refund') AS refunds
  FROM public.tutoring_requests r WHERE id=$1`,[request.id])).rows[0]);
 if(state.funding.fundingStatus==='bound'){
  assert.equal(state.status,'accepted');assert.equal(state.lessons,1);assert.equal(state.refunds,0);assert.equal(outcomes[0].status,200);
 }else{
  assert.equal(state.funding.fundingStatus,'expired');assert.equal(state.status,'pending');assert.equal(state.lessons,0);assert.equal(state.refunds,1);
  await call(learner,`requests/${request.id}/cancel`,200,{});
 }
 const after=BigInt((await call(learner,'wallet/me',200)).data.data.find(a=>a.currency==='VND').balance_minor);
 assert.equal(after,state.status==='accepted'?before-200000n:before);
 record('D4: expiry procedure versus real Tutor HTTP acceptance near the DB deadline has one financial outcome','PASS',{
  workers:2,requestId:request.id,acceptStatus:outcomes[0].status,code:outcomes[0].data?.code,
  expiryResult:outcomes[1].rows[0].expired,durationMs:Date.now()-started,finalStatus:state.status,fundingStatus:state.funding.fundingStatus,
  finalBalanceMinor:after.toString(),limitation:'100ms dispatch lead; exact microsecond equality is not asserted'});
 await r.integrity('Expiry versus acceptance');return {requestId:request.id,...state};
}

export async function runFundingReceiptEdges(r,fixtures){
 const {learner,call}=r;
 const free=await fixtures.makeDirect(`${r.testRun}:receipt-edges`,{feeMinor:'200000',sessionCount:1});
 const request=(await call(learner,'requests',201,{operationId:randomUUID(),offeringId:free.offeringId,availabilitySlotIds:free.availabilitySlotIds,format:'online',goal:`${r.testRun}:receipt-edges`})).data;
 const before=await r.securitySnapshot();
 await call(learner,`requests/${request.id}/fund`,400,{operationId:randomUUID(),sessionCount:1});
 assert.deepEqual(await r.securitySnapshot(),before);
 const first={operationId:randomUUID()},second={operationId:randomUUID()};
 const funding=(await call(learner,`requests/${request.id}/fund`,200,first)).data;
 assert.deepEqual((await call(learner,`requests/${request.id}/fund`,200,second)).data,funding);
 await call(learner,`requests/${r.objects.exactRace.requestIds[1]}/fund`,409,first);
 const [posting]=(await r.db.query("SELECT count(*)::int AS count FROM public.ledger_transactions WHERE reference_id=$1 AND transaction_type='escrow_hold'",[request.id])).rows;
 assert.equal(posting.count,1);
 await call(learner,`requests/${request.id}/cancel`,200,{});
 const canceled=await call(learner,`requests/${request.id}/fund`,409,{operationId:randomUUID()});assert.equal(canceled.data.code,'INVALID_REQUEST_STATE');
 const accepted=await call(learner,`requests/${r.objects.completionLessons[0].requestId}/fund`,409,{operationId:randomUUID()});assert.equal(accepted.data.code,'REQUEST_ALREADY_MATCHED');
 r.record('B: different operation IDs cannot hold twice; cross-resource replay, forged session count and terminal funding denied','PASS',{
  requestId:request.id,operationIds:[first.operationId,second.operationId],holdPostings:posting.count});
 await r.integrity('Funding receipt edge cases');return {requestId:request.id,operationIds:[first.operationId,second.operationId]};
}
