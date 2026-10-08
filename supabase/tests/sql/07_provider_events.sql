-- Provider-event constraints and idempotency; synthetic payloads only. ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
DO $v3$
DECLARE
  provider_name text := 'v3-synthetic';
  fake_id text := 'event-'||gen_random_uuid();
  event_row uuid;
  rejected boolean;
BEGIN
  rejected := false;
  BEGIN
    INSERT INTO public.payment_provider_events(provider,event_id,event_type,payload_hash,
      signature_verified,processing_status,processed_at)
    VALUES(provider_name,fake_id,'test.paid',repeat('a',64),false,'processed',now());
  EXCEPTION WHEN OTHERS THEN
    IF position('signature verification' in lower(SQLERRM))=0 THEN RAISE; END IF;
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL: unsigned provider event processed'; END IF;
  RAISE NOTICE 'PASS: unsigned provider event cannot be marked processed';

  INSERT INTO public.payment_provider_events(provider,event_id,event_type,payload_hash)
  VALUES(provider_name,fake_id,'test.paid',repeat('a',64))
  RETURNING id INTO event_row;
  rejected := false;
  BEGIN
    INSERT INTO public.payment_provider_events(provider,event_id,event_type,payload_hash)
    VALUES(provider_name,fake_id,'test.paid',repeat('a',64));
  EXCEPTION WHEN unique_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL: duplicate event replay accepted'; END IF;
  RAISE NOTICE 'PASS: duplicate provider+event_id rejected';

  UPDATE public.payment_provider_events
  SET signature_verified=true,processing_status='processed',processed_at=now()
  WHERE id=event_row;
  rejected := false;
  BEGIN
    UPDATE public.payment_provider_events SET event_id='tampered-'||fake_id WHERE id=event_row;
  EXCEPTION WHEN OTHERS THEN
    IF position('immutable' in lower(SQLERRM))=0 THEN RAISE; END IF;
    rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FAIL: processed event mutated'; END IF;
  RAISE NOTICE 'PASS: processed event immutable';
END;
$v3$;
ROLLBACK;
\echo 'PASS: provider event idempotency suite completed; data rolled back'
