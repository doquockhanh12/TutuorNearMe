-- FIN-ATOMIC-001: a post followed by an injected application fault must
-- leave zero ledger records and unchanged posted balances.
-- DISPOSABLE LOCAL SUPABASE ONLY. Everything in this file is rolled back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
SET LOCAL statement_timeout = '30s';
DO $test$
DECLARE
  a uuid := gen_random_uuid();
  u uuid := gen_random_uuid();
  user_acc uuid := gen_random_uuid();
  clearing uuid := gen_random_uuid();
  tx uuid := gen_random_uuid();
  idem text := 'v3-pv2-atomic-' || gen_random_uuid();
  failure_caught boolean := false;
  entry_count bigint;
  tx_count bigint;
  balance bigint;
BEGIN
  INSERT INTO auth.users(id,instance_id,aud,role,email,created_at,updated_at)
  VALUES(a,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
         'pv2-atomic-'||u||'@example.invalid',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
  VALUES(u,a,'Production test synthetic tutor','Synthetic tutor','tutor');
  INSERT INTO public.financial_accounts(id,owner_user_id,account_type,currency)
  VALUES(user_acc,u,'user_available','VND');
  SELECT id INTO clearing FROM public.financial_accounts
  WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'
  LIMIT 1;
  IF clearing IS NULL THEN
    clearing := gen_random_uuid();
    INSERT INTO public.financial_accounts(id,account_type,currency)
    VALUES(clearing,'payment_clearing','VND');
  END IF;
  -- Deliberately create and POST a valid ledger transaction in one PL/pgSQL
  -- subtransaction, then simulate a failure just before outer COMMIT.
  BEGIN
    INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
    VALUES(tx,'deposit',idem);
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
    VALUES(tx,user_acc,400000),(tx,clearing,-400000);
    UPDATE public.ledger_transactions SET status='posted' WHERE id=tx;
    RAISE EXCEPTION 'PV2_INJECTED_FAILURE_AFTER_POST';
  EXCEPTION WHEN raise_exception THEN
    IF position('PV2_INJECTED_FAILURE_AFTER_POST' IN SQLERRM) = 0 THEN RAISE; END IF;
    failure_caught := true;
  END;
  IF NOT failure_caught THEN RAISE EXCEPTION 'FAIL: injected failure was not caught'; END IF;
  SELECT count(*) INTO tx_count FROM public.ledger_transactions WHERE id=tx OR idempotency_key=idem;
  SELECT count(*) INTO entry_count FROM public.ledger_entries WHERE transaction_id=tx;
  SELECT coalesce(sum(le.amount_minor),0) INTO balance
  FROM public.ledger_entries le JOIN public.ledger_transactions lt ON lt.id=le.transaction_id
  WHERE le.financial_account_id=user_acc AND lt.status='posted';
  IF tx_count<>0 OR entry_count<>0 OR balance<>0 THEN
    RAISE EXCEPTION 'FAIL: partial finance write persisted (tx=%, entries=%, balance=%)',tx_count,entry_count,balance;
  END IF;
  RAISE NOTICE 'PASS: injected failure rolled back posted ledger transaction and both entries';
  -- A retry using exactly the same idempotency key must be possible after rollback.
  INSERT INTO public.ledger_transactions(id,transaction_type,idempotency_key)
  VALUES(tx,'deposit',idem);
  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
  VALUES(tx,user_acc,400000),(tx,clearing,-400000);
  UPDATE public.ledger_transactions SET status='posted' WHERE id=tx;
  SELECT coalesce(sum(le.amount_minor),0) INTO balance
  FROM public.ledger_entries le JOIN public.ledger_transactions lt ON lt.id=le.transaction_id
  WHERE le.financial_account_id=user_acc AND lt.status='posted';
  IF balance<>400000 THEN RAISE EXCEPTION 'FAIL: retry did not post exactly 400000: %',balance; END IF;
  RAISE NOTICE 'PASS: after rollback, retry with same idempotency key posted once';
END;
$test$;
ROLLBACK;
\echo 'PASS: FIN-ATOMIC-001: local-only SQL subtransaction atomicity; no rows committed'
