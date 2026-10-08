-- FIN-RETRY-001: duplicate idempotency keys must not create double entries.
-- SQL uniqueness boundary only; HTTP response replay is a separate PENDING test.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
DO $test$
DECLARE
  tx uuid := gen_random_uuid();
  key text := 'pv2-retry-' || gen_random_uuid();
  duplicate_rejected boolean := false;
  original_tx uuid;
BEGIN
  INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
  VALUES(tx,'deposit',key);
  BEGIN
    INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
    VALUES(gen_random_uuid(),'deposit',key);
  EXCEPTION WHEN unique_violation THEN duplicate_rejected := true;
  END;
  IF NOT duplicate_rejected THEN RAISE EXCEPTION 'FAIL: duplicate ledger key accepted'; END IF;
  SELECT id INTO original_tx FROM public.ledger_transactions WHERE idempotency_key=key;
  IF original_tx IS DISTINCT FROM tx THEN RAISE EXCEPTION 'FAIL: replay did not retrieve original transaction'; END IF;
  IF (SELECT count(*) FROM public.ledger_transactions WHERE idempotency_key=key)<>1 THEN
     RAISE EXCEPTION 'FAIL: duplicate ledger row persisted';
  END IF;
  RAISE NOTICE 'PASS: duplicate ledger idempotency key rejected; original remains addressable';
END;
$test$;
ROLLBACK;
\echo 'PASS: FIN-RETRY-001: SQL uniqueness boundary; no rows committed'
