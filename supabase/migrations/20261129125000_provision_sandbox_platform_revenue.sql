BEGIN;
SET LOCAL lock_timeout='5s';

-- The sandbox configuration is installed only in the designated Staging project.
-- Provision an empty account. The settlement worker alone posts its Ledger legs.
DO $stage$
DECLARE account_id uuid;
BEGIN
  IF to_regclass('tnm_private.wallet_sandbox_config') IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_config
    WHERE singleton AND enabled AND project_ref='gxplhjprdiomwdrmjwge') THEN RETURN; END IF;

  INSERT INTO public.financial_accounts(account_type,currency)
    VALUES('platform_revenue','VND') ON CONFLICT DO NOTHING
    RETURNING id INTO account_id;

  IF (SELECT count(*) FROM public.financial_accounts
    WHERE owner_user_id IS NULL AND account_type='platform_revenue'
      AND currency='VND' AND status='active')<>1 THEN
    RAISE EXCEPTION 'An active Staging sandbox platform revenue account is required';
  END IF;

  IF account_id IS NOT NULL THEN
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(NULL,'wallet_sandbox.platform_revenue.provisioned','financial_accounts',account_id,
      jsonb_build_object('currency','VND','sandbox',true,'openingBalanceVnd','0'));
  END IF;
END $stage$;

COMMIT;
