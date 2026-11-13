-- Follow-up review: fair bounded retries and owner-scoped manual refresh.
ALTER TABLE tnm_private.payos_receipts ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp();
CREATE INDEX payos_receipts_retry_idx ON tnm_private.payos_receipts(next_attempt_at,event_id);
CREATE INDEX payment_provider_events_payos_pending_idx ON public.payment_provider_events(received_at,id)
  WHERE provider='payos' AND processing_status='received';

CREATE OR REPLACE FUNCTION tnm_private.payos_topup_pending(p_limit integer) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record;
BEGIN
 FOR r IN SELECT e.id,e.event_id,e.provider_reference,pr.payment_intent_id,pr.amount_minor,t.order_code
   FROM tnm_private.payos_receipts pr JOIN public.payment_provider_events e ON e.id=pr.event_id
   JOIN tnm_private.payos_topups t ON t.payment_intent_id=pr.payment_intent_id
   JOIN public.payment_intents p ON p.id=t.payment_intent_id
   WHERE e.processing_status='received' AND p.status IN ('created','pending') AND pr.next_attempt_at<=clock_timestamp()
   ORDER BY pr.next_attempt_at,pr.event_id LIMIT least(greatest(p_limit,1),20) FOR UPDATE OF pr SKIP LOCKED
 LOOP
   -- Lease exceeds the bounded batch's worst-case provider timeout; ledger idempotency still applies.
   UPDATE tnm_private.payos_receipts SET next_attempt_at=clock_timestamp()+interval '300 seconds' WHERE event_id=r.id;
   RETURN NEXT jsonb_build_object('eventId',r.id,'paymentId',r.payment_intent_id,'orderCode',r.order_code::text,
     'reference',r.event_id,'amountMinor',r.amount_minor::text,'paymentLinkId',r.provider_reference);
 END LOOP;
END $$;

CREATE FUNCTION tnm_private.payos_topup_retry_owned(p_actor uuid,p_id uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.payos_assert_owner(p_actor);
 IF NOT EXISTS(SELECT 1 FROM tnm_private.payos_topups WHERE payment_intent_id=p_id AND owner_user_id=p_actor) THEN
   RAISE EXCEPTION 'Payment not found' USING ERRCODE='TP003'; END IF;
 RETURN QUERY SELECT jsonb_build_object('eventId',e.id,'paymentId',r.payment_intent_id,'orderCode',t.order_code::text,
   'reference',e.event_id,'amountMinor',r.amount_minor::text,'paymentLinkId',e.provider_reference)
 FROM tnm_private.payos_receipts r JOIN public.payment_provider_events e ON e.id=r.event_id
 JOIN tnm_private.payos_topups t ON t.payment_intent_id=r.payment_intent_id
 WHERE r.payment_intent_id=p_id AND e.processing_status='received' ORDER BY e.received_at,e.id LIMIT 20;
END $$;
REVOKE ALL ON FUNCTION tnm_private.payos_topup_retry_owned(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.payos_topup_retry_owned(uuid,uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.payos_topup_event(p_order bigint,p_link text,p_reference text,p_amount text,p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v public.payment_intents%ROWTYPE; e public.payment_provider_events%ROWTYPE; v_event uuid;
BEGIN
 -- Read binding fields only after acquiring the intent lock, including after a concurrent link update.
 SELECT p.* INTO v FROM public.payment_intents p JOIN tnm_private.payos_topups t ON t.payment_intent_id=p.id
   WHERE t.order_code=p_order FOR UPDATE OF p;
 IF NOT FOUND THEN RETURN jsonb_build_object('ignored',true); END IF;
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
