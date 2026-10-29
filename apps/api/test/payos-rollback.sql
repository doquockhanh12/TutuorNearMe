-- Staging only; execute through the migration/admin connection. Synthetic fixtures and postings
-- are rolled back, never bank-payment evidence. Runtime grants are exercised separately.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='3s';
DO $$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); auth_a uuid:=gen_random_uuid(); auth_b uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); ev uuid; code bigint; r jsonb; n integer;
 p2 uuid:=gen_random_uuid(); ev2 uuid; code2 bigint;
 checks jsonb:='[]'::jsonb; link text:=repeat('a',32); h text:=repeat('b',64);
BEGIN
 INSERT INTO auth.users(id,aud,role,email) VALUES(auth_a,'authenticated','authenticated','payos-rollback-'||auth_a||'@example.test'),
   (auth_b,'authenticated','authenticated','payos-rollback-'||auth_b||'@example.test');
 INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
 VALUES(a,auth_a,'Synthetic payOS rollback payer','Synthetic payer','learner'),(b,auth_b,'Synthetic payOS rollback outsider','Synthetic outsider','tutor');
 INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES(a,'user_available','VND');
 -- An already-created historical intent is a fixture; no fixture is represented as a KYC/provider PASS.
 INSERT INTO public.payment_intents(id,user_id,provider,payment_method,amount_minor,currency,idempotency_key)
 VALUES(p,a,'payos','bank_transfer',10000,'VND','rollback-test:'||p);
 INSERT INTO tnm_private.payos_topups(payment_intent_id,owner_user_id,operation_id) VALUES(p,a,op) RETURNING order_code INTO code;
 UPDATE public.payment_intents SET status='pending',provider_reference=link WHERE id=p;
 PERFORM set_config('tnm.actor_user_id',a::text,true);
 BEGIN
   PERFORM tnm_private.payos_topup_prepare(a,gen_random_uuid(),'10000','VND');
   RAISE EXCEPTION 'Unverified account was allowed';
 EXCEPTION WHEN SQLSTATE 'TP002' THEN checks:=checks||'"unverified_account_denied"'::jsonb; END;
 PERFORM set_config('tnm.actor_user_id',b::text,true);
 BEGIN
   PERFORM tnm_private.payos_topup_read(b,p);
   RAISE EXCEPTION 'Cross-account read was allowed';
 EXCEPTION WHEN SQLSTATE 'TP003' THEN checks:=checks||'"cross_account_read_denied"'::jsonb; END;
 BEGIN
   PERFORM tnm_private.payos_topup_link(b,p,code,link,'https://pay.payos.vn/web/'||link);
   RAISE EXCEPTION 'Unverified outsider link was allowed';
 EXCEPTION WHEN SQLSTATE 'TP002' THEN checks:=checks||'"outsider_mutation_denied"'::jsonb; END;
 BEGIN
   PERFORM tnm_private.payos_admin_topups(b,20,0,NULL,'desc');
   RAISE EXCEPTION 'Tutor admin access was allowed';
 EXCEPTION WHEN insufficient_privilege THEN checks:=checks||'"admin_role_required"'::jsonb; END;
 PERFORM set_config('tnm.actor_user_id',a::text,true);
 r:=tnm_private.payos_topup_event(code,link,'rollback-'||p,'10000',h); ev:=(r->>'eventId')::uuid;
 SELECT count(*) INTO n FROM tnm_private.payos_topup_pending(20);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one retry claim'; END IF;
 SELECT count(*) INTO n FROM tnm_private.payos_topup_pending(20);
 IF n<>0 THEN RAISE EXCEPTION 'Retry lease did not exclude an already claimed receipt'; END IF;
 checks:=checks||'"retry_claim_lease_excludes_duplicate_claim"'::jsonb;
 PERFORM set_config('tnm.actor_user_id',b::text,true);
 BEGIN
   PERFORM tnm_private.payos_topup_retry_owned(b,p);
   RAISE EXCEPTION 'Cross-account retry was allowed';
 EXCEPTION WHEN SQLSTATE 'TP003' THEN checks:=checks||'"manual_retry_is_owner_scoped"'::jsonb; END;
 PERFORM set_config('tnm.actor_user_id',a::text,true);
 BEGIN
   PERFORM tnm_private.payos_topup_event(code,link,'rollback-'||p,'20000',repeat('c',64));
   RAISE EXCEPTION 'Changed replay was allowed';
 EXCEPTION WHEN SQLSTATE 'TP004' THEN checks:=checks||'"changed_event_replay_denied"'::jsonb; END;
 r:=tnm_private.payos_topup_post(ev,NULL,link,code,'10000','10000','10000');
 IF r->>'status'<>'pending' THEN RAISE EXCEPTION 'NULL provider status caused a credit'; END IF;
 checks:=checks||'"null_provider_status_does_not_credit"'::jsonb;
 r:=tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','9000','10000');
 IF r->>'status'<>'pending' OR r->>'ledgerTransactionId' IS NOT NULL THEN RAISE EXCEPTION 'Underpayment caused a credit'; END IF;
 checks:=checks||'"underpayment_waits_for_reconciliation"'::jsonb;
 r:=tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','11000','10000');
 IF r->>'status'<>'pending' OR r->>'reviewCode'<>'PAYMENT_AMOUNT_MISMATCH' OR r->>'ledgerTransactionId' IS NOT NULL THEN
   RAISE EXCEPTION 'Overpayment caused a credit'; END IF;
 checks:=checks||'"overpayment_waits_for_reconciliation"'::jsonb;
 BEGIN
   PERFORM tnm_private.payos_topup_event(code,link,'stale-extra-'||p,'1000',repeat('f',64));
   r:=tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','10000','10000');
   IF r->>'status'<>'pending' OR r->>'reviewCode'<>'PAYMENT_AMOUNT_MISMATCH' OR r->>'ledgerTransactionId' IS NOT NULL THEN
     RAISE EXCEPTION 'Stale provider total credited despite excess signed receipts'; END IF;
   RAISE check_violation USING MESSAGE='Rollback only the stale-snapshot fixture';
 EXCEPTION WHEN check_violation THEN NULL; END;
 checks:=checks||'"stale_provider_total_cannot_ignore_excess_signed_receipts"'::jsonb;
 BEGIN
   PERFORM tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','10000','10000');
   RAISE check_violation USING MESSAGE='Controlled subtransaction failure after posting';
 EXCEPTION WHEN check_violation THEN NULL; END;
 r:=tnm_private.payos_topup_read(a,p);
 IF r->>'status'<>'pending' OR r->>'ledgerTransactionId' IS NOT NULL THEN RAISE EXCEPTION 'Posting did not roll back'; END IF;
 checks:=checks||'"posting_and_intent_roll_back_atomically"'::jsonb;
 FOR n IN 1..5 LOOP
   r:=tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','10000','10000');
   IF r->>'status'<>'succeeded' THEN RAISE EXCEPTION 'Expected posting success'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.ledger_transactions WHERE reference_type='payment_intent' AND reference_id=p)<>1 THEN RAISE EXCEPTION 'Duplicate posting'; END IF;
 IF (SELECT sum(e.amount_minor) FROM public.ledger_entries e WHERE e.transaction_id=(r->>'ledgerTransactionId')::uuid)<>0 THEN RAISE EXCEPTION 'Unbalanced posting'; END IF;
 IF (SELECT count(*) FROM public.ledger_entries e WHERE e.transaction_id=(r->>'ledgerTransactionId')::uuid)<>2 THEN RAISE EXCEPTION 'Missing double entry'; END IF;
 IF (SELECT balance_minor FROM public.financial_account_balances WHERE owner_user_id=a AND account_type='user_available')<>10000 THEN RAISE EXCEPTION 'Wrong wallet credit'; END IF;
 checks:=checks||'["repeat_post_credits_once","double_entry_balanced","exact_full_credit"]'::jsonb;
 r:=tnm_private.payos_topup_event(code,link,'late-extra-'||p,'1000',repeat('e',64));ev:=(r->>'eventId')::uuid;
 SELECT count(*) INTO n FROM tnm_private.payos_topup_pending(20);
 IF n<>1 THEN RAISE EXCEPTION 'Late receipt for a credited order cannot be retried'; END IF;
 checks:=checks||'"late_receipt_for_credited_order_remains_retryable"'::jsonb;
 r:=tnm_private.payos_topup_post(ev,'PAID',link,code,'10000','11000','1000');
 IF r->>'status'<>'succeeded' OR r->>'reviewCode'<>'PAYMENT_AMOUNT_MISMATCH'
   OR (SELECT count(*) FROM public.ledger_transactions WHERE reference_type='payment_intent' AND reference_id=p)<>1
   OR (SELECT balance_minor FROM public.financial_account_balances WHERE owner_user_id=a AND account_type='user_available')<>10000 THEN
   RAISE EXCEPTION 'Late overpayment was not flagged without changing the original credit'; END IF;
 checks:=checks||'"late_overpayment_review_preserves_original_credit"'::jsonb;
 INSERT INTO public.payment_intents(id,user_id,provider,payment_method,amount_minor,currency,idempotency_key)
   VALUES(p2,a,'payos','bank_transfer',10000,'VND','rollback-test:'||p2);
 INSERT INTO tnm_private.payos_topups(payment_intent_id,owner_user_id,operation_id) VALUES(p2,a,gen_random_uuid()) RETURNING order_code INTO code2;
 UPDATE public.payment_intents SET status='pending',provider_reference=repeat('d',32) WHERE id=p2;
 r:=tnm_private.payos_topup_event(code2,repeat('d',32),'partial-a-'||p2,'4000',repeat('c',64));ev2:=(r->>'eventId')::uuid;
 PERFORM tnm_private.payos_topup_event(code2,repeat('d',32),'partial-b-'||p2,'6000',repeat('d',64));
 PERFORM tnm_private.payos_topup_post(ev2,'PAID',repeat('d',32),code2,'10000','10000','4000');
 IF EXISTS(SELECT 1 FROM public.payment_provider_events WHERE payment_intent_id=p2 AND processing_status='received') THEN
   RAISE EXCEPTION 'Completed topup left earlier partial-payment receipts queued'; END IF;
 checks:=checks||'"partial_receipts_close_after_full_confirmed_payment"'::jsonb;
 PERFORM set_config('tnm.payos_rollback_checks',checks::text,true);
END $$;
SELECT current_setting('tnm.payos_rollback_checks')::jsonb AS passed_checks;
ROLLBACK;
