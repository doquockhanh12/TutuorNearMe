-- Close previously received partial-payment evidence atomically with a full, confirmed credit.
-- Do not change any posted ledger entry or processed provider event.
CREATE OR REPLACE FUNCTION tnm_private.payos_topup_post(p_event uuid,p_status text,p_link text,p_order bigint,p_total text,p_paid text,p_reference_amount text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v public.payment_intents%ROWTYPE; e public.payment_provider_events%ROWTYPE; r tnm_private.payos_receipts%ROWTYPE;
  v_available uuid; v_clearing uuid; v_tx uuid; v_order bigint;
BEGIN
 SELECT * INTO r FROM tnm_private.payos_receipts WHERE event_id=p_event;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment receipt not found' USING ERRCODE='TP003'; END IF;
 SELECT * INTO v FROM public.payment_intents WHERE id=r.payment_intent_id FOR UPDATE;
 SELECT * INTO e FROM public.payment_provider_events WHERE id=p_event FOR UPDATE;
 SELECT order_code INTO v_order FROM tnm_private.payos_topups WHERE payment_intent_id=v.id;
 IF p_link IS DISTINCT FROM e.provider_reference OR p_order IS DISTINCT FROM v_order OR NOT e.signature_verified
   OR p_total IS NULL OR p_paid IS NULL OR p_reference_amount IS NULL OR p_total !~ '^[0-9]{1,16}$'
   OR p_paid !~ '^[0-9]{1,16}$' OR p_reference_amount !~ '^[0-9]{1,16}$'
   OR p_reference_amount::bigint<>r.amount_minor THEN RAISE EXCEPTION 'Provider reconciliation conflict' USING ERRCODE='TP004'; END IF;
 IF v.status='succeeded' THEN
   IF e.processing_status='received' THEN UPDATE public.payment_provider_events SET processing_status='ignored',error_code='ALREADY_CREDITED' WHERE id=p_event; END IF;
   RETURN tnm_private.payos_topup_result(v.id);
 END IF;
 IF p_status IS DISTINCT FROM 'PAID' OR p_total::bigint<>v.amount_minor OR p_paid::bigint<>v.amount_minor THEN
   UPDATE tnm_private.payos_topups SET review_code=CASE WHEN p_paid::bigint>v.amount_minor THEN 'PAYMENT_AMOUNT_MISMATCH' ELSE 'PAYMENT_AWAITING_CONFIRMATION' END WHERE payment_intent_id=v.id;
   RETURN tnm_private.payos_topup_result(v.id);
 END IF;
 IF v.status NOT IN ('created','pending') THEN RAISE EXCEPTION 'Payment state conflict' USING ERRCODE='TP004'; END IF;
 IF v.status='created' THEN UPDATE public.payment_intents SET provider_reference=p_link,status='pending' WHERE id=v.id; END IF;
 SELECT id INTO v_available FROM public.financial_accounts WHERE owner_user_id=v.user_id AND account_type='user_available' AND currency='VND';
 INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES(NULL,'payment_clearing','VND')
   ON CONFLICT(account_type,currency) WHERE owner_user_id IS NULL DO NOTHING;
 SELECT id INTO v_clearing FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND';
 PERFORM 1 FROM public.financial_accounts WHERE id IN(v_available,v_clearing) ORDER BY id FOR UPDATE;
 IF (SELECT count(*) FROM public.financial_accounts WHERE id IN(v_available,v_clearing) AND status='active')<>2 THEN
   RAISE EXCEPTION 'Financial account unavailable' USING ERRCODE='TP004'; END IF;
 INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
   VALUES('deposit','VND','payment_intent',v.id,'payos:deposit:'||v.id::text,'payOS wallet topup',jsonb_build_object('provider','payos','paymentIntentId',v.id)) RETURNING id INTO v_tx;
 INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
   VALUES(v_tx,v_clearing,-v.amount_minor),(v_tx,v_available,v.amount_minor);
 UPDATE public.ledger_transactions SET status='posted',posted_at=clock_timestamp() WHERE id=v_tx;
 UPDATE public.payment_provider_events SET processing_status='processed',processed_at=clock_timestamp() WHERE id=p_event;
 UPDATE public.payment_intents SET status='succeeded',paid_at=clock_timestamp(),verified_success_event_id=p_event,funding_transaction_id=v_tx WHERE id=v.id;
 UPDATE tnm_private.payos_topups SET review_code=NULL WHERE payment_intent_id=v.id;
 UPDATE tnm_private.payos_topups SET provider_status='PAID' WHERE payment_intent_id=v.id;
 UPDATE public.payment_provider_events SET processing_status='ignored',error_code='ALREADY_CREDITED'
   WHERE payment_intent_id=v.id AND provider='payos' AND processing_status='received';
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
   VALUES(NULL,'payos.topup.credited','payment_intent',v.id,jsonb_build_object('eventId',p_event,'ledgerTransactionId',v_tx));
 RETURN tnm_private.payos_topup_result(v.id);
END $$;
