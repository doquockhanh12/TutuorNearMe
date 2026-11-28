BEGIN;
SET LOCAL lock_timeout = '5s';

-- Extend only the dedicated, private class posting kind. Existing transaction
-- types and every existing ledger guard retain their previous checks.
DO $migration$
DECLARE old_check text; definition text; marker text :=
  'and (new.currency <> ''VND'' or new.transaction_type not in (''wallet_remainder_donation'')) then';
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO STRICT old_check FROM pg_constraint
    WHERE conrelid = 'public.ledger_transactions'::regclass AND conname = 'ledger_transactions_transaction_type_check';
  ALTER TABLE public.ledger_transactions DROP CONSTRAINT ledger_transactions_transaction_type_check;
  EXECUTE format('ALTER TABLE public.ledger_transactions ADD CONSTRAINT ledger_transactions_transaction_type_check CHECK ((%s) OR transaction_type = %L)', old_check, 'class_settlement');
  SELECT pg_get_functiondef('public.guard_ledger_transaction_posting()'::regprocedure) INTO definition;
  IF (length(definition) - length(replace(definition, marker, ''))) / length(marker) <> 1 THEN
    RAISE EXCEPTION 'Unexpected exact ledger guard definition';
  END IF;
  definition := replace(definition, marker,
    'and (new.currency <> ''VND'' or (new.transaction_type <> ''wallet_remainder_donation'' and not (new.transaction_type = ''class_settlement'' and new.reference_type = ''class_financial_closeout'' and new.reference_id is not null and new.metadata @> ''{"namespace":"class-closeout-v1","sandbox":true}''::jsonb))) then');
  EXECUTE definition;
END $migration$;

CREATE FUNCTION tnm_private.guard_class_settlement_ledger_reference()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.transaction_type = 'class_settlement' AND (
    NEW.currency <> 'VND' OR NEW.reference_type IS DISTINCT FROM 'class_financial_closeout'
    OR NEW.reference_id IS NULL OR NEW.idempotency_key IS DISTINCT FROM 'class-closeout-v1:' || NEW.reference_id::text
    OR NEW.metadata IS DISTINCT FROM '{"namespace":"class-closeout-v1","sandbox":true}'::jsonb
    OR NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c WHERE c.request_id = NEW.reference_id)
  ) THEN RAISE EXCEPTION 'Invalid class settlement reference'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_class_settlement_ledger_reference BEFORE INSERT OR UPDATE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_settlement_ledger_reference();
REVOKE ALL ON FUNCTION tnm_private.guard_class_settlement_ledger_reference()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE TABLE tnm_private.class_financial_settlements (
  request_id uuid PRIMARY KEY REFERENCES tnm_private.class_financial_closeouts(request_id) ON DELETE RESTRICT,
  ledger_transaction_id uuid NOT NULL UNIQUE REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  tutor_financial_account_id uuid REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  gross_hundredths numeric(30,0) NOT NULL CHECK (gross_hundredths>=0),
  tutor_absence_hundredths numeric(30,0) NOT NULL CHECK (tutor_absence_hundredths>=0),
  learner_absence_hundredths numeric(30,0) NOT NULL CHECK (learner_absence_hundredths>=0),
  platform_fee_hundredths numeric(30,0) NOT NULL CHECK (platform_fee_hundredths>=0),
  tutor_income_hundredths numeric(30,0) NOT NULL CHECK (tutor_income_hundredths>=0),
  learner_refund_hundredths numeric(30,0) NOT NULL CHECK (learner_refund_hundredths>=0),
  CHECK (tutor_income_hundredths+learner_absence_hundredths=0 OR tutor_financial_account_id IS NOT NULL),
  settled_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.class_financial_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_financial_settlements
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
CREATE TRIGGER class_financial_settlement_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.class_financial_settlements FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

-- Resolved teaching and source-verified absence only. Unsupported legal and
-- unilateral termination and other appeal kinds remain held.
-- This private function is not granted to the runtime or wired to a worker.
CREATE FUNCTION tnm_private.class_settlement_post_clean(p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  f tnm_private.request_tuition_reservations;
  v_closed timestamptz;
  v_fee_bps integer;
  v_escrow uuid;
  v_tutor_account uuid;
  v_learner_account uuid;
  v_platform uuid;
  v_tutor_user uuid;
  v_fee numeric;
  v_income numeric;
  v_gross numeric;
  v_refund numeric;
  v_tutor_count integer;
  v_learner_count integer;
  v_tutor_half_units integer;
  v_learner_half_units integer;
  v_learner_absence_base numeric;
  v_tutor_penalty numeric;
  v_learner_penalty numeric;
  v_tx uuid;
  v_updated integer;
BEGIN
  IF p_request IS NULL THEN RETURN NULL; END IF;
  r := tnm_private.request_tuition_lock(p_request, false);
  SELECT ledger_transaction_id INTO v_tx FROM tnm_private.class_financial_settlements WHERE request_id = p_request;
  IF FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions x WHERE x.id = v_tx AND x.status = 'posted'
      AND x.transaction_type = 'class_settlement' AND x.reference_type = 'class_financial_closeout'
      AND x.reference_id = p_request AND x.idempotency_key = 'class-closeout-v1:' || p_request::text) THEN
      RAISE EXCEPTION 'Class settlement requires reconciliation' USING ERRCODE = 'TF006';
    END IF;
    RETURN v_tx;
  END IF;
  SELECT closed_at INTO v_closed FROM tnm_private.class_financial_closeouts WHERE request_id = p_request;
  IF NOT FOUND OR clock_timestamp() <= v_closed + interval '24 hours' THEN RETURN NULL; END IF;
  SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id = p_request FOR UPDATE;
  IF NOT FOUND OR r.status <> 'accepted' OR f.status <> 'bound' OR f.session_count <= 0
    OR NOT coalesce(tnm_private.canonical_bound_funding_valid(p_request), false)
    OR coalesce(tnm_private.lesson_settlement_has_appeal_hold(p_request, NULL), true)
    OR NOT coalesce(tnm_private.class_material_obligations_ready(p_request, clock_timestamp()), false)
    OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases c
      LEFT JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
      WHERE c.request_id=p_request AND NOT coalesce(
        (c.issue_kind='teaching_outcome' AND c.finalized_at IS NOT NULL)
        OR (c.issue_kind='absence' AND c.finalized_at IS NOT NULL AND l.id IS NOT NULL
          AND c.subject_id=l.id AND c.responsible_role IN ('learner','tutor')
          AND c.responsible_account_id=CASE WHEN c.responsible_role='learner' THEN r.learner_id ELSE f.tutor_user_id END
          AND (SELECT count(*) FROM tnm_private.class_absence_appeal_verdict(l.id,c.responsible_role,c.responsible_account_id) v
            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified_absence','not_verified','force_majeure'))=1)
        OR (c.issue_kind='attendance' AND c.finalized_at IS NOT NULL AND l.id IS NOT NULL
          AND c.responsible_role='tutor' AND c.responsible_account_id=f.tutor_user_id
          AND (SELECT count(*) FROM tnm_private.class_attendance_appeal_verdict(c.subject_id,c.id) v
            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified','rejected'))=1),false))
    OR EXISTS (SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id = p_request
      AND ((k.effective_at IS NULL AND clock_timestamp() < k.voluntary_cutoff)
        OR (k.effective_at IS NOT NULL AND (k.agreed IS DISTINCT FROM true OR NOT EXISTS (
          SELECT 1 FROM public.lessons l WHERE l.request_id=p_request
            AND tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id))))))
    OR (SELECT count(*) FROM public.lessons WHERE request_id = p_request) <> f.session_count
    OR (SELECT count(*) FROM tnm_private.request_tuition_allocations WHERE request_id = p_request) <> f.session_count
    OR (SELECT count(*) FROM tnm_private.class_absence_liability_rows(p_request)) <> 2 * f.session_count
    OR EXISTS (SELECT 1 FROM tnm_private.class_absence_liability_rows(p_request) a
      WHERE NOT coalesce((a.state='clear' AND a.weight_half_units=0) OR
        (a.state='verified' AND a.weight_half_units IN (1,2)),false))
    OR EXISTS (SELECT 1 FROM public.lessons l CROSS JOIN (VALUES ('learner'), ('tutor')) p(actor_role)
      WHERE l.request_id = p_request AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(p_request) a
        WHERE a.lesson_id = l.id AND a.actor_role = p.actor_role AND
          ((a.state='clear' AND a.weight_half_units=0) OR (a.state='verified' AND a.weight_half_units IN (1,2)))) <> 1)
    OR EXISTS (SELECT 1 FROM public.lessons l JOIN tnm_private.class_absence_liability_rows(p_request) a ON a.lesson_id=l.id
      WHERE l.request_id=p_request AND a.state='verified' AND
        ((tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed'
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id))
          OR tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id)))
    OR EXISTS (SELECT 1 FROM public.lessons l
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.lesson_id = l.id AND a.request_id = p_request
      LEFT JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
      WHERE l.request_id = p_request AND (a.lesson_id IS NULL OR a.amount_minor <> f.fee_per_session_minor
        OR o.status IS DISTINCT FROM 'held' OR o.final_transaction_id IS NOT NULL
        OR (coalesce(tnm_private.lesson_adjudicated_teaching_outcome(l.id),'') NOT IN ('completed','not_completed')
          AND NOT tnm_private.class_absence_cancelled_lesson(l.id)
          AND NOT tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id))
        OR (tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id)
          AND tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed'))) THEN
    RETURN NULL;
  END IF;
  SELECT platform_fee_bps INTO v_fee_bps FROM tnm_private.class_fee_snapshots WHERE request_id = p_request;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT user_id INTO v_tutor_user FROM public.tutor_profiles WHERE id = r.tutor_id;
  SELECT id INTO v_escrow FROM public.financial_accounts WHERE owner_user_id IS NULL
    AND account_type = 'escrow_liability' AND currency = 'VND' AND status = 'active';
  SELECT id INTO v_tutor_account FROM public.financial_accounts WHERE owner_user_id = v_tutor_user
    AND account_type = 'user_available' AND currency = 'VND' AND status = 'active';
  SELECT id INTO v_learner_account FROM public.financial_accounts WHERE owner_user_id = r.learner_id
    AND account_type = 'user_available' AND currency = 'VND' AND status = 'active';
  SELECT id INTO v_platform FROM public.financial_accounts WHERE owner_user_id IS NULL
    AND account_type = 'platform_revenue' AND currency = 'VND' AND status = 'active';
  SELECT coalesce(sum(a.amount_minor) FILTER (WHERE tnm_private.lesson_adjudicated_teaching_outcome(l.id) = 'completed'
    AND NOT tnm_private.class_absence_cancelled_lesson(l.id)
    AND NOT tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id)),0) * 100
    INTO v_gross FROM public.lessons l JOIN tnm_private.request_tuition_allocations a ON a.lesson_id = l.id AND a.request_id = p_request
    WHERE l.request_id = p_request;
  v_refund := f.amount_minor::numeric * 100 - v_gross;
  IF v_gross < 0 OR v_refund < 0 THEN RAISE EXCEPTION 'Class allocation reconciliation required' USING ERRCODE = 'TF006'; END IF;
  SELECT count(*) FILTER (WHERE actor_role='tutor' AND state='verified')::integer,
    count(*) FILTER (WHERE actor_role='learner' AND state='verified')::integer,
    coalesce(sum(weight_half_units) FILTER (WHERE actor_role='tutor' AND state='verified'),0)::integer,
    coalesce(sum(weight_half_units) FILTER (WHERE actor_role='learner' AND state='verified'),0)::integer
    INTO v_tutor_count,v_learner_count,v_tutor_half_units,v_learner_half_units
    FROM tnm_private.class_absence_liability_rows(p_request);
  SELECT coalesce(sum(a.amount_minor),0)*100 INTO v_learner_absence_base
    FROM tnm_private.request_tuition_allocations a
    JOIN tnm_private.class_absence_liability_rows(p_request) v ON v.lesson_id=a.lesson_id
      AND v.actor_role='learner' AND v.state='verified'
    WHERE a.request_id=p_request;
  v_tutor_penalty := CASE WHEN v_tutor_count<3 THEN 0 ELSE
    round(v_gross * CASE WHEN v_tutor_count>=5 THEN 50 ELSE 10 END * v_tutor_half_units / (200 * v_tutor_count)) END;
  v_learner_penalty := CASE WHEN v_learner_count<3 THEN 0 ELSE
    round(v_learner_absence_base * CASE WHEN v_learner_count>=5 THEN 50 ELSE 10 END * v_learner_half_units / (200 * v_learner_count)) END;
  IF v_tutor_penalty>v_gross OR v_learner_penalty>v_refund THEN
    RAISE EXCEPTION 'Class penalty reconciliation required' USING ERRCODE='TF006'; END IF;
  v_fee := round((v_gross-v_tutor_penalty) * v_fee_bps / 10000);
  v_income := v_gross-v_tutor_penalty-v_fee;
  v_refund := v_refund-v_learner_penalty;
  IF v_income<0 OR v_refund<0 OR v_fee<0 OR
    v_income+v_refund+v_fee+v_tutor_penalty+v_learner_penalty<>f.amount_minor::numeric*100 THEN
    RAISE EXCEPTION 'Class settlement reconciliation required' USING ERRCODE='TF006'; END IF;
  IF v_escrow IS NULL OR ((v_income > 0 OR v_learner_penalty>0) AND v_tutor_account IS NULL)
    OR ((v_refund > 0 OR v_tutor_penalty>0) AND v_learner_account IS NULL)
    OR (v_fee > 0 AND v_platform IS NULL) THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.financial_accounts WHERE id IN (v_escrow, v_tutor_account, v_learner_account, v_platform) ORDER BY id FOR UPDATE;
  -- Re-read authoritative attributes after all locks: an account may have been
  -- frozen, reassigned or closed while this transaction waited on a lock.
  IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_escrow AND owner_user_id IS NULL
      AND account_type = 'escrow_liability' AND currency = 'VND' AND status = 'active')
    OR ((v_income > 0 OR v_learner_penalty>0) AND NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_tutor_account AND owner_user_id = v_tutor_user
      AND account_type = 'user_available' AND currency = 'VND' AND status = 'active'))
    OR ((v_refund > 0 OR v_tutor_penalty>0) AND NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_learner_account AND owner_user_id = r.learner_id
      AND account_type = 'user_available' AND currency = 'VND' AND status = 'active'))
    OR (v_fee > 0 AND NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_platform AND owner_user_id IS NULL
      AND account_type = 'platform_revenue' AND currency = 'VND' AND status = 'active')) THEN RETURN NULL; END IF;
  INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
    VALUES ('class_settlement','VND','class_financial_closeout',p_request,'class-closeout-v1:' || p_request::text,
      'TEST MONEY - NO REAL VALUE',jsonb_build_object('namespace','class-closeout-v1','sandbox',true)) RETURNING id INTO v_tx;
  INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
    VALUES (v_tx,v_escrow,-f.amount_minor,0);
  IF v_income > 0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_tutor_account,trunc(v_income / 100)::bigint,mod(v_income,100)::smallint);
  END IF;
  IF v_fee > 0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_platform,trunc(v_fee / 100)::bigint,mod(v_fee,100)::smallint);
  END IF;
  IF v_refund > 0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_learner_account,trunc(v_refund / 100)::bigint,mod(v_refund,100)::smallint);
  END IF;
  IF v_learner_penalty > 0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_tutor_account,trunc(v_learner_penalty / 100)::bigint,mod(v_learner_penalty,100)::smallint);
  END IF;
  IF v_tutor_penalty > 0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_learner_account,trunc(v_tutor_penalty / 100)::bigint,mod(v_tutor_penalty,100)::smallint);
  END IF;
  UPDATE public.ledger_transactions SET status = 'posted', posted_at = clock_timestamp() WHERE id = v_tx;
  UPDATE tnm_private.wallet_sandbox_operations o SET status = CASE WHEN tnm_private.lesson_adjudicated_teaching_outcome(a.lesson_id) = 'completed'
      AND NOT tnm_private.class_absence_cancelled_lesson(a.lesson_id)
      AND NOT tnm_private.class_agreed_termination_cancelled_lesson(p_request,a.lesson_id) THEN 'settled' ELSE 'refunded' END,
    final_transaction_id = v_tx, updated_at = clock_timestamp()
    FROM tnm_private.request_tuition_allocations a WHERE a.request_id = p_request AND a.escrow_id = o.id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> f.session_count THEN RAISE EXCEPTION 'Class allocation reconciliation required' USING ERRCODE = 'TF006'; END IF;
  INSERT INTO tnm_private.class_financial_settlements(request_id,ledger_transaction_id,tutor_user_id,tutor_financial_account_id,gross_hundredths,
    tutor_absence_hundredths,learner_absence_hundredths,platform_fee_hundredths,tutor_income_hundredths,learner_refund_hundredths)
    VALUES (p_request,v_tx,v_tutor_user,v_tutor_account,v_gross,v_tutor_penalty,v_learner_penalty,v_fee,v_income,v_refund);
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES (NULL,'class.financial_settlement','tutoring_requests',p_request,
      jsonb_build_object('ledgerTransactionId',v_tx,'namespace','class-closeout-v1','sandbox',true));
  RETURN v_tx;
END $$;
REVOKE ALL ON FUNCTION tnm_private.class_settlement_post_clean(uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
COMMIT;
