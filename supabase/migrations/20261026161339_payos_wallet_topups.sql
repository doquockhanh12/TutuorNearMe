-- Additive payOS deposit boundary. No sandbox posting, payouts or escrow policy changes.
CREATE TABLE tnm_private.payos_topups (
  payment_intent_id uuid PRIMARY KEY REFERENCES public.payment_intents(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  order_code bigint GENERATED ALWAYS AS IDENTITY (START WITH 1000000000000) UNIQUE,
  checkout_url text,
  provider_status text NOT NULL DEFAULT 'PENDING' CHECK(provider_status IN ('PENDING','PROCESSING','UNDERPAID','PAID','EXPIRED','CANCELLED','FAILED')),
  review_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner_user_id,operation_id),
  CHECK(order_code BETWEEN 1 AND 9007199254740991),
  CHECK(checkout_url IS NULL OR checkout_url ~ '^https://pay\.payos\.vn/web/[A-Za-z0-9_-]+$')
);
CREATE TABLE tnm_private.payos_receipts (
  event_id uuid PRIMARY KEY REFERENCES public.payment_provider_events(id) ON DELETE RESTRICT,
  payment_intent_id uuid NOT NULL REFERENCES tnm_private.payos_topups(payment_intent_id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK(amount_minor>0 AND amount_minor<=9007199254740991),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payos_receipts_intent_idx ON tnm_private.payos_receipts(payment_intent_id);
ALTER TABLE tnm_private.payos_topups ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.payos_topups FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.payos_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.payos_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.payos_topups,tnm_private.payos_receipts FROM PUBLIC,anon,authenticated,tnm_backend;
REVOKE ALL ON SEQUENCE tnm_private.payos_topups_order_code_seq FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.payos_assert_owner(p_actor uuid,p_kyc boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Invalid payment actor' USING ERRCODE='TP002';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_actor AND u.role IN ('learner','tutor') AND u.status='active'
    AND (NOT p_kyc OR u.identity_verification_status='verified') FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.account_restrictions r WHERE r.user_id=p_actor AND r.lifted_at IS NULL
    AND r.starts_at<=statement_timestamp() AND (r.ends_at IS NULL OR r.ends_at>statement_timestamp())
    AND r.restriction_type IN ('full_suspension','appeal_only')) THEN
    RAISE EXCEPTION 'Payment eligibility required' USING ERRCODE='TP002';
  END IF;
END $$;

CREATE FUNCTION tnm_private.payos_topup_result(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',p.id,'provider','payos','kind','deposit','status',p.status,
   'amountMinor',p.amount_minor::text,'currency',p.currency,'orderCode',t.order_code::text,
   'checkoutUrl',t.checkout_url,'providerStatus',t.provider_status,'reviewCode',t.review_code,'createdAt',p.created_at,'paidAt',p.paid_at,
   'ledgerTransactionId',p.funding_transaction_id,'sandbox',false)
 FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id WHERE p.id=p_id
$$;

CREATE FUNCTION tnm_private.payos_topup_prepare(p_actor uuid,p_operation uuid,p_amount text,p_currency text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_id uuid; v_amount bigint; v_existing public.payment_intents%ROWTYPE;
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor,true);
 IF p_operation IS NULL OR substr(p_operation::text,15,1)<>'4' OR p_currency IS DISTINCT FROM 'VND'
   OR p_amount IS NULL OR p_amount !~ '^[1-9][0-9]{0,15}$' THEN
   RAISE EXCEPTION 'Invalid topup input' USING ERRCODE='TP001'; END IF;
 v_amount:=p_amount::bigint;
 IF v_amount<10000 OR v_amount>9007199254740991 THEN RAISE EXCEPTION 'Unsupported monetary representation' USING ERRCODE='TP001'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('payos.topup:'||p_actor::text||':'||p_operation::text,0));
 SELECT p.* INTO v_existing FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id
   WHERE t.owner_user_id=p_actor AND t.operation_id=p_operation;
 IF FOUND THEN
   IF v_existing.amount_minor<>v_amount OR v_existing.currency<>p_currency THEN
     RAISE EXCEPTION 'Operation payload changed' USING ERRCODE='TP004'; END IF;
   RETURN tnm_private.payos_topup_result(v_existing.id);
 END IF;
 INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
   VALUES(p_actor,'user_available','VND') ON CONFLICT(owner_user_id,currency) WHERE account_type='user_available' DO NOTHING;
 PERFORM 1 FROM public.financial_accounts WHERE owner_user_id=p_actor AND account_type='user_available' AND currency='VND' AND status='active' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wallet unavailable' USING ERRCODE='TP004'; END IF;
 INSERT INTO public.payment_intents(user_id,provider,payment_method,amount_minor,currency,idempotency_key)
   VALUES(p_actor,'payos','bank_transfer',v_amount,'VND','payos:topup:'||p_actor::text||':'||p_operation::text) RETURNING id INTO v_id;
 INSERT INTO tnm_private.payos_topups(payment_intent_id,owner_user_id,operation_id) VALUES(v_id,p_actor,p_operation);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
   VALUES(p_actor,'payos.topup.created','payment_intent',v_id,jsonb_build_object('operationId',p_operation));
 RETURN tnm_private.payos_topup_result(v_id);
END $$;

CREATE FUNCTION tnm_private.payos_topup_link(p_actor uuid,p_id uuid,p_order bigint,p_link text,p_url text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v public.payment_intents%ROWTYPE; t tnm_private.payos_topups%ROWTYPE;
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor,true);
 SELECT * INTO t FROM tnm_private.payos_topups WHERE payment_intent_id=p_id AND owner_user_id=p_actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE='TP003'; END IF;
 SELECT * INTO v FROM public.payment_intents WHERE id=p_id FOR UPDATE;
 IF t.order_code<>p_order OR p_link IS NULL OR p_link !~ '^[a-fA-F0-9]{32}$'
   OR p_url IS DISTINCT FROM 'https://pay.payos.vn/web/'||p_link
   OR (v.provider_reference IS NOT NULL AND v.provider_reference<>p_link) THEN
   RAISE EXCEPTION 'Provider binding conflict' USING ERRCODE='TP004'; END IF;
 UPDATE tnm_private.payos_topups SET checkout_url=p_url WHERE payment_intent_id=p_id;
 IF v.status='created' THEN
   UPDATE public.payment_intents SET provider_reference=p_link,status='pending' WHERE id=p_id;
 END IF;
 RETURN tnm_private.payos_topup_result(p_id);
END $$;

-- Only the backend's SDK-verified, minimized payment data reaches this boundary.
CREATE FUNCTION tnm_private.payos_topup_event(p_order bigint,p_link text,p_reference text,p_amount text,p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v public.payment_intents%ROWTYPE; e public.payment_provider_events%ROWTYPE; v_event uuid;
BEGIN
 SELECT p.* INTO v FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id WHERE t.order_code=p_order;
 IF NOT FOUND THEN RETURN jsonb_build_object('ignored',true); END IF;
 PERFORM 1 FROM public.payment_intents WHERE id=v.id FOR UPDATE;
 IF p_link IS NULL OR p_link !~ '^[a-fA-F0-9]{32}$' OR p_reference IS NULL OR length(p_reference) NOT BETWEEN 1 AND 200
   OR p_amount IS NULL OR p_amount !~ '^[1-9][0-9]{0,15}$' OR p_amount::bigint>9007199254740991
   OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid payment evidence' USING ERRCODE='TP001'; END IF;
 IF v.provider_reference IS NOT NULL AND v.provider_reference<>p_link THEN RAISE EXCEPTION 'Provider binding conflict' USING ERRCODE='TP004'; END IF;
 SELECT * INTO e FROM public.payment_provider_events WHERE provider='payos' AND event_id=p_reference;
 IF FOUND THEN
   IF e.payment_intent_id<>v.id OR e.payload_hash<>p_hash THEN RAISE EXCEPTION 'Provider reference reused' USING ERRCODE='TP004'; END IF;
   RETURN jsonb_build_object('eventId',e.id,'paymentId',v.id,'orderCode',p_order::text,'reference',p_reference,'amountMinor',p_amount,'paymentLinkId',p_link);
 END IF;
 INSERT INTO public.payment_provider_events(provider,event_id,event_type,provider_reference,payment_intent_id,payload_hash,signature_verified)
   VALUES('payos',p_reference,'payment.received',p_link,v.id,p_hash,true) RETURNING id INTO v_event;
 INSERT INTO tnm_private.payos_receipts(event_id,payment_intent_id,amount_minor) VALUES(v_event,v.id,p_amount::bigint);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
   VALUES(NULL,'payos.webhook.verified','payment_intent',v.id,jsonb_build_object('eventId',v_event));
 RETURN jsonb_build_object('eventId',v_event,'paymentId',v.id,'orderCode',p_order::text,'reference',p_reference,'amountMinor',p_amount,'paymentLinkId',p_link);
END $$;

CREATE FUNCTION tnm_private.payos_topup_post(p_event uuid,p_status text,p_link text,p_order bigint,p_total text,p_paid text,p_reference_amount text) RETURNS jsonb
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
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
   VALUES(NULL,'payos.topup.credited','payment_intent',v.id,jsonb_build_object('eventId',p_event,'ledgerTransactionId',v_tx));
 RETURN tnm_private.payos_topup_result(v.id);
END $$;

CREATE FUNCTION tnm_private.payos_topup_observe(p_actor uuid,p_id uuid,p_order bigint,p_link text,p_status text,p_amount text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v public.payment_intents%ROWTYPE; t tnm_private.payos_topups%ROWTYPE;
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor);
 SELECT * INTO t FROM tnm_private.payos_topups WHERE payment_intent_id=p_id AND owner_user_id=p_actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE='TP003'; END IF;
 SELECT * INTO v FROM public.payment_intents WHERE id=p_id FOR UPDATE;
 IF p_order IS DISTINCT FROM t.order_code OR p_link IS DISTINCT FROM v.provider_reference
   OR p_amount IS DISTINCT FROM v.amount_minor::text OR p_status IS NULL
   OR p_status NOT IN ('PENDING','PROCESSING','UNDERPAID','PAID','EXPIRED','CANCELLED','FAILED') THEN
   RAISE EXCEPTION 'Provider observation conflict' USING ERRCODE='TP004'; END IF;
 IF v.status<>'succeeded' THEN UPDATE tnm_private.payos_topups SET provider_status=p_status WHERE payment_intent_id=p_id; END IF;
END $$;

CREATE FUNCTION tnm_private.payos_topup_read(p_actor uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor);
 IF NOT EXISTS(SELECT 1 FROM tnm_private.payos_topups WHERE payment_intent_id=p_id AND owner_user_id=p_actor) THEN
   RAISE EXCEPTION 'Payment not found' USING ERRCODE='TP003'; END IF;
 RETURN tnm_private.payos_topup_result(p_id);
END $$;

CREATE FUNCTION tnm_private.payos_topup_list(p_actor uuid,p_limit integer,p_offset integer,p_status text,p_order text,p_from timestamptz,p_to timestamptz) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor);
 IF p_limit IS NULL OR p_offset IS NULL OR p_order IS NULL OR p_limit NOT BETWEEN 1 AND 101 OR p_offset<0 OR p_offset>1000000 OR p_order NOT IN ('asc','desc')
   OR (p_status IS NOT NULL AND p_status NOT IN ('created','pending','succeeded','failed','expired','refunded')) THEN
   RAISE EXCEPTION 'Invalid payment query' USING ERRCODE='TP001'; END IF;
 RETURN QUERY SELECT tnm_private.payos_topup_result(p.id) FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id
   WHERE t.owner_user_id=p_actor AND (p_status IS NULL OR p.status=p_status)
   AND (p_from IS NULL OR p.created_at>=p_from) AND (p_to IS NULL OR p.created_at<=p_to)
   ORDER BY CASE WHEN p_order='asc' THEN p.created_at END ASC,CASE WHEN p_order='desc' THEN p.created_at END DESC,
    CASE WHEN p_order='asc' THEN p.id END ASC,CASE WHEN p_order='desc' THEN p.id END DESC LIMIT p_limit OFFSET p_offset;
END $$;

CREATE FUNCTION tnm_private.payos_topup_pending(p_limit integer) RETURNS SETOF jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('eventId',e.id,'paymentId',r.payment_intent_id,'orderCode',t.order_code::text,
   'reference',e.event_id,'amountMinor',r.amount_minor::text,'paymentLinkId',e.provider_reference)
 FROM tnm_private.payos_receipts r JOIN public.payment_provider_events e ON e.id=r.event_id
 JOIN tnm_private.payos_topups t ON t.payment_intent_id=r.payment_intent_id
 JOIN public.payment_intents p ON p.id=t.payment_intent_id
 WHERE e.processing_status='received' AND p.status IN ('created','pending') ORDER BY e.received_at,e.id LIMIT least(greatest(p_limit,1),20)
$$;

CREATE FUNCTION tnm_private.payos_admin_topups(p_actor uuid,p_limit integer,p_offset integer,p_status text,p_order text) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR p_actor IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active') THEN
   RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_offset IS NULL OR p_order IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset NOT BETWEEN 0 AND 1000000 OR p_order NOT IN ('asc','desc') THEN
   RAISE EXCEPTION 'Invalid payment query' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT tnm_private.payos_topup_result(p.id)||jsonb_build_object('ownerUserId',p.user_id,
   'pendingReceipts',(SELECT count(*) FROM public.payment_provider_events e WHERE e.payment_intent_id=p.id AND e.processing_status='received'))
   FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id
   WHERE p_status IS NULL OR p.status=p_status
   ORDER BY CASE WHEN p_order='asc' THEN p.created_at END ASC,CASE WHEN p_order='desc' THEN p.created_at END DESC,
    CASE WHEN p_order='asc' THEN p.id END ASC,CASE WHEN p_order='desc' THEN p.id END DESC LIMIT p_limit OFFSET p_offset;
END $$;

DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT oid::regprocedure AS signature FROM pg_proc WHERE pronamespace='tnm_private'::regnamespace AND proname LIKE 'payos_%' LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,tnm_backend',r.signature);
   IF r.signature::text !~ 'payos_(assert_owner|topup_result)\(' THEN
     EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tnm_backend',r.signature);
   END IF;
 END LOOP;
END $$;
