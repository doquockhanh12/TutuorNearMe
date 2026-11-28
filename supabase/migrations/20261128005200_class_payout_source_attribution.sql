CREATE TABLE tnm_private.class_payout_allocations (
  payout_id uuid NOT NULL REFERENCES tnm_private.wallet_sandbox_operations(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES tnm_private.class_financial_settlements(request_id) ON DELETE RESTRICT,
  amount_hundredths numeric(30,0) NOT NULL CHECK (amount_hundredths>0),
  PRIMARY KEY (payout_id,request_id)
);
CREATE INDEX class_payout_allocations_by_request ON tnm_private.class_payout_allocations(request_id);
CREATE INDEX class_financial_settlements_by_tutor
  ON tnm_private.class_financial_settlements(tutor_user_id,settled_at,request_id);
ALTER TABLE tnm_private.class_payout_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_payout_allocations
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.class_payout_credit_sources(p_owner uuid)
RETURNS TABLE(request_id uuid, amount_hundredths numeric, settled_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT s.request_id,s.tutor_income_hundredths+s.learner_absence_hundredths,s.settled_at
  FROM tnm_private.class_financial_settlements s
  JOIN public.financial_accounts a ON a.id=s.tutor_financial_account_id
    AND a.owner_user_id=s.tutor_user_id AND a.account_type='user_available' AND a.currency='VND'
  JOIN public.ledger_transactions x ON x.id=s.ledger_transaction_id AND x.status='posted'
    AND x.transaction_type='class_settlement' AND x.reference_type='class_financial_closeout'
    AND x.reference_id=s.request_id AND x.currency='VND'
    AND x.idempotency_key='class-closeout-v1:'||s.request_id::text
    AND x.metadata @> '{"namespace":"class-closeout-v1","sandbox":true}'::jsonb
  WHERE s.tutor_user_id=p_owner AND s.tutor_income_hundredths+s.learner_absence_hundredths>0
    AND s.tutor_income_hundredths+s.learner_absence_hundredths=(
      SELECT sum(e.amount_exact)*100 FROM public.ledger_entries e
      WHERE e.transaction_id=x.id AND e.financial_account_id=a.id
    );
$$;

CREATE FUNCTION tnm_private.reserve_payout_earning_sources(p_owner uuid,p_payout uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE outstanding numeric; take_amount numeric; source record;
BEGIN
  -- The owner lock serializes posting, other payouts, cancellation and provider events.
  PERFORM 1 FROM public.users WHERE id=p_owner FOR UPDATE;
  SELECT o.amount_minor::numeric*100 INTO outstanding FROM tnm_private.wallet_sandbox_operations o
  WHERE o.id=p_payout AND o.owner_user_id=p_owner AND o.kind='payout' AND o.status='pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout source reservation conflict' USING ERRCODE='TF004'; END IF;

  FOR source IN
    SELECT e.id,e.amount_minor::numeric-coalesce((
      SELECT sum(a.amount_minor) FROM tnm_private.payout_earning_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.payout_id AND o.status IN ('pending','paid')
      WHERE a.earning_lot_id=e.id
    ),0) AS remaining_minor
    FROM tnm_private.tutor_earning_lots e
    JOIN public.ledger_transactions t ON t.id=e.transaction_id AND t.status='posted' AND t.transaction_type='lesson_settlement'
    JOIN tnm_private.wallet_sandbox_operations o ON o.id=e.escrow_id AND o.status='settled'
      AND o.final_transaction_id=t.id AND o.beneficiary_user_id=p_owner
    JOIN tnm_private.lesson_completions c ON c.lesson_id=e.lesson_id AND c.status IN ('completion_confirmed','resolved_release')
    WHERE e.tutor_user_id=p_owner ORDER BY e.created_at,e.id
  LOOP
    take_amount:=least(outstanding/100,source.remaining_minor);
    IF take_amount<=0 THEN CONTINUE; END IF;
    INSERT INTO tnm_private.payout_earning_allocations(payout_id,earning_lot_id,amount_minor)
      VALUES(p_payout,source.id,take_amount::bigint);
    outstanding:=outstanding-take_amount*100;
    EXIT WHEN outstanding=0;
  END LOOP;
  IF outstanding=0 THEN RETURN; END IF;

  FOR source IN
    SELECT e.request_id,e.amount_hundredths-coalesce((
      SELECT sum(a.amount_hundredths) FROM tnm_private.class_payout_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.payout_id AND o.status IN ('pending','paid')
      WHERE a.request_id=e.request_id
    ),0) AS remaining_exact
    FROM tnm_private.class_payout_credit_sources(p_owner) e ORDER BY e.settled_at,e.request_id
  LOOP
    take_amount:=least(outstanding,source.remaining_exact);
    IF take_amount<=0 THEN CONTINUE; END IF;
    INSERT INTO tnm_private.class_payout_allocations(payout_id,request_id,amount_hundredths)
      VALUES(p_payout,source.request_id,take_amount);
    outstanding:=outstanding-take_amount;
    EXIT WHEN outstanding=0;
  END LOOP;
  IF outstanding<>0 THEN
    RAISE EXCEPTION 'Insufficient reconciled earnings' USING ERRCODE='TF007';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_before_tuition_command(p_actor uuid,p_action text,p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF p_action='settle' THEN RAISE EXCEPTION 'Learner/Admin confirmation required' USING ERRCODE='TF002'; END IF;
  IF p_action='refund' AND EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations o
    JOIN tnm_private.lesson_completions c ON c.lesson_id=o.lesson_id WHERE o.id=(p_body->>'id')::uuid)
  THEN RAISE EXCEPTION 'Completion refund requires dispute adjudication' USING ERRCODE='TF004'; END IF;
  v_result:=tnm_private.wallet_sandbox_legacy_command(p_actor,p_action,p_body);
  IF p_action='payout' THEN
    PERFORM tnm_private.reserve_payout_earning_sources(p_actor,(v_result->>'id')::uuid);
  END IF;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_event(
  p_id uuid,p_event uuid,p_hash text,p_outcome text,p_amount text,p_currency text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.wallet_sandbox_operations%ROWTYPE; v_owned_hundredths numeric;
BEGIN
  SELECT * INTO v FROM tnm_private.wallet_sandbox_operations WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Operation not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users WHERE id=v.owner_user_id FOR UPDATE;
  SELECT * INTO STRICT v FROM tnm_private.wallet_sandbox_operations WHERE id=p_id FOR UPDATE;
  IF v.kind='payout' AND v.status='pending' THEN
    SELECT coalesce(sum(a.amount_minor::numeric)*100,0) INTO v_owned_hundredths
    FROM tnm_private.payout_earning_allocations a
    JOIN tnm_private.tutor_earning_lots e ON e.id=a.earning_lot_id AND e.tutor_user_id=v.owner_user_id
    WHERE a.payout_id=v.id;
    v_owned_hundredths:=v_owned_hundredths+coalesce((
      SELECT sum(a.amount_hundredths) FROM tnm_private.class_payout_allocations a
      JOIN tnm_private.class_payout_credit_sources(v.owner_user_id) e ON e.request_id=a.request_id
      WHERE a.payout_id=v.id AND a.amount_hundredths<=e.amount_hundredths
    ),0);
    IF v_owned_hundredths IS DISTINCT FROM v.amount_minor::numeric*100 THEN
      RAISE EXCEPTION 'Unattributed payout blocked' USING ERRCODE='TF007';
    END IF;
  END IF;
  RETURN tnm_private.wallet_sandbox_legacy_event(p_id,p_event,p_hash,p_outcome,p_amount,p_currency);
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.class_settlement_earnings_summary(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_income numeric; v_compensation numeric; v_pending numeric; v_paid numeric;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active') THEN
    RAISE EXCEPTION 'Tutor required' USING ERRCODE='TF002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.tutor_user_id=p_actor
      AND s.tutor_income_hundredths+s.learner_absence_hundredths>0 AND NOT EXISTS (
        SELECT 1 FROM tnm_private.class_payout_credit_sources(p_actor) c WHERE c.request_id=s.request_id
      )
  ) THEN RAISE EXCEPTION 'Class earnings require reconciliation' USING ERRCODE='TF006'; END IF;
  SELECT coalesce(sum(tutor_income_hundredths),0),coalesce(sum(learner_absence_hundredths),0)
    INTO v_income,v_compensation FROM tnm_private.class_financial_settlements WHERE tutor_user_id=p_actor;
  SELECT coalesce(sum(a.amount_hundredths) FILTER (WHERE o.status='pending'),0),
    coalesce(sum(a.amount_hundredths) FILTER (WHERE o.status='paid'),0)
  INTO v_pending,v_paid
  FROM tnm_private.class_payout_allocations a
  JOIN tnm_private.class_financial_settlements s ON s.request_id=a.request_id AND s.tutor_user_id=p_actor
  JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.payout_id AND o.owner_user_id=p_actor;
  IF v_pending+v_paid>v_income+v_compensation THEN
    RAISE EXCEPTION 'Class payout attribution requires reconciliation' USING ERRCODE='TF006';
  END IF;
  RETURN jsonb_build_object('currency','VND',
    'settledTeachingIncomeExact',(v_income/100)::numeric(30,2)::text,
    'settledCompensationExact',(v_compensation/100)::numeric(30,2)::text,
    'payoutPendingExact',(v_pending/100)::numeric(30,2)::text,
    'paidExact',(v_paid/100)::numeric(30,2)::text,
    'payoutEligibleExact',((v_income+v_compensation-v_pending-v_paid)/100)::numeric(30,2)::text,
    'payoutStatus','source_attributed','sandbox',true);
END;
$$;

ALTER FUNCTION tnm_private.tutor_earnings(uuid) RENAME TO tutor_earnings_legacy;
REVOKE ALL ON FUNCTION tnm_private.tutor_earnings_legacy(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE FUNCTION tnm_private.tutor_earnings(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE old_summary jsonb; class_summary jsonb; v_cash numeric; v_attributed numeric;
BEGIN
  old_summary:=tnm_private.tutor_earnings_legacy(p_actor);
  class_summary:=tnm_private.class_settlement_earnings_summary(p_actor);
  SELECT coalesce(sum(balance_exact),0) INTO v_cash FROM public.financial_account_balances
    WHERE owner_user_id=p_actor AND account_type='user_available' AND currency='VND';
  v_attributed:=greatest(0,(old_summary->>'settledEarningsMinor')::numeric
    -(old_summary->>'payoutPendingMinor')::numeric-(old_summary->>'paidEarningsMinor')::numeric)
    +(class_summary->>'payoutEligibleExact')::numeric;
  RETURN old_summary || jsonb_build_object(
    'settledEarningsMinor',trunc((old_summary->>'settledEarningsMinor')::numeric
      +(class_summary->>'settledTeachingIncomeExact')::numeric)::text,
    'payoutPendingMinor',trunc((old_summary->>'payoutPendingMinor')::numeric+(class_summary->>'payoutPendingExact')::numeric)::text,
    'paidEarningsMinor',trunc((old_summary->>'paidEarningsMinor')::numeric+(class_summary->>'paidExact')::numeric)::text,
    'withdrawableEarningsMinor',trunc(greatest(0,least(v_cash,v_attributed)))::text,
    'unattributedBalanceMinor',trunc(greatest(0,v_cash-v_attributed))::text,
    'classSettlements',class_summary);
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.tutor_earnings(uuid) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_earnings(uuid) TO tnm_backend;

REVOKE ALL ON FUNCTION tnm_private.class_payout_credit_sources(uuid),
  tnm_private.reserve_payout_earning_sources(uuid,uuid),
  tnm_private.wallet_sandbox_before_tuition_command(uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
