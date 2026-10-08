-- Ledger invariants exercised on synthetic transaction rows (ROLLED BACK).
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, extensions;
SET LOCAL statement_timeout = '30s';
DO $v3$
DECLARE
  acct1 uuid; acct2 uuid; tx uuid; v_failed boolean;
  v_type text := 'payment_clearing';
BEGIN
  -- Use a synthetic, non-user clearing account where negative balances are allowed.
  SELECT id INTO acct1 FROM public.financial_accounts
  WHERE account_type='payment_clearing' AND currency='VND' AND owner_user_id IS NULL LIMIT 1;
  IF acct1 IS NULL THEN
    INSERT INTO public.financial_accounts(account_type,currency)
    VALUES('payment_clearing','VND') RETURNING id INTO acct1;
  END IF;
  SELECT id INTO acct2 FROM public.financial_accounts
  WHERE account_type='payout_pending' AND currency='VND' AND owner_user_id IS NULL LIMIT 1;
  IF acct2 IS NULL THEN
    INSERT INTO public.financial_accounts(account_type,currency)
    VALUES('payout_pending','VND') RETURNING id INTO acct2;
  END IF;

  INSERT INTO public.ledger_transactions(transaction_type,idempotency_key)
  VALUES('deposit','test-v3-'||gen_random_uuid()) RETURNING id INTO tx;

  v_failed := false;
  BEGIN
    UPDATE public.ledger_transactions SET status='posted' WHERE id=tx;
  EXCEPTION WHEN OTHERS THEN
    IF position('needs at least two entries' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: empty ledger transaction posted'; END IF;
  RAISE NOTICE 'PASS: zero-entry ledger cannot post';

  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
  VALUES(tx,acct1,-50000),(tx,acct2,40000);
  v_failed := false;
  BEGIN
    UPDATE public.ledger_transactions SET status='posted' WHERE id=tx;
  EXCEPTION WHEN OTHERS THEN
    IF position('not balanced' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: unbalanced ledger posted'; END IF;
  RAISE NOTICE 'PASS: unbalanced ledger cannot post';

  UPDATE public.ledger_entries SET amount_minor=50000
  WHERE transaction_id=tx AND financial_account_id=acct2;
  UPDATE public.ledger_transactions SET status='posted' WHERE id=tx;
  IF NOT EXISTS(SELECT 1 FROM public.ledger_transactions WHERE id=tx AND status='posted') THEN
    RAISE EXCEPTION 'FAIL: balanced ledger refused';
  END IF;
  RAISE NOTICE 'PASS: balanced ledger posted';

  v_failed := false;
  BEGIN
    DELETE FROM public.ledger_entries WHERE transaction_id=tx;
  EXCEPTION WHEN OTHERS THEN
    IF position('immutable' in lower(SQLERRM))=0 THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'FAIL: posted ledger entries deletable'; END IF;
  RAISE NOTICE 'PASS: posted ledger entries immutable';
END;
$v3$;
ROLLBACK;
\echo 'PASS: ledger suite completed; no changes committed'
