BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rewards_sandbox_enabled()
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
BEGIN
  IF to_regclass('tnm_private.wallet_sandbox_config') IS NULL
     OR to_regclass('tnm_private.wallet_sandbox_users') IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_config
    WHERE singleton AND enabled AND project_ref='gxplhjprdiomwdrmjwge');
END;
$$;

DO $migration$
DECLARE name text; old_check text; definition text; old_fraction_guard text;
BEGIN
  FOREACH name IN ARRAY ARRAY['financial_accounts_account_type_check','ledger_transactions_transaction_type_check'] LOOP
    SELECT pg_get_expr(conbin, conrelid) INTO STRICT old_check FROM pg_constraint
    WHERE conname=name AND conrelid IN ('public.financial_accounts'::regclass,'public.ledger_transactions'::regclass);
    IF name='financial_accounts_account_type_check' THEN
      ALTER TABLE public.financial_accounts DROP CONSTRAINT financial_accounts_account_type_check;
      EXECUTE format('ALTER TABLE public.financial_accounts ADD CONSTRAINT financial_accounts_account_type_check CHECK ((%s) OR account_type IN (%L,%L))',
        old_check,'tutor_reward_sandbox_credit','tutor_reward_sandbox_donation');
    ELSE
      ALTER TABLE public.ledger_transactions DROP CONSTRAINT ledger_transactions_transaction_type_check;
      EXECUTE format('ALTER TABLE public.ledger_transactions ADD CONSTRAINT ledger_transactions_transaction_type_check CHECK ((%s) OR transaction_type = %L)',
        old_check,'tutor_reward_sandbox_allocation');
    END IF;
  END LOOP;

  SELECT pg_get_functiondef('public.guard_ledger_transaction_posting()'::regprocedure) INTO definition;
  old_fraction_guard := 'new.currency <> ''VND'' or (';
  IF (length(definition)-length(replace(definition,old_fraction_guard,'')))/length(old_fraction_guard)<>1 THEN
    RAISE EXCEPTION 'Unexpected Ledger fractional transaction guard';
  END IF;
  EXECUTE replace(definition,old_fraction_guard,
    'new.currency <> ''VND'' or (new.transaction_type <> ''tutor_reward_sandbox_allocation'' and ');
END $migration$;

CREATE FUNCTION tnm_private.tutor_rewards_guard_ledger_reference()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  claimed tnm_private.tutor_rewards_funding%ROWTYPE;
  cycle tnm_private.tutor_rewards_cycles%ROWTYPE;
  source_delta numeric; credit_delta numeric; donation_delta numeric; unexpected integer;
BEGIN
  IF NEW.transaction_type <> 'tutor_reward_sandbox_allocation' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.status='posted' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF NEW.currency <> 'VND' OR NEW.reference_type IS DISTINCT FROM 'tutor_rewards_cycle'
     OR NEW.reference_id IS NULL OR NEW.idempotency_key IS DISTINCT FROM 'tutor-rewards-v2:'||NEW.reference_id::text
     OR NOT NEW.metadata @> '{"namespace":"tutor-rewards-v2","sandbox":true}'::jsonb
     OR NOT tnm_private.tutor_rewards_sandbox_enabled() THEN
    RAISE EXCEPTION 'Invalid Tutor Rewards sandbox Ledger reference';
  END IF;
  SELECT * INTO cycle FROM tnm_private.tutor_rewards_cycles WHERE id=NEW.reference_id;
  SELECT * INTO claimed FROM tnm_private.tutor_rewards_funding WHERE cycle_id=NEW.reference_id;
  IF cycle.status IS DISTINCT FROM 'awaiting_settlement' OR claimed.cycle_id IS NULL
     OR claimed.reward_hundredths+claimed.donation_hundredths<=0 THEN
    RAISE EXCEPTION 'Tutor Rewards funding is not reserved for this Ledger reference';
  END IF;
  IF NEW.status='posted' AND OLD.status IS DISTINCT FROM 'posted' THEN
    SELECT coalesce(sum(e.amount_exact) FILTER (WHERE a.id=claimed.revenue_account_id AND a.account_type='platform_revenue'),0)*100,
      coalesce(sum(e.amount_exact) FILTER (WHERE a.account_type='tutor_reward_sandbox_credit'),0)*100,
      coalesce(sum(e.amount_exact) FILTER (WHERE a.account_type='tutor_reward_sandbox_donation'),0)*100,
      count(*) FILTER (WHERE a.owner_user_id IS NOT NULL OR a.currency<>'VND' OR a.status<>'active'
        OR (a.id<>claimed.revenue_account_id AND a.account_type NOT IN ('tutor_reward_sandbox_credit','tutor_reward_sandbox_donation'))
        OR (a.id=claimed.revenue_account_id AND e.amount_exact>=0) OR (a.id<>claimed.revenue_account_id AND e.amount_exact<=0))
    INTO source_delta,credit_delta,donation_delta,unexpected
    FROM public.ledger_entries e JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=NEW.id;
    IF unexpected<>0 OR credit_delta<>claimed.reward_hundredths OR donation_delta<>claimed.donation_hundredths
       OR source_delta<>-(claimed.reward_hundredths+claimed.donation_hundredths) THEN
      RAISE EXCEPTION 'Tutor Rewards Ledger does not match the reserved allocation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_tutor_reward_sandbox_ledger_reference BEFORE INSERT OR UPDATE ON public.ledger_transactions
FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_ledger_reference();

CREATE FUNCTION tnm_private.tutor_rewards_guard_ledger_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.financial_accounts WHERE id=NEW.financial_account_id
    AND account_type IN ('tutor_reward_sandbox_credit','tutor_reward_sandbox_donation'))
    AND NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE id=NEW.transaction_id
      AND transaction_type='tutor_reward_sandbox_allocation') THEN
    RAISE EXCEPTION 'Tutor Rewards sandbox liability accounts are isolated';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_tutor_reward_sandbox_ledger_entry BEFORE INSERT OR UPDATE ON public.ledger_entries
FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_ledger_entry();

CREATE FUNCTION tnm_private.tutor_rewards_revenue_account(p_cycle uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT revenue.id FROM tnm_private.tutor_rewards_cycles cycle
  CROSS JOIN public.financial_accounts revenue
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT s.request_id) matched_count, sum(s.platform_fee_hundredths) fee
    FROM jsonb_array_elements(cycle.ledger_refs) ref
    JOIN tnm_private.class_financial_settlements s ON s.request_id=(ref->>'requestId')::uuid
      AND s.ledger_transaction_id=(ref->>'ledgerTransactionId')::uuid AND s.tutor_user_id=cycle.tutor_account_id
      AND s.platform_fee_hundredths=(ref->>'platformFeeHundredths')::numeric
    JOIN public.ledger_transactions x ON x.id=s.ledger_transaction_id AND x.status='posted' AND x.currency='VND'
      AND x.transaction_type='class_settlement' AND x.reference_type='class_financial_closeout' AND x.reference_id=s.request_id
      AND x.metadata @> '{"namespace":"class-closeout-v1","sandbox":true}'::jsonb
    WHERE s.request_id=ANY(cycle.course_ids)
      AND s.platform_fee_hundredths=(SELECT coalesce(sum(e.amount_exact),0)*100 FROM public.ledger_entries e
      WHERE e.transaction_id=x.id AND e.financial_account_id=revenue.id)
  ) matched
  WHERE cycle.id=p_cycle AND revenue.account_type='platform_revenue' AND revenue.owner_user_id IS NULL
    AND revenue.currency='VND' AND revenue.status='active' AND matched.matched_count=cardinality(cycle.course_ids)
    AND matched.fee=cycle.fee_hundredths;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_reserve_draw(p_cycle uuid, p_max numeric, p_reward numeric, p_donation numeric,
  p_revenue uuid, p_budget numeric)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE open_exposure numeric; allocated numeric; revenue_balance numeric;
BEGIN
  IF p_max=0 THEN RETURN NULL; END IF;
  IF p_revenue IS NULL THEN RETURN 'REVENUE_EVIDENCE_MISMATCH'; END IF;
  SELECT coalesce(sum(f.maximum_hundredths) FILTER (WHERE c.closed_at IS NULL),0),
    coalesce(sum(f.reward_hundredths+f.donation_hundredths) FILTER (WHERE c.status='completed'),0)
  INTO open_exposure,allocated
  FROM tnm_private.tutor_rewards_funding f JOIN tnm_private.tutor_rewards_cycles c ON c.id=f.cycle_id
  WHERE f.revenue_account_id=p_revenue AND f.cycle_id<>p_cycle;
  SELECT coalesce(sum(e.amount_exact),0)*100 INTO revenue_balance FROM public.ledger_entries e
  JOIN public.ledger_transactions x ON x.id=e.transaction_id AND x.status='posted'
  WHERE e.financial_account_id=p_revenue;
  IF open_exposure+allocated+p_max>p_budget THEN RETURN 'REWARD_BUDGET_INSUFFICIENT'; END IF;
  IF open_exposure+p_max>revenue_balance OR p_reward+p_donation>p_max THEN RETURN 'PLATFORM_FUNDS_INSUFFICIENT'; END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_post_sandbox(p_cycle uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  claimed tnm_private.tutor_rewards_funding%ROWTYPE;
  credit_account uuid; donation_account uuid; tx uuid; source_balance numeric; obligation numeric;
BEGIN
  SELECT * INTO STRICT claimed FROM tnm_private.tutor_rewards_funding WHERE cycle_id=p_cycle;
  obligation:=claimed.reward_hundredths+claimed.donation_hundredths;
  IF obligation=0 THEN RETURN NULL; END IF;
  IF NOT tnm_private.tutor_rewards_sandbox_enabled()
     OR tnm_private.tutor_rewards_revenue_account(p_cycle) IS DISTINCT FROM claimed.revenue_account_id THEN
    RAISE EXCEPTION 'Tutor Rewards source is no longer valid';
  END IF;
  INSERT INTO public.financial_accounts(account_type,currency)
  VALUES ('tutor_reward_sandbox_credit','VND'),('tutor_reward_sandbox_donation','VND') ON CONFLICT DO NOTHING;
  SELECT id INTO STRICT credit_account FROM public.financial_accounts
    WHERE account_type='tutor_reward_sandbox_credit' AND currency='VND' AND owner_user_id IS NULL AND status='active';
  SELECT id INTO STRICT donation_account FROM public.financial_accounts
    WHERE account_type='tutor_reward_sandbox_donation' AND currency='VND' AND owner_user_id IS NULL AND status='active';

  -- Credit accounts represent sandbox liabilities. Nothing enters a withdrawable
  -- user_available balance or the platform's general-purpose donation account.
  INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
  VALUES ('tutor_reward_sandbox_allocation','VND','tutor_rewards_cycle',p_cycle,'tutor-rewards-v2:'||p_cycle::text,
    'Tutor Rewards V2 sandbox allocation','{"namespace":"tutor-rewards-v2","sandbox":true}') RETURNING id INTO tx;
  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
  SELECT tx,account_id,trunc(delta/100)::bigint,mod(delta,100)::smallint
  FROM (VALUES (claimed.revenue_account_id,-obligation),(credit_account,claimed.reward_hundredths),
    (donation_account,claimed.donation_hundredths)) legs(account_id,delta) WHERE delta<>0;
  UPDATE public.ledger_transactions SET status='posted',posted_at=clock_timestamp() WHERE id=tx;

  SELECT coalesce(sum(e.amount_exact),0)*100 INTO source_balance FROM public.ledger_entries e
  JOIN public.ledger_transactions x ON x.id=e.transaction_id AND x.status='posted'
  WHERE e.financial_account_id=claimed.revenue_account_id;
  IF source_balance<0 THEN RAISE EXCEPTION 'Insufficient Tutor Rewards platform funds'; END IF;
  RETURN tx;
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_sandbox_enabled(),tnm_private.tutor_rewards_guard_ledger_reference(),
  tnm_private.tutor_rewards_guard_ledger_entry(),
  tnm_private.tutor_rewards_revenue_account(uuid),tnm_private.tutor_rewards_reserve_draw(uuid,numeric,numeric,numeric,uuid,numeric),
  tnm_private.tutor_rewards_post_sandbox(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

COMMIT;
