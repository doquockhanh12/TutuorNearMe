-- Verify RLS enabled and role grants on critical data. READ ONLY.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $v3$
DECLARE
  v_t text;
  v_tables text[] := ARRAY[
    'users','user_addresses','user_identity_documents','user_identity_fingerprints',
    'bank_accounts','ledger_transactions','ledger_entries','financial_accounts',
    'escrows','escrow_allocations','payout_requests','payment_intents',
    'confirmed_schedule_slots','payment_provider_events','tutoring_requests'
  ];
BEGIN
  FOREACH v_t IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=v_t AND c.relkind='r' AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'FAIL: RLS not enabled on public.%', v_t;
    END IF;
    IF has_table_privilege('anon',format('public.%I',v_t),'SELECT') OR
       has_table_privilege('authenticated',format('public.%I',v_t),'SELECT') OR
       has_table_privilege('anon',format('public.%I',v_t),'INSERT') OR
       has_table_privilege('authenticated',format('public.%I',v_t),'UPDATE') THEN
      RAISE EXCEPTION 'FAIL: unexpected browser role privileges on public.%', v_t;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS: % sensitive tables have RLS and browser role privileges revoked',array_length(v_tables,1);
  IF to_regclass('public.locations') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: locations table still exists'; END IF;
  IF to_regclass('public.schedule_hold') IS NOT NULL THEN RAISE EXCEPTION 'FAIL: schedule_hold created'; END IF;
  IF NOT public.jsonb_has_sensitive_key_v3('{"nested":[{"refresh_token":"synthetic"}]}') THEN
    RAISE EXCEPTION 'FAIL: nested token not detected';
  END IF;
  RAISE NOTICE 'PASS: privacy guard and removed tables';
END;
$v3$;
ROLLBACK;
\echo 'PASS: security permissions suite completed'
