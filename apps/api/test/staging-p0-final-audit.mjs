import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
import { reconcileStaging } from './staging-final-reconciliation.mjs';
const run = 'p0-closeout-20261019T052200';
const r = await createStagingRuntime({ testRun: run });
try {
  for (const actor of [r.learner, r.tutor, r.clients.outsiderTutor]) await r.login(actor);
  const current = await reconcileStaging(r);
  assert.equal(current.reconciliation.funding_status_counts.reserved ?? 0, 0, 'No unbound test money may remain');
  const totals = current.totals, balances = totals.availableByAccountType, operations = totals.operations;
  assert.equal(BigInt(balances.escrow_liability ?? '0'), BigInt(totals.reservations.reserved ?? '0')
    + BigInt(operations['escrow:held'] ?? '0') + BigInt(operations['escrow:disputed'] ?? '0'));
  assert.equal(BigInt(balances.payout_pending ?? '0'), BigInt(operations['payout:pending'] ?? '0'));
  assert.equal(Object.values(balances).reduce((sum, value) => sum + BigInt(value), 0n), 0n);
  const checkpoint = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${run}/pre-fault-checkpoint.local.json`, import.meta.url))).rows[0];
  const immutable = {};
  for (const table of ['ledger_transactions', 'ledger_entries']) {
    const original = checkpoint[table], now = (await r.db.query(`SELECT to_jsonb(t) AS data FROM public.${table} t WHERE id=ANY($1::uuid[])`, [original.map(x => x.id)])).rows.map(x => x.data);
    assert.deepEqual(now.sort((a, b) => a.id.localeCompare(b.id)), original.sort((a, b) => a.id.localeCompare(b.id))); immutable[table] = now.length;
  }
  const lessonIds = [...r.objects.completionLessons.map(x => x.id), r.objects.uiDispute.id];
  for (const id of lessonIds) assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(lessonIds.length, 4);
  const providerId = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${run}-provider/objects.json`, import.meta.url))).providerTimeout.paymentId;
  assert.match(providerId, /^[0-9a-f-]{36}$/);
  const query = `SELECT jsonb_build_object('capturedAt',clock_timestamp(),
    'activeAdmins',(SELECT count(*) FROM public.users WHERE role='admin' AND status='active'),
    'activeSuperAdmins',(SELECT count(*) FROM public.users WHERE role='super_admin' AND status='active'),
    'evidenceBucketPrivate',(SELECT NOT public FROM storage.buckets WHERE id='lesson-evidence-private'),
    'providerTimeout',(SELECT jsonb_build_object('operationId',o.id,'status',o.status,
      'events',(SELECT count(*) FROM tnm_private.wallet_sandbox_events e WHERE e.operation_id=o.id),
      'depositPosts',(SELECT count(*) FROM public.ledger_transactions t WHERE t.reference_id=o.id AND t.transaction_type='deposit' AND t.status='posted'),
      'refundPosts',(SELECT count(*) FROM public.ledger_transactions t WHERE t.reference_id=o.id AND t.transaction_type='refund' AND t.status='posted'))
      FROM tnm_private.wallet_sandbox_operations o WHERE o.id='${providerId}'::uuid),
    'admins',(SELECT jsonb_agg(jsonb_build_object('email',u.email,'role',u.role,'status',u.status,'confirmed',a.email_confirmed_at IS NOT NULL,
      'authLinked',a.id=u.auth_user_id,'creationAudit',(SELECT count(*) FROM public.audit_logs x WHERE x.entity_id=u.id AND x.action='super_admin.admin.create'
       AND x.actor_user_id=(SELECT id FROM public.users WHERE email='24520779@gm.uit.edu.vn')))) FROM public.users u
      JOIN auth.users a ON a.id=u.auth_user_id WHERE u.email IN (${[2, 3, 4, 5, 6].map(n => `'dquockhanh2005+tnm-admin0${n}@gmail.com'`).join(',')})),
    'lessons',(SELECT jsonb_agg(jsonb_build_object('lessonId',l.id,'completionStatus',c.status,'lessonEnded',l.ends_at<clock_timestamp(),
      'reportValid',length(btrim(c.report))>=20,'submittedAfterEnd',c.submitted_at>=l.ends_at,
      'assessmentCount',(SELECT count(*) FROM tnm_private.lesson_completion_assessments a WHERE a.lesson_id=l.id),
      'readyEvidence',(SELECT count(*) FROM tnm_private.lesson_completion_evidence x JOIN tnm_private.lesson_evidence e ON e.id=x.evidence_id
       WHERE x.lesson_id=l.id AND e.status='ready' AND e.purpose='completion' AND e.owner_user_id=c.tutor_user_id AND e.uploaded_at>=l.ends_at
       AND e.mime_type='image/png' AND e.size_bytes BETWEEN 1 AND 5242880 AND e.sha256~'^[a-f0-9]{64}$'),
      'escrowId',o.id,'escrowStatus',o.status,'feeMinor',l.fee_per_session_minor::text,'finalTransactionId',o.final_transaction_id,
      'finalPosted',t.status='posted','finalLegs',(SELECT count(*) FROM public.ledger_entries e WHERE e.transaction_id=t.id),
      'finalNet',(SELECT COALESCE(sum(e.amount_minor),0)::text FROM public.ledger_entries e WHERE e.transaction_id=t.id),
      'earningLots',(SELECT count(*) FROM tnm_private.tutor_earning_lots e WHERE e.lesson_id=l.id AND e.transaction_id=t.id),
      'disputeId',d.id,'disputeStatus',d.status,'decisionCount',(SELECT count(*) FROM tnm_private.lesson_dispute_decisions x WHERE x.dispute_id=d.id),
      'decisionActor',(SELECT x.admin_user_id FROM tnm_private.lesson_dispute_decisions x WHERE x.dispute_id=d.id),
      'decisionByActiveAdmin',(SELECT u.role='admin' AND u.status='active' FROM tnm_private.lesson_dispute_decisions x JOIN public.users u ON u.id=x.admin_user_id WHERE x.dispute_id=d.id),
      'decisionAuditActorsMatch',(SELECT bool_and(a.actor_user_id=x.admin_user_id) FROM public.audit_logs a
       CROSS JOIN tnm_private.lesson_dispute_decisions x WHERE x.dispute_id=d.id AND a.entity_id=l.id
       AND a.action IN ('lesson.workflow.resolve','lesson.escrow.release','lesson.escrow.refund')),
      'resolveAuditCount',(SELECT count(*) FROM public.audit_logs x WHERE x.entity_id=l.id AND x.action='lesson.workflow.resolve'),
      'finalizeAuditCount',(SELECT count(*) FROM public.audit_logs x WHERE x.entity_id=l.id AND x.action IN ('lesson.escrow.release','lesson.escrow.refund'))))
      FROM public.lessons l JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
      JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id AND o.kind='escrow'
      JOIN public.ledger_transactions t ON t.id=o.final_transaction_id LEFT JOIN tnm_private.lesson_disputes d ON d.lesson_id=l.id
      WHERE l.id=ANY(ARRAY[${lessonIds.map(id => `'${id}'`).join(',')}]::uuid[])),
    'duplicateReceipts',(SELECT count(*) FROM (SELECT actor_user_id,operation_id FROM public.core_api_mutation_receipts GROUP BY actor_user_id,operation_id HAVING count(*)>1) q),
    'expiredReserved',(SELECT count(*) FROM tnm_private.request_tuition_reservations WHERE status='reserved' AND expires_at<=clock_timestamp()),
    'remainingTestTriggers',(SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'closeout_%'),
    'remainingTestFunctions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private' AND p.proname='closeout_fault_guard'),
    'unbalancedEarningAttribution',(SELECT count(*) FROM tnm_private.tutor_earning_lots e JOIN tnm_private.wallet_sandbox_operations o ON o.id=e.escrow_id
      JOIN public.ledger_transactions t ON t.id=e.transaction_id LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=e.lesson_id
      WHERE o.status<>'settled' OR o.final_transaction_id<>e.transaction_id OR o.amount_minor<>e.amount_minor OR t.status<>'posted'
       OR t.transaction_type<>'lesson_settlement' OR c.status NOT IN ('completion_confirmed','resolved_release')),
    'legacyUnattributedPaidPayoutMinor',(SELECT COALESCE(sum(o.amount_minor),0)::text FROM tnm_private.wallet_sandbox_operations o
      WHERE o.kind='payout' AND o.status='paid' AND o.created_at<timestamptz '${new Date(r.baseline.captured_at).toISOString()}'
      AND NOT EXISTS(SELECT 1 FROM tnm_private.payout_earning_allocations a WHERE a.payout_id=o.id)),
    'payoutAllocationMismatches',(SELECT count(*) FROM tnm_private.wallet_sandbox_operations o WHERE o.kind='payout' AND o.status IN ('pending','paid')
      AND o.created_at>=timestamptz '${new Date(r.baseline.captured_at).toISOString()}'
      AND o.amount_minor IS DISTINCT FROM (SELECT sum(a.amount_minor) FROM tnm_private.payout_earning_allocations a WHERE a.payout_id=o.id))
  ) AS closeout`;
  r.save('closeout-query-metadata.json', { purpose: 'Read-only independent observer, never an authorization substitute', lessonIds });
  const sqlFile = new URL(`../../../artifacts/staging-test/${run}/closeout-final.sql`, import.meta.url); fs.writeFileSync(sqlFile, query);
  const { stdout } = await promisify(execFile)(fileURLToPath(new URL('../../../node_modules/@supabase/cli-windows-x64/bin/supabase.exe', import.meta.url)),
    ['db', 'query', '--linked', '--project-ref', r.project, '--output', 'json', '--file', fileURLToPath(sqlFile)],
    { cwd: fileURLToPath(new URL('../../../', import.meta.url)), windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  const evidence = JSON.parse(stdout).rows[0].closeout;
  assert.equal(evidence.activeAdmins, 6); assert.equal(evidence.activeSuperAdmins, 1); assert.equal(evidence.admins.length, 5);
  assert.equal(evidence.evidenceBucketPrivate, true);
  assert.equal(evidence.providerTimeout.status, 'refunded'); assert.equal(evidence.providerTimeout.events, 1);
  assert.equal(evidence.providerTimeout.depositPosts, 1); assert.equal(evidence.providerTimeout.refundPosts, 1);
  for (const a of evidence.admins) { assert.equal(a.role, 'admin'); assert.equal(a.status, 'active'); assert.equal(a.confirmed, true); assert.equal(a.authLinked, true); assert.equal(a.creationAudit, 1); }
  assert.equal(evidence.lessons.length, 4);
  for (const l of evidence.lessons) {
    assert.equal(l.lessonEnded, true); assert.equal(l.reportValid, true); assert.equal(l.submittedAfterEnd, true); assert.ok(l.readyEvidence >= 1);
    assert.equal(l.assessmentCount, 1); assert.equal(l.finalizeAuditCount, 1); assert.equal(l.finalPosted, true); assert.equal(l.finalLegs, 2); assert.equal(l.finalNet, '0');
    assert.equal(l.earningLots, l.escrowStatus === 'settled' ? 1 : 0);
    if (l.disputeId) { assert.notEqual(l.disputeStatus, 'open'); assert.equal(l.decisionCount, 1); assert.equal(l.resolveAuditCount, 1); assert.equal(l.decisionByActiveAdmin, true); assert.equal(l.decisionAuditActorsMatch, true); }
    else { assert.equal(l.completionStatus, 'completion_confirmed'); assert.equal(l.escrowStatus, 'settled'); assert.equal(l.resolveAuditCount, 0); }
  }
  const provisioned = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${run}/admin-provisioning.json`, import.meta.url))).verified;
  assert.equal(new Set(provisioned.map(x => x.userId)).size, 5);
  for (const label of ['admin-refund', 'admin-release']) {
    const race = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${run}/${label}-race.json`, import.meta.url)));
    const winner = race.responses.find(x => x.status === 201);
    assert.equal(evidence.lessons.find(x => x.lessonId === race.lesson.id).decisionActor, provisioned.find(x => x.email === winner.actor).userId);
  }
  assert.equal(evidence.lessons.find(x => x.lessonId === r.objects.uiDispute.id).decisionActor,
    provisioned.find(x => x.email === 'dquockhanh2005+tnm-admin02@gmail.com').userId);
  for (const key of ['duplicateReceipts', 'expiredReserved', 'remainingTestTriggers', 'remainingTestFunctions', 'unbalancedEarningAttribution', 'payoutAllocationMismatches']) assert.equal(evidence[key], 0, key);
  const noEarnings = (await r.call(r.clients.outsiderTutor, 'wallet/me/earnings', 200)).data;
  assert.equal(noEarnings.settledEarningsMinor, '0'); assert.equal(noEarnings.withdrawableEarningsMinor, '0');
  const beforeDenied = await r.securitySnapshot();
  const payout = await r.call(r.clients.outsiderTutor, 'payout-requests', 409, { operationId: randomUUID(), amountMinor: '30000000', currency: 'VND' });
  assert.equal(payout.data.code, 'INSUFFICIENT_CONFIRMED_EARNINGS'); assert.deepEqual(await r.securitySnapshot(), beforeDenied);
  r.save('p0-final-audit.json', { project: r.project, evidence, immutable, noEarningsTutor: noEarnings, rejectedPayoutRequestId: payout.requestId });
  r.record('Final PostgreSQL audit: five real Admins, four terminal lesson workflows, exactly one audit/posting each, immutable prior ledger');
} catch (error) {
  r.record('Final P0 audit failed', 'FAIL', { reason: error.code ?? error.name,
    killed: error.killed === true, signal: error.signal ?? undefined,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 260) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
