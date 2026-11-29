import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import {
  launch, loadFixtures, login, readAdminFixture, readMoney, readStaging, requestCloseout,
  runSettlementWorker, runStagingJourney, stateFor, transport,
} from './class-lifecycle-journey-staging.mjs';

const { positionals: [stage, statePath], values } = parseArgs({ allowPositionals:true, options:{
  port:{type:'string',default:'44602'}, 'build-path':{type:'string',default:'node_modules/.cache/tnm-class-lifecycle-journey/'},
  'run-fixture':{type:'boolean'}, 'request-id':{type:'string'},
} });
assert.equal(values['run-fixture'],true,'Explicit sandbox fixture opt-in is required');
assert.ok(['advance','penalty','unknown'].includes(stage) && statePath,'Use advance, penalty, or unknown with a dedicated state file');
const port=Number(values.port), buildPath=values['build-path'];
assert.ok(Number.isInteger(port) && port>=1024 && port<65536);
const fixture=loadFixtures();
const expectedOwners={learner:fixture.learner.userId,tutor:fixture.tutor.userId};
const storage=stateFor(statePath,undefined,'online','status');
const designatedRequest=values['request-id'] ?? 'bf25cc7d-3b25-40ff-b5a7-e89f3874e786';
assert.match(designatedRequest,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u);
assert.equal(storage.state.requestId,designatedRequest,'Use only the designated Staging penalty request');
const owner=await readStaging(`SELECT r.learner_id,t.user_id AS tutor_id,r.source_type
  FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
  WHERE r.id=$1 AND r.status='accepted'`,designatedRequest);
assert.deepEqual(owner && [owner.learner_id,owner.tutor_id,owner.source_type],
  [expectedOwners.learner,expectedOwners.tutor,'direct'],'Penalty request must be bound to the designated fixture pair');

const amountHundredths = value => {
  assert.match(String(value),/^-?\d+\.\d{2}$/u);
  return BigInt(String(value).replace('.',''));
};

async function withSessions(action) {
  const {app,payments}=await launch('settle',port,buildPath);
  const call=transport(port), sessions=[];
  const signIn=async credentials=>{
    const session=await login(call,credentials);
    sessions.push(session);
    return session;
  };
  try {
    const learner=await signIn(fixture.learner), tutor=await signIn(fixture.tutor);
    const admin=stage==='unknown' ? null : await signIn(readAdminFixture());
    return await action({...storage,call,payments,learner,tutor,admin,financialRequests:[]});
  } finally {
    for(const session of sessions.reverse()) await call('POST','/auth/logout',session,undefined,204).catch(()=>{
      console.error('Staging fixture session logout failed');
    });
    await app.close();
  }
}

async function verifyHeld({state,call,learner,tutor}) {
  const current=await readMoney(state.requestId);
  assert.equal(current.settlement_count,0);
  assert.equal(current.ledger_transaction_id,null);
  assert.deepEqual(current.allocation_outcomes,['held','held','held','held']);
  const {held}=await readStaging('SELECT tnm_private.lesson_settlement_has_appeal_hold($1,NULL) AS held',state.requestId);
  assert.equal(held,true);
  for(const participant of [learner,tutor]) {
    const result=await call('GET',`/lessons/${state.lessonIds[0]}/completion`,participant);
    assert.equal(result.escrow.status,'held');
  }
  return current;
}

async function collectContestEvidence({state,operation,save,call,learner,tutor}) {
  if (state.penaltyExemptionEvidenceId) return;
  const lesson=`/lessons/${state.lessonIds[0]}`;
  const picture=async (label, color)=>{
    const sharp=(await import('sharp')).default;
    const png=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="520" height="180">
      <rect width="520" height="180" fill="${color}"/><text x="8" y="80" fill="white" font-size="14">STAGING FIXTURE ${label}</text>
      <text x="8" y="120" fill="white" font-size="15">${state.lessonIds[0]}</text></svg>`)).png().toBuffer();
    const form=new FormData();
    form.append('file',new Blob([png],{type:'image/png'}),'staging-evidence.png');
    return form;
  };
  const summary=await call('GET',lesson+'/completion',learner);
  if (!summary.report) {
    const intent=await call('POST',lesson+'/evidence/upload-intent',tutor,{operationId:operation('penalty-tutor-report-evidence')},201);
    if(!summary.evidence?.some(file=>file.id===intent.evidenceId && file.status==='ready')) {
      await call('POST',`${lesson}/evidence/${intent.evidenceId}/content`,tutor,await picture('TUTOR WORK REPORT','olive'),201);
    }
    await call('POST',lesson+'/completion-submit',tutor,{operationId:operation('penalty-tutor-report'),evidenceIds:[intent.evidenceId],
      report:'STAGING QA: ghi nhận kết quả luyện tập thuật toán của buổi học online diễn ra theo đúng lịch.'},200);
  }
  const learnerIntent=await call('POST',lesson+'/evidence/upload-intent',learner,{operationId:operation('penalty-learner-contest-evidence')},201);
  const learnerSummary=await call('GET',lesson+'/completion',learner);
  if (!learnerSummary.evidence?.some(file=>file.id===learnerIntent.evidenceId && file.status==='ready')) {
    await call('POST',`${lesson}/evidence/${learnerIntent.evidenceId}/content`,learner,
      await picture('LEARNER SELF REPORTED TIMETABLE CHANGE','navy'),201);
  }
  state.penaltyExemptionEvidenceId=learnerIntent.evidenceId;
  save();
}

async function penalty(ctx) {
  const {state,operation,save,call,learner,tutor,admin}=ctx;
  assert.ok(state.bound && state.completed && state.attendance?.check_out?.evidenceId && state.penaltyExemptionEvidenceId);
  assert.equal(state.format,'online');
  const path=`/requests/${state.requestId}/termination`;
  const evidenceId=state.attendance.check_out.evidenceId;
  let term=(await call('GET',path,learner)).termination;
  if (!term?.id) term=(await call('POST',path,learner,{
    operationId:operation('penalty-termination'),reason:'STAGING QA: người học chủ động dừng ba buổi tương lai vì thay đổi lịch cá nhân.',
    evidenceRefs:[state.penaltyExemptionEvidenceId],
  },201)).termination;
  if (term.status==='awaiting_response') term=(await call('POST',path+'/respond',tutor,{
    operationId:operation('penalty-refuse'),expectedRevision:term.revision,agreed:false,
  },200)).termination;
  if (term.status==='awaiting_confirmation') term=(await call('POST',path+'/confirm',learner,{
    operationId:operation('penalty-confirm'),expectedRevision:term.revision,
  },200)).termination;
  assert.ok(term.id && term.terminationEffectiveAt);
  assert.equal(term.status,'effective'); assert.equal(term.agreed,false);
  state.terminatedAt=term.terminationEffectiveAt; state.terminationId=term.id; save();

  if(!state.penaltyAudit) {
    const audit=await call('POST',`/admin/requests/${state.requestId}/termination/audit`,admin,{
      operationId:operation('penalty-audit'),exempt:false,
      reason:'STAGING QA: Learner chủ động kết thúc do lịch cá nhân, Tutor không đồng ý; hồ sơ không có lý do miễn.',
      evidenceIds:[evidenceId],
    },200);
    assert.equal(audit.terminationId,term.id); assert.equal(audit.exempt,false);
    state.penaltyAudit=audit.auditedAt; save();
  }

  if(!state.penaltyCaseId) {
    const issues=await call('GET',`/appeals/issues?requestId=${state.requestId}`,learner);
    const issue=issues.data.find(value=>value.issueKind==='termination');
    assert.equal(issue?.id,term.id);
    const created=await call('POST','/appeals',learner,{
      operationId:operation('penalty-appeal'),issueId:issue.id,kind:'termination',expectedRevision:issue.revision,
      reason:'exceptional',truthful:true,content:'STAGING QA: tôi đề nghị miễn phạt do ca học cá nhân bị đổi, gửi kèm ảnh lịch tôi đã khai để Admin xem xét.',
      evidenceIds:[state.penaltyExemptionEvidenceId],
    },201);
    assert.equal(created.requestId,state.requestId);
    state.penaltyCaseId=created.canonicalCaseId; save();
  }

  const appealPath=`/appeals/${state.penaltyCaseId}`;
  const adminPath=`/admin/finance/disputes/${state.penaltyCaseId}`;
  let current=await call('GET',appealPath,learner);
  if(!current.finalizedAt) {
    const held=await verifyHeld(ctx);
    assert.equal(held.cases,1);
  }
  const adminCase=await call('GET',adminPath,admin);
  assert.equal(adminCase.canonicalAppeal.id,state.penaltyCaseId);
  assert.equal(Date.parse(current.reviewDeadlineAt)-Date.parse(current.queuedAt),86_400_000);
  if (!current.finalizedAt && !(await readMoney(state.requestId)).closed_at) await requestCloseout(ctx);

  if(!current.decisionAcceptance?.decisionId) {
    await call('POST',adminPath+'/resolve',admin,{
      operationId:operation('penalty-initial-decision'),expectedRevision:current.revision,action:'initial',outcome:'termination_chargeable',
      reason:'STAGING QA: ảnh lịch tự khai chỉ chứng minh thay đổi cá nhân và không xác nhận lý do bắt buộc; giữ không miễn trừ.',
      evidenceIds:[state.penaltyExemptionEvidenceId,evidenceId],
    },201);
    current=await call('GET',appealPath,learner);
  }
  const decisionId=current.decisionAcceptance.decisionId;
  if (!current.decisionAcceptance.acceptedRoles.includes('learner')) {
    const one=await call('POST',appealPath+'/decision/accept',learner,{operationId:operation('penalty-learner-accept'),decisionId},200);
    assert.equal(one.finalizedAt,null);
    assert.deepEqual(one.decisionAcceptance.acceptedRoles,['learner']);
    assert.ok((await readMoney(state.requestId)).closed_at);
    await runSettlementWorker(ctx);
    const oneHeld=await verifyHeld(ctx);
    state.holdVerifiedAt=oneHeld.observed_at; save();
  }
  if (!current.decisionAcceptance.acceptedRoles.includes('tutor')) {
    const two=await call('POST',appealPath+'/decision/accept',tutor,{operationId:operation('penalty-tutor-accept'),decisionId},200);
    assert.ok(two.finalizedAt);
    assert.deepEqual(two.decisionAcceptance.acceptedRoles,['learner','tutor']);
    state.appealFinalizedAt=two.finalizedAt; save();
  }
  const final=await call('GET',appealPath,tutor);
  assert.equal(final.status,'finalized');
  assert.equal(final.decisions[0].outcome,'termination_chargeable');

  let money=await readMoney(state.requestId);
  if(!money.closed_at) { await requestCloseout(ctx); money=await readMoney(state.requestId); }
  assert.ok(money.closed_at);
  if(!money.ledger_transaction_id) { await runSettlementWorker(ctx); money=await readMoney(state.requestId); }
  assert.equal(money.ledger_status,'posted'); assert.equal(money.settlement_count,1);
  assert.equal(amountHundredths(money.net),0n);
  assert.deepEqual([...money.allocation_outcomes].sort(),['refunded','refunded','refunded','settled']);
  const fee=BigInt(state.tuitionVnd)*100n;
  const penalty=3n*fee/5n, refund=3n*fee-penalty;
  const revenue=(fee*BigInt(money.fee_bps)+5000n)/10_000n, teachingIncome=fee-revenue;
  assert.ok(penalty>0n && teachingIncome>0n && refund>0n);
  assert.deepEqual([money.gross_hundredths,money.platform_fee_hundredths,money.tutor_income_hundredths,money.learner_refund_hundredths],
    [fee,revenue,teachingIncome,refund].map(String));
  const posted=await readStaging(`SELECT learner_termination_hundredths::text AS learner_penalty,
    tutor_termination_hundredths::text AS tutor_penalty,learner_absence_hundredths::text AS learner_absence,
    tutor_absence_hundredths::text AS tutor_absence FROM tnm_private.class_financial_settlements WHERE request_id=$1`,state.requestId);
  assert.deepEqual(posted,{learner_penalty:String(penalty),tutor_penalty:'0',learner_absence:'0',tutor_absence:'0'});

  const txPath=`/admin/finance/transactions/${money.ledger_transaction_id}`;
  const tx=await call('GET',txPath,admin);
  assert.equal(tx.status,'posted'); assert.ok(Date.parse(tx.posted_at)>Date.parse(final.finalizedAt));
  const entries=await call('GET',txPath+'/entries',admin);
  const expected=[['escrow_liability',null,-4n*fee],['user_available',expectedOwners.learner,refund],
    ['user_available',expectedOwners.tutor,teachingIncome],['user_available',expectedOwners.tutor,penalty],
    ['platform_revenue',null,revenue]].filter(([, ,amount])=>amount!==0n);
  assert.deepEqual(entries.data.map(entry=>[entry.financial_accounts.account_type,entry.financial_accounts.owner_user_id,
    amountHundredths(entry.amount_exact)]).map(key=>key.join(':')).sort(),expected.map(key=>key.join(':')).sort());
  for (const [participant,credit] of [[learner,refund],[tutor,teachingIncome+penalty]]) {
    const booking=await call('GET',`/wallet/me/transactions/${money.ledger_transaction_id}`,participant);
    assert.equal(amountHundredths(booking.amount_exact),credit);
  }
  await runSettlementWorker(ctx);
  assert.equal((await readMoney(state.requestId)).ledger_transaction_id,money.ledger_transaction_id);
  assert.equal((await readMoney(state.requestId)).settlement_count,1);
  state.penaltySettlement={ledgerTransactionId:money.ledger_transaction_id,closedAt:money.closed_at,postedAt:tx.posted_at,
    feeBps:money.fee_bps,netVnd:money.net,penaltyHundredths:String(penalty),refundHundredths:String(refund),
    revenueHundredths:String(revenue),teachingIncomeHundredths:String(teachingIncome),tutorWalletCreditHundredths:String(teachingIncome+penalty)};
  save();
  return {status:'passed',requestId:state.requestId,caseId:state.penaltyCaseId,terminationId:term.id,
    holdVerifiedAt:state.holdVerifiedAt,appealFinalizedAt:final.finalizedAt,...state.penaltySettlement};
}

async function unknown({state,save,operation,call,learner}) {
  const readDeposit=id=>readStaging(`SELECT o.status,o.final_transaction_id,o.amount_minor::text,
    (SELECT count(*)::int FROM tnm_private.wallet_sandbox_events e WHERE e.operation_id=o.id) AS events,
    (SELECT count(*)::int FROM public.ledger_transactions t WHERE t.reference_id=o.id AND t.status='posted') AS posted,
    (SELECT coalesce(sum(amount_exact),0)::text FROM public.ledger_entries WHERE transaction_id=o.final_transaction_id) AS net
    FROM tnm_private.wallet_sandbox_operations o WHERE o.id=$1 AND o.owner_user_id=$2 AND o.kind='deposit'`,id,expectedOwners.learner);
  const fetchActual=globalThis.fetch;
  const callback=`http://127.0.0.1:${port}/api/payments/webhooks/provider`;
  const outcomes={};
  for (const [mode,amount] of [['before','7'],['after','13']]) {
    const created=await call('POST','/payments/intents',learner,{operationId:operation(`unknown-${mode}-intent`),amountMinor:amount,currency:'VND'},201);
    if ((state.unknown ??= {})[mode]) {
      assert.equal(state.unknown[mode].depositId,created.id);
      outcomes[mode]=state.unknown[mode];
      continue;
    }
    const processPath=`/payments/${created.id}/process`;
    const processBody={operationId:operation(`unknown-${mode}-process`)};
    const prior=await readDeposit(created.id);
    assert.equal(prior.status,'pending'); assert.equal(prior.posted,0);
    let matches=0;
    globalThis.fetch=async(input,init)=>{
      if(String(input)!==callback) return fetchActual(input,init);
      const event=JSON.parse(String(init.body));
      if(event.operationId!==created.id) return fetchActual(input,init);
      matches++;
      if(mode==='after') {
        const completed=await fetchActual(input,init);
        assert.equal(completed.status,200);
        await completed.arrayBuffer();
      }
      throw new TypeError('Injected loss on the local sandbox callback for this fixture operation');
    };
    try {
      const lost=await call('POST',processPath,learner,processBody,503);
      assert.equal(lost.code,'SANDBOX_PROVIDER_DELIVERY_PENDING');
      assert.equal(matches,1);
      const read=await call('GET',`/payments/${created.id}`,learner);
      assert.equal(read.status,mode==='before'?'pending':'succeeded');
      const uncertain=await readDeposit(created.id);
      assert.equal(uncertain.posted,mode==='before'?0:1);
      assert.equal(uncertain.events,mode==='before'?0:1);
    } finally { globalThis.fetch=fetchActual; }
    const retry=await call('POST',processPath,learner,processBody,200,201);
    assert.equal(retry.status,'succeeded');
    const duplicate=await call('POST',processPath,learner,processBody,200,201);
    assert.equal(duplicate.status,'succeeded');
    const settled=await readDeposit(created.id);
    assert.equal(settled.posted,1); assert.equal(settled.events,1); assert.equal(amountHundredths(settled.net),0n);
    const own=await call('GET',`/wallet/me/transactions/${settled.final_transaction_id}`,learner);
    assert.equal(amountHundredths(own.amount_exact),BigInt(amount)*100n);
    state.unknown[mode]=outcomes[mode]={depositId:created.id,ledgerTransactionId:settled.final_transaction_id,
      deliveryError:'SANDBOX_PROVIDER_DELIVERY_PENDING',creditVnd:amount,entriesNetVnd:settled.net,events:settled.events,posted:settled.posted};
    save();
  }
  return {status:'passed',transport:'injected local sandbox callback loss',...outcomes};
}

async function main() {
  if(stage==='advance') {
    const {state}=storage;
    const run=async stage=>runStagingJourney({stage,port,buildPath,statePath,format:'online',fixture:true});
    const until=async instant=>{
      const target=Date.parse(instant);
      assert.ok(Number.isFinite(target));
      while(Date.now()<target) await wait(Math.min(60_000,target-Date.now()));
    };
    if(!state.attendance?.check_in) {
      await until(state.sessions[0].startsAt);
      const result=await run('check-in'); Object.assign(state,{attendance:result.attendance});
      console.log(JSON.stringify({stage:'check-in',requestId:state.requestId,recordedAt:state.attendance.check_in.recordedAt}));
    }
    if(!state.attendance?.check_out) {
      const duration=Date.parse(state.sessions[0].endsAt)-Date.parse(state.sessions[0].startsAt);
      await until(new Date(Math.max(Date.parse(state.sessions[0].endsAt),Date.parse(state.attendance.check_in.recordedAt)+duration)+1000).toISOString());
      const result=await run('check-out'); Object.assign(state,{attendance:result.attendance});
      console.log(JSON.stringify({stage:'check-out',requestId:state.requestId,recordedAt:state.attendance.check_out.recordedAt}));
    }
    Object.assign(storage.state,stateFor(statePath,undefined,'online','status').state);
    if(!state.completed) {
      await withSessions(collectContestEvidence);
      await run('complete');
    }
    // Reload after common runner writes so local replay state stays intact.
    Object.assign(storage.state,stateFor(statePath,undefined,'online','status').state);
  }
  const result=await withSessions(stage==='unknown'?unknown:penalty);
  console.log(JSON.stringify(result,null,2));
}

await main().catch(error=>{
  console.error(error?.message?.replace(/(?:postgres(?:ql)?|https?):\/\/\S+/gu,'[redacted URL]') ?? 'Penalty fixture failed');
  process.exitCode=1;
});
