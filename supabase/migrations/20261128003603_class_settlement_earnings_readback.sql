BEGIN;
SET LOCAL lock_timeout = '5s';

-- Read only, owner scoped. These class credits are not silently converted into
-- legacy per-Lesson integer lots; the existing payout gate remains unchanged.
CREATE FUNCTION tnm_private.class_settlement_earnings_summary(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_income numeric; v_compensation numeric;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active') THEN
    RAISE EXCEPTION 'Tutor required' USING ERRCODE='TF002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM tnm_private.class_financial_settlements s
    LEFT JOIN public.ledger_transactions x ON x.id=s.ledger_transaction_id
    WHERE s.tutor_user_id=p_actor AND (
      x.id IS NULL OR x.status IS DISTINCT FROM 'posted' OR x.transaction_type IS DISTINCT FROM 'class_settlement'
      OR x.reference_type IS DISTINCT FROM 'class_financial_closeout' OR x.reference_id IS DISTINCT FROM s.request_id
      OR (s.tutor_income_hundredths+s.learner_absence_hundredths) IS DISTINCT FROM
        coalesce((SELECT sum(e.amount_exact)*100 FROM public.ledger_entries e
          WHERE e.transaction_id=s.ledger_transaction_id AND e.financial_account_id=s.tutor_financial_account_id),0)
    )
  ) THEN RAISE EXCEPTION 'Class earnings require reconciliation' USING ERRCODE='TF006'; END IF;
  SELECT coalesce(sum(tutor_income_hundredths),0),coalesce(sum(learner_absence_hundredths),0)
    INTO v_income,v_compensation FROM tnm_private.class_financial_settlements WHERE tutor_user_id=p_actor;
  RETURN jsonb_build_object('currency','VND',
    'settledTeachingIncomeExact',(v_income/100)::numeric(30,2)::text,
    'settledCompensationExact',(v_compensation/100)::numeric(30,2)::text,
    'payoutEligibleExact','0.00','payoutStatus','pending_source_attribution','sandbox',true);
END $$;
REVOKE ALL ON FUNCTION tnm_private.class_settlement_earnings_summary(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_settlement_earnings_summary(uuid) TO tnm_backend;
COMMIT;
