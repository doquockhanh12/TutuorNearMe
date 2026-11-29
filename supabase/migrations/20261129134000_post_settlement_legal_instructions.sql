BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.post_settlement_legal_instructions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES tnm_private.post_settlement_support_cases(id),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id),
  settlement_id uuid REFERENCES public.ledger_transactions(id),
  proposed_by uuid NOT NULL REFERENCES public.users(id),
  proposer_subject uuid NOT NULL,
  operation_id uuid NOT NULL,
  authority text NOT NULL,
  decision_reference text NOT NULL,
  effective_at timestamptz NOT NULL,
  evidence_id uuid NOT NULL REFERENCES tnm_private.post_settlement_support_evidence(id),
  verification_note text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('record_only', 'wallet_transfer')),
  from_role text CHECK (from_role IN ('learner', 'tutor')),
  debit_account_id uuid REFERENCES public.financial_accounts(id),
  credit_account_id uuid REFERENCES public.financial_accounts(id),
  amount_minor bigint CHECK (amount_minor > 0),
  proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (proposed_by, operation_id),
  CHECK ((kind = 'record_only' AND from_role IS NULL AND debit_account_id IS NULL
      AND credit_account_id IS NULL AND amount_minor IS NULL)
    OR (kind = 'wallet_transfer' AND from_role IS NOT NULL AND debit_account_id IS NOT NULL
      AND credit_account_id IS NOT NULL AND debit_account_id <> credit_account_id AND amount_minor IS NOT NULL))
);
CREATE INDEX post_settlement_legal_instruction_case_idx
  ON tnm_private.post_settlement_legal_instructions(case_id, proposed_at, id);

CREATE TABLE tnm_private.post_settlement_legal_reviews (
  instruction_id uuid PRIMARY KEY REFERENCES tnm_private.post_settlement_legal_instructions(id),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id),
  authority_key text NOT NULL,
  decision_key text NOT NULL,
  reviewed_by uuid NOT NULL REFERENCES public.users(id),
  operation_id uuid NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('approved', 'rejected')),
  reason text NOT NULL,
  ledger_transaction_id uuid UNIQUE REFERENCES public.ledger_transactions(id),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (reviewed_by, operation_id),
  CHECK (outcome = 'approved' OR ledger_transaction_id IS NULL)
);
CREATE UNIQUE INDEX post_settlement_legal_approved_reference_idx
  ON tnm_private.post_settlement_legal_reviews(request_id, authority_key, decision_key)
  WHERE outcome = 'approved';

ALTER TABLE tnm_private.post_settlement_legal_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.post_settlement_legal_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.post_settlement_legal_instructions, tnm_private.post_settlement_legal_reviews
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
CREATE TRIGGER post_settlement_legal_instructions_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.post_settlement_legal_instructions FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();
CREATE TRIGGER post_settlement_legal_reviews_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.post_settlement_legal_reviews FOR EACH ROW
  EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

-- Canonical classes have a single anchor. Legacy finality may cover several posted entries.
CREATE FUNCTION tnm_private.post_settlement_legal_anchor(p_request uuid, p_now timestamptz)
RETURNS TABLE (settlement_id uuid) LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT l.id FROM tnm_private.class_financial_settlements s JOIN public.ledger_transactions l ON l.id = s.ledger_transaction_id
  WHERE s.request_id = p_request AND l.status = 'posted' AND l.posted_at <= p_now
    AND l.transaction_type = 'class_settlement' AND l.reference_type = 'class_financial_closeout'
    AND l.reference_id = p_request AND l.idempotency_key = 'class-closeout-v1:' || p_request::text
  UNION ALL
  SELECT NULL::uuid WHERE NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s WHERE s.request_id = p_request)
    AND tnm_private.auth_v5_legacy_class_posted(p_request, p_now);
$$;

CREATE FUNCTION tnm_private.post_settlement_legal_proposal_receipt(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id',p.id,'caseId',p.case_id,'requestId',p.request_id,'status','proposed',
    'authority',p.authority,'decisionReference',p.decision_reference,'effectiveAt',p.effective_at,
    'kind',p.kind,'fromRole',p.from_role,'amountMinor',p.amount_minor::text,'proposedAt',p.proposed_at)
  FROM tnm_private.post_settlement_legal_instructions p WHERE p.id = p_id;
$$;

CREATE FUNCTION tnm_private.post_settlement_legal_review_receipt(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('instructionId',r.instruction_id,'status',r.outcome,
    'ledgerTransactionId',r.ledger_transaction_id,'reviewedAt',r.reviewed_at)
  FROM tnm_private.post_settlement_legal_reviews r WHERE r.instruction_id = p_id;
$$;

CREATE FUNCTION tnm_private.post_settlement_legal_propose(
  p_actor uuid, p_session uuid, p_case uuid, p_operation uuid, p_authority text, p_reference text,
  p_effective timestamptz, p_evidence uuid, p_note text, p_kind text, p_from_role text, p_amount bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_case tnm_private.post_settlement_support_cases;
  v_proposal tnm_private.post_settlement_legal_instructions;
  v_subject uuid;
  v_anchor uuid;
  v_learner uuid;
  v_tutor uuid;
  v_debit uuid;
  v_credit uuid;
BEGIN
  IF tnm_private.post_settlement_support_actor(p_actor,p_session) <> 'admin' THEN
    RAISE EXCEPTION 'Legal instruction access denied' USING ERRCODE = 'TF002';
  END IF;
  IF p_operation IS NULL OR p_authority IS NULL OR char_length(trim(p_authority)) NOT BETWEEN 1 AND 200
    OR p_authority !~ '[^[:space:]]'
    OR p_reference IS NULL OR char_length(trim(p_reference)) NOT BETWEEN 1 AND 200
    OR p_reference !~ '[^[:space:]]'
    OR p_effective IS NULL OR NOT isfinite(p_effective) OR p_effective > clock_timestamp()
    OR p_evidence IS NULL OR p_note IS NULL OR char_length(trim(p_note)) NOT BETWEEN 10 AND 2000
    OR p_kind IS NULL OR p_kind NOT IN ('record_only','wallet_transfer')
    OR (p_kind = 'record_only' AND (p_from_role IS NOT NULL OR p_amount IS NOT NULL))
    OR (p_kind = 'wallet_transfer' AND (p_from_role IS NULL OR p_from_role NOT IN ('learner','tutor')
        OR p_amount IS NULL OR p_amount <= 0)) THEN
    RAISE EXCEPTION 'Invalid legal instruction' USING ERRCODE = 'TF001';
  END IF;
  SELECT * INTO v_case FROM tnm_private.post_settlement_support_cases WHERE id = p_case;
  IF NOT FOUND THEN RAISE EXCEPTION 'Support case not found' USING ERRCODE = 'TF003'; END IF;
  SELECT s.auth_user_id INTO STRICT v_subject FROM tnm_private.auth_v5_session_lookup(p_session) s WHERE s.account_id = p_actor;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-propose:' || p_actor || ':' || p_operation,0));
  SELECT * INTO v_proposal FROM tnm_private.post_settlement_legal_instructions
    WHERE proposed_by = p_actor AND operation_id = p_operation;
  IF FOUND THEN
    IF ROW(v_proposal.proposer_subject,v_proposal.case_id,v_proposal.authority,v_proposal.decision_reference,v_proposal.effective_at,
        v_proposal.evidence_id,v_proposal.verification_note,v_proposal.kind,v_proposal.from_role,v_proposal.amount_minor)
      IS DISTINCT FROM ROW(v_subject,p_case,trim(p_authority),trim(p_reference),p_effective,p_evidence,trim(p_note),p_kind,p_from_role,p_amount) THEN
      RAISE EXCEPTION 'Operation differs from original legal instruction' USING ERRCODE = 'TF005';
    END IF;
    RETURN tnm_private.post_settlement_legal_proposal_receipt(v_proposal.id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.post_settlement_support_evidence e WHERE e.id = p_evidence AND e.case_id = p_case) THEN
    RAISE EXCEPTION 'Instruction requires evidence from this case' USING ERRCODE = 'TF001';
  END IF;
  SELECT r.learner_id,t.user_id INTO v_learner,v_tutor FROM public.tutoring_requests r
    JOIN public.tutor_profiles t ON t.id = r.tutor_id WHERE r.id = v_case.request_id FOR UPDATE OF r;
  SELECT a.settlement_id INTO v_anchor FROM tnm_private.post_settlement_legal_anchor(v_case.request_id,clock_timestamp()) a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class has no posted settlement' USING ERRCODE = 'TF004'; END IF;
  IF v_learner IS NULL OR v_tutor IS NULL OR v_case.owner_user_id NOT IN (v_learner,v_tutor) THEN
    RAISE EXCEPTION 'Class participant identity changed' USING ERRCODE = 'TL001';
  END IF;
  IF p_kind = 'wallet_transfer' THEN
    SELECT id INTO v_debit FROM public.financial_accounts WHERE account_type = 'user_available' AND currency = 'VND'
      AND status = 'active' AND owner_user_id = CASE p_from_role WHEN 'learner' THEN v_learner ELSE v_tutor END;
    SELECT id INTO v_credit FROM public.financial_accounts WHERE account_type = 'user_available' AND currency = 'VND'
      AND status = 'active' AND owner_user_id = CASE p_from_role WHEN 'learner' THEN v_tutor ELSE v_learner END;
    IF v_debit IS NULL OR v_credit IS NULL OR v_debit = v_credit THEN
      RAISE EXCEPTION 'Participant wallet not available' USING ERRCODE = 'TL001';
    END IF;
  END IF;

  INSERT INTO tnm_private.post_settlement_legal_instructions (case_id,request_id,settlement_id,proposed_by,proposer_subject,
    operation_id,authority,decision_reference,effective_at,evidence_id,verification_note,kind,from_role,debit_account_id,credit_account_id,amount_minor)
  VALUES(p_case,v_case.request_id,v_anchor,p_actor,v_subject,p_operation,trim(p_authority),trim(p_reference),p_effective,
    p_evidence,trim(p_note),p_kind,p_from_role,v_debit,v_credit,p_amount) RETURNING * INTO v_proposal;
  RETURN tnm_private.post_settlement_legal_proposal_receipt(v_proposal.id);
END $$;

CREATE FUNCTION tnm_private.post_settlement_legal_review(
  p_actor uuid, p_session uuid, p_case uuid, p_instruction uuid, p_operation uuid, p_decision text, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_proposal tnm_private.post_settlement_legal_instructions;
  v_review tnm_private.post_settlement_legal_reviews;
  v_owner uuid;
  v_subject uuid;
  v_anchor uuid;
  v_learner uuid;
  v_tutor uuid;
  v_tx uuid;
  v_outcome text;
  v_authority_key text;
  v_decision_key text;
  v_balance numeric;
BEGIN
  IF tnm_private.post_settlement_support_actor(p_actor,p_session) <> 'admin' THEN
    RAISE EXCEPTION 'Legal instruction access denied' USING ERRCODE = 'TF002';
  END IF;
  IF p_operation IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approve','reject')
    OR p_reason IS NULL OR char_length(trim(p_reason)) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'Invalid legal instruction review' USING ERRCODE = 'TF001';
  END IF;
  SELECT * INTO v_proposal FROM tnm_private.post_settlement_legal_instructions WHERE id = p_instruction AND case_id = p_case;
  IF NOT FOUND THEN RAISE EXCEPTION 'Legal instruction not found' USING ERRCODE = 'TF003'; END IF;
  SELECT s.auth_user_id INTO STRICT v_subject FROM tnm_private.auth_v5_session_lookup(p_session) s WHERE s.account_id = p_actor;
  IF v_proposal.proposed_by = p_actor OR v_proposal.proposer_subject = v_subject THEN
    RAISE EXCEPTION 'Independent legal reviewer required' USING ERRCODE = 'TF002';
  END IF;
  v_outcome := CASE p_decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END;
  PERFORM pg_advisory_xact_lock(hashtextextended('legal-review:' || p_actor || ':' || p_operation,0));
  -- The request lock also serializes conflicting instructions filed under different support cases.
  SELECT r.learner_id,t.user_id INTO v_learner,v_tutor FROM public.tutoring_requests r
    JOIN public.tutor_profiles t ON t.id = r.tutor_id WHERE r.id = v_proposal.request_id FOR UPDATE OF r;
  SELECT * INTO v_review FROM tnm_private.post_settlement_legal_reviews WHERE reviewed_by = p_actor AND operation_id = p_operation;
  IF FOUND THEN
    IF ROW(v_review.instruction_id,v_review.outcome,v_review.reason) IS DISTINCT FROM ROW(p_instruction,v_outcome,trim(p_reason)) THEN
      RAISE EXCEPTION 'Operation differs from original legal review' USING ERRCODE = 'TF005';
    END IF;
    RETURN tnm_private.post_settlement_legal_review_receipt(v_proposal.id);
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.post_settlement_legal_reviews WHERE instruction_id = p_instruction) THEN
    RAISE EXCEPTION 'Legal instruction already reviewed' USING ERRCODE = 'TL001';
  END IF;
  v_authority_key := lower(btrim(regexp_replace(v_proposal.authority,'[[:space:]]+',' ','g')));
  v_decision_key := lower(btrim(regexp_replace(v_proposal.decision_reference,'[[:space:]]+',' ','g')));
  IF v_outcome = 'approved' THEN
    SELECT owner_user_id INTO v_owner FROM tnm_private.post_settlement_support_cases WHERE id = p_case;
    IF v_learner IS NULL OR v_tutor IS NULL OR v_owner IS NULL OR v_owner NOT IN (v_learner,v_tutor) THEN
      RAISE EXCEPTION 'Class participant identity changed' USING ERRCODE = 'TL001';
    END IF;
    SELECT a.settlement_id INTO v_anchor FROM tnm_private.post_settlement_legal_anchor(v_proposal.request_id,clock_timestamp()) a;
    IF NOT FOUND OR v_anchor IS DISTINCT FROM v_proposal.settlement_id THEN
      RAISE EXCEPTION 'Class settlement anchor changed' USING ERRCODE = 'TL001';
    END IF;
    IF EXISTS (SELECT 1 FROM tnm_private.post_settlement_legal_reviews
      WHERE request_id = v_proposal.request_id AND authority_key = v_authority_key AND decision_key = v_decision_key AND outcome = 'approved') THEN
      RAISE EXCEPTION 'Legal decision already applied to class' USING ERRCODE = 'TL001';
    END IF;
    IF v_proposal.kind = 'wallet_transfer' THEN
      PERFORM 1 FROM public.financial_accounts WHERE id IN (v_proposal.debit_account_id,v_proposal.credit_account_id) ORDER BY id FOR UPDATE;
      IF NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_proposal.debit_account_id
        AND account_type = 'user_available' AND status = 'active' AND currency = 'VND'
        AND owner_user_id = CASE v_proposal.from_role WHEN 'learner' THEN v_learner ELSE v_tutor END)
        OR NOT EXISTS (SELECT 1 FROM public.financial_accounts WHERE id = v_proposal.credit_account_id
        AND account_type = 'user_available' AND status = 'active' AND currency = 'VND'
        AND owner_user_id = CASE v_proposal.from_role WHEN 'learner' THEN v_tutor ELSE v_learner END) THEN
        RAISE EXCEPTION 'Participant wallet changed' USING ERRCODE = 'TL001';
      END IF;
      SELECT coalesce(sum(e.amount_exact),0) INTO v_balance FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id = e.transaction_id
        WHERE e.financial_account_id = v_proposal.debit_account_id AND t.status = 'posted';
      IF v_balance < v_proposal.amount_minor THEN
        RAISE EXCEPTION 'Insufficient available balance for approved instruction' USING ERRCODE = 'TL002';
      END IF;
      INSERT INTO public.ledger_transactions (transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
      VALUES ('manual_adjustment','VND','post_settlement_legal_instruction',v_proposal.id,'post-settlement-legal-v1:' || v_proposal.id,
        'Approved supplementary accounting',jsonb_build_object('reason',trim(p_reason),'approved_by',p_actor,
          'proposed_by',v_proposal.proposed_by,'requestId',v_proposal.request_id,'settlementTransactionId',v_anchor,
          'supportCaseId',p_case,'legalInstructionId',v_proposal.id)) RETURNING id INTO v_tx;
      INSERT INTO public.ledger_entries (transaction_id,financial_account_id,amount_minor) VALUES
        (v_tx,v_proposal.debit_account_id,-v_proposal.amount_minor),(v_tx,v_proposal.credit_account_id,v_proposal.amount_minor);
      UPDATE public.ledger_transactions SET status = 'posted',posted_at = clock_timestamp() WHERE id = v_tx;
    END IF;
  END IF;
  INSERT INTO tnm_private.post_settlement_legal_reviews (instruction_id,request_id,authority_key,decision_key,reviewed_by,
    operation_id,outcome,reason,ledger_transaction_id)
  VALUES (p_instruction,v_proposal.request_id,v_authority_key,v_decision_key,p_actor,p_operation,v_outcome,trim(p_reason),v_tx);
  RETURN tnm_private.post_settlement_legal_review_receipt(v_proposal.id);
END $$;

CREATE FUNCTION tnm_private.post_settlement_legal_read(p_actor uuid,p_session uuid,p_case uuid)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text;
BEGIN
  v_role := tnm_private.post_settlement_support_actor(p_actor,p_session);
  IF NOT EXISTS (SELECT 1 FROM tnm_private.post_settlement_support_cases c
    WHERE c.id = p_case AND (v_role = 'admin' OR c.owner_user_id = p_actor)) THEN
    RAISE EXCEPTION 'Support case not found' USING ERRCODE = 'TF003';
  END IF;
  RETURN QUERY SELECT tnm_private.post_settlement_legal_proposal_receipt(p.id)
    || jsonb_build_object('status',coalesce(r.outcome,'proposed'),'ledgerTransactionId',r.ledger_transaction_id,'reviewedAt',r.reviewed_at)
    || CASE WHEN v_role = 'admin' THEN jsonb_build_object('verificationNote',p.verification_note,'evidenceId',p.evidence_id,
        'proposedBy',p.proposed_by,'reviewedBy',r.reviewed_by,'reviewReason',r.reason) ELSE '{}'::jsonb END
  FROM tnm_private.post_settlement_legal_instructions p LEFT JOIN tnm_private.post_settlement_legal_reviews r ON r.instruction_id=p.id
  WHERE p.case_id=p_case AND (v_role='admin' OR r.outcome='approved') ORDER BY p.proposed_at,p.id;
END $$;

REVOKE ALL ON FUNCTION tnm_private.post_settlement_legal_anchor(uuid,timestamptz),
  tnm_private.post_settlement_legal_proposal_receipt(uuid),tnm_private.post_settlement_legal_review_receipt(uuid),
  tnm_private.post_settlement_legal_propose(uuid,uuid,uuid,uuid,text,text,timestamptz,uuid,text,text,text,bigint),
  tnm_private.post_settlement_legal_review(uuid,uuid,uuid,uuid,uuid,text,text),
  tnm_private.post_settlement_legal_read(uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.post_settlement_legal_propose(uuid,uuid,uuid,uuid,text,text,timestamptz,uuid,text,text,text,bigint),
  tnm_private.post_settlement_legal_review(uuid,uuid,uuid,uuid,uuid,text,text),
  tnm_private.post_settlement_legal_read(uuid,uuid,uuid) TO tnm_backend;

COMMIT;
