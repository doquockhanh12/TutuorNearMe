-- PAY-WEBHOOK-ORDER-001: event provenance validation and replay guard.
-- A provider sandbox and HMAC cryptographic validation are NOT covered here.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
DO $test$
DECLARE
  eid uuid := gen_random_uuid();
  evkey text := 'pv2-event-' || gen_random_uuid();
  rejected boolean := false;
BEGIN
  INSERT INTO public.payment_provider_events
   (id,provider,event_id,event_type,payload_hash,signature_verified,processing_status)
  VALUES(eid,'pv2-synthetic',evkey,'payment.succeeded',repeat('c',64),false,'received');
  BEGIN
    UPDATE public.payment_provider_events
    SET processing_status='processed',processed_at=now()
    WHERE id=eid;
  EXCEPTION WHEN OTHERS THEN
    IF position('signature verification' IN lower(SQLERRM))=0 THEN RAISE; END IF;
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL: unsigned success event processed'; END IF;
  UPDATE public.payment_provider_events SET signature_verified=true,
    processing_status='processed', processed_at=now() WHERE id=eid;
  rejected:=false;
  BEGIN
    UPDATE public.payment_provider_events
    SET processing_status='failed' WHERE id=eid;
  EXCEPTION WHEN OTHERS THEN
    IF position('immutable' IN lower(SQLERRM))=0 THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL: already processed event rewound'; END IF;
  RAISE NOTICE 'PASS: unsigned event not processed and terminal processed event immutable';
END;
$test$;
ROLLBACK;
\echo 'PASS: PAY-WEBHOOK-ORDER-001: database event state guards only; no rows committed'
