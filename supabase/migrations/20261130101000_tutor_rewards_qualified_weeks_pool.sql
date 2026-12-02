CREATE TABLE tnm_private.tutor_rewards_pool_reservations (
  cycle_id uuid PRIMARY KEY,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  pool_id text NOT NULL CHECK (pool_id = 'tutor_of_the_year_reward'),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolution text CHECK (resolution IN ('consumed', 'released')),
  resolved_at timestamptz,
  CHECK ((resolution IS NULL) = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX tutor_rewards_pool_single_open ON tnm_private.tutor_rewards_pool_reservations
  (tutor_user_id, pool_id) WHERE resolution IS NULL;
CREATE INDEX tutor_rewards_pool_owner_history ON tnm_private.tutor_rewards_pool_reservations (tutor_user_id, pool_id);

CREATE TABLE tnm_private.tutor_rewards_period_claims (
  cycle_id uuid NOT NULL REFERENCES tnm_private.tutor_rewards_pool_reservations(cycle_id) ON DELETE RESTRICT,
  rank_history_id uuid NOT NULL REFERENCES tnm_private.tutor_rank_history(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'consumed', 'released')),
  PRIMARY KEY (cycle_id, rank_history_id)
);
CREATE UNIQUE INDEX tutor_rewards_period_exclusive ON tnm_private.tutor_rewards_period_claims
  (rank_history_id) WHERE state IN ('reserved', 'consumed');
CREATE INDEX tutor_rewards_period_lineage ON tnm_private.tutor_rewards_period_claims (rank_history_id);

CREATE TABLE tnm_private.tutor_rewards_course_claims (
  cycle_id uuid NOT NULL,
  rank_history_id uuid NOT NULL,
  request_id uuid NOT NULL REFERENCES tnm_private.class_financial_settlements(request_id) ON DELETE RESTRICT,
  ledger_transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'consumed', 'released')),
  PRIMARY KEY (cycle_id, request_id),
  FOREIGN KEY (cycle_id, rank_history_id) REFERENCES tnm_private.tutor_rewards_period_claims
    (cycle_id, rank_history_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX tutor_rewards_course_exclusive ON tnm_private.tutor_rewards_course_claims
  (request_id) WHERE state IN ('reserved', 'consumed');
CREATE UNIQUE INDEX tutor_rewards_ledger_exclusive ON tnm_private.tutor_rewards_course_claims
  (ledger_transaction_id) WHERE state IN ('reserved', 'consumed');
CREATE INDEX tutor_rewards_course_claim_period ON tnm_private.tutor_rewards_course_claims (cycle_id, rank_history_id);

CREATE TABLE tnm_private.tutor_rewards_course_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_id uuid NOT NULL UNIQUE,
  tutor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES tnm_private.class_financial_settlements(request_id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  state text NOT NULL CHECK (state IN ('hold', 'cleared', 'ineligible')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
  evidence_reference text NOT NULL CHECK (length(btrim(evidence_reference)) BETWEEN 1 AND 250),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX tutor_rewards_course_decision_latest ON tnm_private.tutor_rewards_course_decisions
  (request_id, decided_at DESC, id DESC);
CREATE TRIGGER tutor_rewards_course_decision_immutable BEFORE UPDATE OR DELETE
  ON tnm_private.tutor_rewards_course_decisions FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_proof_immutable();

CREATE FUNCTION tnm_private.tutor_rewards_guard_pool_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Reward reservation history is immutable' USING ERRCODE = '23514'; END IF;
  IF TG_TABLE_NAME = 'tutor_rewards_pool_reservations' THEN
    IF OLD.resolution IS NULL AND NEW.resolution IS NOT NULL
      AND to_jsonb(OLD) - ARRAY['resolution', 'resolved_at'] = to_jsonb(NEW) - ARRAY['resolution', 'resolved_at'] THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.state = 'reserved' AND NEW.state IN ('released', 'consumed')
    AND to_jsonb(OLD) - 'state' = to_jsonb(NEW) - 'state' THEN RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Reward reservation history is immutable' USING ERRCODE = '23514';
END $$;

CREATE TRIGGER tutor_rewards_pool_reservation_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_pool_reservations
  FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_pool_history();
CREATE TRIGGER tutor_rewards_period_claim_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_period_claims
  FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_pool_history();
CREATE TRIGGER tutor_rewards_course_claim_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_rewards_course_claims
  FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_rewards_guard_pool_history();

ALTER TABLE tnm_private.tutor_rewards_pool_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_period_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_course_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_rewards_course_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_rewards_pool_reservations, tnm_private.tutor_rewards_period_claims,
  tnm_private.tutor_rewards_course_claims, tnm_private.tutor_rewards_course_decisions
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.tutor_rewards_lock(p_tutor uuid, p_pool text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_pool IS DISTINCT FROM 'tutor_of_the_year_reward' THEN
    RAISE EXCEPTION 'Unknown Tutor Rewards consumption pool' USING ERRCODE = 'TF004';
  END IF;
  -- Rank writes lock the same account row before reading or appending history.
  PERFORM 1 FROM public.users WHERE id = p_tutor AND role = 'tutor' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor account not found' USING ERRCODE = 'TF003'; END IF;
END $$;

CREATE FUNCTION tnm_private.tutor_rewards_pool_courses(p_tutor uuid, p_course uuid)
RETURNS TABLE (state text, decision_id uuid, decided_at timestamptz)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT d.state, d.id, d.decided_at FROM tnm_private.tutor_rewards_course_decisions d
  WHERE d.tutor_user_id = p_tutor AND d.request_id = p_course
  ORDER BY d.decided_at DESC, d.id DESC LIMIT 1;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_has_unattributed_legacy_entitlement(p_tutor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM tnm_private.tutor_annual_reward_entitlements WHERE tutor_user_id = p_tutor);
$$;

CREATE FUNCTION tnm_private.tutor_rewards_period_candidates(p_tutor uuid, p_evidence jsonb)
RETURNS TABLE (event_id uuid, event_key text, period_index int, refs jsonb)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT h.id, h.event_key, (period.snapshot->>'periodIndex')::int, period.snapshot->'ledgerRefs'
  FROM tnm_private.tutor_rank_history h
  JOIN LATERAL (SELECT p_evidence->h.event_key AS snapshot) period ON period.snapshot IS NOT NULL
  WHERE h.tutor_user_id = p_tutor AND h.event_type IN ('qualified_period', 'promoted')
    AND period.snapshot @> '{"officialQualifiedPeriod":true,"weeksIncrement":4,"reconciliationRequired":false}'
    AND jsonb_array_length(period.snapshot->'ledgerRefs') > 0
    AND (SELECT jsonb_agg((ref->>'requestId')::uuid ORDER BY (ref->>'requestId')::uuid)
         FROM jsonb_array_elements(period.snapshot->'ledgerRefs') AS ref) = period.snapshot->'requestIds'
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(period.snapshot->'ledgerRefs') AS ref
      LEFT JOIN LATERAL tnm_private.tutor_rewards_pool_courses(p_tutor, (ref->>'requestId')::uuid) d ON true
      WHERE d.state IN ('hold', 'ineligible') OR (ref->>'sandbox')::boolean IS DISTINCT FROM true
    );
$$;

CREATE FUNCTION tnm_private.tutor_rewards_pool_status(p_tutor uuid, p_pool text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_result jsonb;
  v_rank jsonb;
  v_legacy_funding boolean;
  v_reconcile boolean;
BEGIN
  PERFORM tnm_private.tutor_rewards_lock(p_tutor, p_pool);
  v_rank := tnm_private.tutor_rank_current_history_state(p_tutor);
  v_legacy_funding := tnm_private.tutor_rewards_has_unattributed_legacy_entitlement(p_tutor);
  v_reconcile := coalesce((v_rank->>'reconciliationRequired')::boolean, true) OR v_legacy_funding;
  WITH eligible AS MATERIALIZED (
    SELECT * FROM tnm_private.tutor_rewards_period_candidates(p_tutor, v_rank->'officialPeriodEvidence') WHERE NOT v_reconcile
  ), claims AS MATERIALIZED (
    SELECT c.rank_history_id, c.state
    FROM tnm_private.tutor_rewards_pool_reservations r
    JOIN tnm_private.tutor_rewards_period_claims c USING (cycle_id)
    WHERE r.tutor_user_id = p_tutor AND r.pool_id = p_pool AND c.state IN ('consumed','reserved')
  ), official AS (
    SELECT count(*) FILTER (WHERE h.period_snapshot <> '{}') AS period_count,
      count(*) FILTER (WHERE NOT (h.period_snapshot @> '{"officialQualifiedPeriod":true,"weeksIncrement":4}')
        AND (v_legacy_funding OR v_rank->'officialPeriodEvidence'->h.event_key IS NULL)) AS legacy_count
    FROM tnm_private.tutor_rank_history h
    WHERE h.tutor_user_id = p_tutor AND h.event_type IN ('qualified_period','promoted')
  )
  SELECT jsonb_build_object(
    'totalQualifiedWeeks', 4 * o.period_count,
    'legacyQualifiedWeeksAwaitingEvidence', 4 * o.legacy_count,
    'legacyEntitlementReconciliationRequired', v_legacy_funding,
    'reconciliationRequired', v_reconcile,
    'eligibleQualifiedWeeks', 4 * (SELECT count(*) FROM eligible),
    'reservedQualifiedWeeks', 4 * (SELECT count(*) FROM claims WHERE state = 'reserved'),
    'consumedQualifiedWeeks', 4 * (SELECT count(*) FROM claims WHERE state = 'consumed'),
    'availableQualifiedWeeks', 4 * (SELECT count(*) FROM eligible e
      WHERE NOT EXISTS (SELECT 1 FROM claims c WHERE c.rank_history_id = e.event_id)
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.refs) ref
          JOIN tnm_private.tutor_rewards_course_claims cc ON cc.request_id = (ref->>'requestId')::uuid
          WHERE cc.state IN ('reserved', 'consumed')))
  ) INTO v_result FROM official o;
  RETURN v_result;
END $$;

CREATE FUNCTION tnm_private.tutor_rewards_reserve(p_tutor uuid, p_pool text, p_cycle uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_saved tnm_private.tutor_rewards_pool_reservations%ROWTYPE;
  v_period record;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_keys text[] := ARRAY[]::text[];
  v_courses uuid[] := ARRAY[]::uuid[];
  v_period_courses uuid[];
  v_refs jsonb := '[]';
  v_rank record;
  v_rank_state jsonb;
  v_evidence jsonb;
  v_result jsonb;
BEGIN
  PERFORM tnm_private.tutor_rewards_lock(p_tutor, p_pool);
  SELECT * INTO v_saved FROM tnm_private.tutor_rewards_pool_reservations WHERE cycle_id = p_cycle;
  IF FOUND THEN
    IF v_saved.tutor_user_id IS DISTINCT FROM p_tutor OR v_saved.pool_id IS DISTINCT FROM p_pool THEN
      RAISE EXCEPTION 'Reward cycle not found' USING ERRCODE = 'TF003';
    END IF;
    IF v_saved.resolution IS NOT NULL THEN RAISE EXCEPTION 'Reservation already closed' USING ERRCODE = 'TF004'; END IF;
    RETURN v_saved.evidence;
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.tutor_rewards_pool_reservations
      WHERE tutor_user_id = p_tutor AND pool_id = p_pool AND resolution IS NULL) THEN
    RETURN NULL;
  END IF;
  v_rank_state := tnm_private.tutor_rank_current_history_state(p_tutor);
  IF coalesce((v_rank_state->>'reconciliationRequired')::boolean, true)
    OR tnm_private.tutor_rewards_has_unattributed_legacy_entitlement(p_tutor) THEN RETURN NULL; END IF;
  v_evidence := v_rank_state->'officialPeriodEvidence';

  FOR v_period IN
    SELECT e.* FROM tnm_private.tutor_rewards_period_candidates(p_tutor, v_evidence) e
    WHERE NOT EXISTS (SELECT 1 FROM tnm_private.tutor_rewards_period_claims c
                           WHERE c.rank_history_id = e.event_id AND c.state IN ('reserved', 'consumed'))
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.refs) ref
        JOIN tnm_private.tutor_rewards_course_claims cc ON cc.request_id = (ref->>'requestId')::uuid
        WHERE cc.state IN ('reserved', 'consumed'))
    ORDER BY e.period_index, e.event_key
  LOOP
    SELECT array_agg((ref->>'requestId')::uuid ORDER BY (ref->>'requestId')::uuid)
      INTO v_period_courses FROM jsonb_array_elements(v_period.refs) ref;
    IF v_courses && v_period_courses THEN
      RAISE EXCEPTION 'Course appears in multiple eligible periods' USING ERRCODE = 'TF006';
    END IF;
    v_ids := array_append(v_ids, v_period.event_id);
    v_keys := array_append(v_keys, v_period.event_key);
    v_courses := v_courses || v_period_courses;
    v_refs := v_refs || v_period.refs;
    EXIT WHEN cardinality(v_ids) = 12;
  END LOOP;
  IF cardinality(v_ids) <> 12 THEN RETURN NULL; END IF;

  SELECT rank_code, event_key INTO v_rank FROM tnm_private.tutor_rank_history
  WHERE tutor_user_id = p_tutor
  ORDER BY (period_snapshot->>'periodIndex')::integer DESC NULLS LAST, occurred_at DESC, id DESC LIMIT 1;
  SELECT jsonb_build_object(
    'eventIds', v_ids, 'periodIds', v_keys, 'courseIds', v_courses,
    'ledgerRefs', v_refs, 'sandbox', true, 'rankCode', v_rank.rank_code, 'rankEventKey', v_rank.event_key,
    'feeHundredths', (SELECT sum((ref->>'platformFeeHundredths')::numeric)::text FROM jsonb_array_elements(v_refs) ref),
    'priorCycleIds', (SELECT COALESCE(jsonb_agg(ids.cycle_id ORDER BY ids.cycle_id), '[]') FROM (
       SELECT DISTINCT c.cycle_id FROM tnm_private.tutor_rewards_period_claims c
       WHERE c.rank_history_id = ANY(v_ids) AND c.state = 'released'
    ) ids)
  ) INTO v_result;

  INSERT INTO tnm_private.tutor_rewards_pool_reservations(cycle_id, tutor_user_id, pool_id, evidence)
    VALUES (p_cycle, p_tutor, p_pool, v_result);
  INSERT INTO tnm_private.tutor_rewards_period_claims(cycle_id, rank_history_id)
    SELECT p_cycle, id FROM unnest(v_ids) AS id;
  INSERT INTO tnm_private.tutor_rewards_course_claims(cycle_id, rank_history_id, request_id, ledger_transaction_id)
    SELECT p_cycle, h.id, (ref->>'requestId')::uuid, (ref->>'ledgerTransactionId')::uuid
    FROM tnm_private.tutor_rank_history h, LATERAL jsonb_array_elements(v_evidence->h.event_key->'ledgerRefs') ref
    WHERE h.id = ANY(v_ids);
  RETURN v_result;
END $$;

CREATE FUNCTION tnm_private.tutor_rewards_snapshot_evidence(p_cycle uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_saved tnm_private.tutor_rewards_pool_reservations%ROWTYPE;
  v_case record;
  v_rank jsonb;
  v_refs jsonb;
BEGIN
  SELECT * INTO STRICT v_saved FROM tnm_private.tutor_rewards_pool_reservations WHERE cycle_id = p_cycle;
  PERFORM tnm_private.tutor_rewards_lock(v_saved.tutor_user_id, v_saved.pool_id);
  SELECT d.* INTO v_case FROM tnm_private.tutor_rewards_course_claims c
    CROSS JOIN LATERAL tnm_private.tutor_rewards_pool_courses(v_saved.tutor_user_id, c.request_id) d
    WHERE c.cycle_id = p_cycle AND d.state IN ('hold', 'ineligible')
    ORDER BY (d.state = 'ineligible') DESC, d.decision_id LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('status', CASE v_case.state WHEN 'ineligible' THEN 'invalid' ELSE 'hold' END,
      'decisionId', v_case.decision_id, 'decidedAt', v_case.decided_at,
      'reason', CASE v_case.state WHEN 'ineligible' THEN 'INELIGIBLE_CONFIRMED' ELSE 'EVIDENCE_REVIEW' END);
  END IF;
  v_rank := tnm_private.tutor_rank_current_history_state(v_saved.tutor_user_id);
  SELECT jsonb_agg(ref.value ORDER BY period.ordinality, ref.ordinality) INTO v_refs
    FROM jsonb_array_elements_text(v_saved.evidence->'periodIds') WITH ORDINALITY period(event_key, ordinality)
    CROSS JOIN LATERAL jsonb_array_elements(v_rank->'officialPeriodEvidence'->period.event_key->'ledgerRefs')
      WITH ORDINALITY ref(value, ordinality);
  IF coalesce((v_rank->>'reconciliationRequired')::boolean, true)
    OR tnm_private.tutor_rewards_has_unattributed_legacy_entitlement(v_saved.tutor_user_id)
    OR v_refs IS DISTINCT FROM v_saved.evidence->'ledgerRefs' THEN
    RETURN jsonb_build_object('status', 'hold', 'reason', 'SOURCE_RECONCILIATION_REQUIRED');
  END IF;
  RETURN jsonb_build_object('status', 'valid');
END $$;

CREATE FUNCTION tnm_private.tutor_rewards_close_reservation(p_cycle uuid, p_consume boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_saved tnm_private.tutor_rewards_pool_reservations%ROWTYPE;
  v_state text := CASE WHEN p_consume THEN 'consumed' ELSE 'released' END;
  v_count bigint;
BEGIN
  IF p_consume IS NULL THEN RAISE EXCEPTION 'Reservation resolution required' USING ERRCODE = 'TF004'; END IF;
  SELECT * INTO STRICT v_saved FROM tnm_private.tutor_rewards_pool_reservations WHERE cycle_id = p_cycle;
  PERFORM tnm_private.tutor_rewards_lock(v_saved.tutor_user_id, v_saved.pool_id);
  SELECT * INTO STRICT v_saved FROM tnm_private.tutor_rewards_pool_reservations WHERE cycle_id = p_cycle FOR UPDATE;
  IF v_saved.resolution = v_state THEN RETURN; END IF;
  IF v_saved.resolution IS NOT NULL THEN RAISE EXCEPTION 'Reservation already closed' USING ERRCODE = 'TF004'; END IF;
  UPDATE tnm_private.tutor_rewards_period_claims SET state = v_state WHERE cycle_id = p_cycle AND state = 'reserved';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 12 THEN RAISE EXCEPTION 'Period reservation mismatch' USING ERRCODE = 'TF006'; END IF;
  UPDATE tnm_private.tutor_rewards_course_claims SET state = v_state WHERE cycle_id = p_cycle AND state = 'reserved';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> jsonb_array_length(v_saved.evidence->'courseIds') THEN
    RAISE EXCEPTION 'Course reservation mismatch' USING ERRCODE = 'TF006';
  END IF;
  UPDATE tnm_private.tutor_rewards_pool_reservations SET resolution = v_state, resolved_at = clock_timestamp()
    WHERE cycle_id = p_cycle;
END $$;

CREATE FUNCTION tnm_private.tutor_rewards_decide_course(p_actor uuid, p_tutor uuid, p_course uuid,
  p_operation uuid, p_state text, p_reason text, p_evidence text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_decision tnm_private.tutor_rewards_course_decisions%ROWTYPE;
BEGIN
  IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id', true), '')::uuid
    OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_actor AND role = 'admin' AND status = 'active') THEN
    RAISE EXCEPTION 'Active financial administrator required' USING ERRCODE = 'TF002';
  END IF;
  PERFORM tnm_private.tutor_rewards_lock(p_tutor, 'tutor_of_the_year_reward');
  IF NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s
      WHERE s.request_id = p_course AND s.tutor_user_id = p_tutor) THEN
    RAISE EXCEPTION 'Settled course not found' USING ERRCODE = 'TF003';
  END IF;
  INSERT INTO tnm_private.tutor_rewards_course_decisions(operation_id, tutor_user_id, request_id,
      actor_user_id, state, reason, evidence_reference)
    VALUES (p_operation, p_tutor, p_course, p_actor, p_state, btrim(p_reason), btrim(p_evidence))
    ON CONFLICT (operation_id) DO NOTHING RETURNING * INTO v_decision;
  IF FOUND THEN
    INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
      VALUES (p_actor, 'tutor_rewards.course_evidence', 'tutoring_requests', p_course,
        jsonb_build_object('operationId', p_operation, 'decisionId', v_decision.id, 'state', p_state,
          'tutorAccountId', p_tutor, 'reason', v_decision.reason, 'evidenceReference', v_decision.evidence_reference));
  ELSE
    SELECT * INTO STRICT v_decision FROM tnm_private.tutor_rewards_course_decisions WHERE operation_id = p_operation;
    IF (v_decision.actor_user_id, v_decision.tutor_user_id, v_decision.request_id, v_decision.state,
        v_decision.reason, v_decision.evidence_reference) IS DISTINCT FROM
        (p_actor, p_tutor, p_course, p_state, btrim(p_reason), btrim(p_evidence)) THEN
      RAISE EXCEPTION 'Operation already used' USING ERRCODE = 'TF004';
    END IF;
  END IF;
  RETURN jsonb_build_object('decisionId', v_decision.id, 'state', v_decision.state, 'decidedAt', v_decision.decided_at);
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_lock(uuid, text),
  tnm_private.tutor_rewards_guard_pool_history(),
  tnm_private.tutor_rewards_pool_courses(uuid, uuid), tnm_private.tutor_rewards_period_candidates(uuid, jsonb),
  tnm_private.tutor_rewards_has_unattributed_legacy_entitlement(uuid),
  tnm_private.tutor_rewards_pool_status(uuid, text), tnm_private.tutor_rewards_reserve(uuid, text, uuid),
  tnm_private.tutor_rewards_snapshot_evidence(uuid), tnm_private.tutor_rewards_close_reservation(uuid, boolean),
  tnm_private.tutor_rewards_decide_course(uuid, uuid, uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
