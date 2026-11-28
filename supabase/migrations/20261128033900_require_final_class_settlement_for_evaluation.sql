BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.class_evaluation_settled_at(p_request uuid)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT settlement.settled_at
  FROM tnm_private.class_financial_settlements settlement
  JOIN tnm_private.class_financial_closeouts closeout ON closeout.request_id=settlement.request_id
  JOIN tnm_private.request_tuition_reservations funding ON funding.request_id=settlement.request_id
  JOIN public.ledger_transactions tx ON tx.id=settlement.ledger_transaction_id
  WHERE settlement.request_id=p_request AND funding.status='bound' AND funding.session_count>0
    AND tx.status='posted' AND tx.posted_at>closeout.closed_at+interval '24 hours'
    AND settlement.settled_at>=tx.posted_at AND tx.currency='VND'
    AND tx.transaction_type='class_settlement' AND tx.reference_type='class_financial_closeout'
    AND tx.reference_id=p_request AND tx.idempotency_key='class-closeout-v1:'||p_request::text
    AND NOT coalesce(tnm_private.lesson_settlement_has_appeal_hold(p_request,NULL),true)
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_settlement_worker_retries r
      WHERE r.request_id=p_request AND r.reconciliation_required)
    AND funding.session_count=(SELECT count(*) FROM public.lessons WHERE request_id=p_request)
    AND funding.session_count=(SELECT count(*) FROM tnm_private.request_tuition_allocations WHERE request_id=p_request)
    AND funding.amount_minor=(SELECT sum(a.amount_minor) FROM tnm_private.request_tuition_allocations a WHERE a.request_id=p_request)
    AND NOT EXISTS (SELECT 1 FROM public.lessons l
      LEFT JOIN tnm_private.request_tuition_allocations a ON a.request_id=p_request AND a.lesson_id=l.id
      LEFT JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE l.request_id=p_request AND (o.final_transaction_id IS DISTINCT FROM tx.id
        OR o.status IS NULL OR o.status NOT IN ('settled','refunded')))
    AND 0=(SELECT sum(e.amount_exact) FROM public.ledger_entries e WHERE e.transaction_id=tx.id)
    AND -funding.amount_minor=(SELECT sum(e.amount_exact) FROM public.ledger_entries e
      JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE e.transaction_id=tx.id AND a.account_type='escrow_liability' AND a.owner_user_id IS NULL AND a.currency='VND');
$$;

CREATE FUNCTION tnm_private.class_evaluation_ready_at(p_request uuid,p_settled_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE WHEN p_settled_at IS NULL THEN NULL
    WHEN NOT tnm_private.tutor_rank_request_included(p_request) THEN p_settled_at
    WHEN calendar.zone IS NOT NULL AND calendar.first_start IS NOT NULL THEN greatest(p_settled_at,
      ((calendar.first_start AT TIME ZONE calendar.zone)+interval '28 days') AT TIME ZONE calendar.zone) END
  FROM (SELECT min(l.starts_at) AS first_start,tnm_private.tutor_rank_course_timezone(p_request) AS zone
    FROM public.lessons l WHERE l.request_id=p_request) calendar;
$$;
REVOKE ALL ON FUNCTION tnm_private.class_evaluation_settled_at(uuid),
  tnm_private.class_evaluation_ready_at(uuid,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION pg_temp.extend_evaluation_financial_gate(p_target regprocedure,p_fragments text[][])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  definition text:=replace(pg_get_functiondef(p_target),chr(13),'');
  patch text[];
BEGIN
  FOREACH patch SLICE 1 IN ARRAY p_fragments LOOP
    IF (length(definition)-length(replace(definition,patch[1],'')))/length(patch[1])<>1 THEN
      RAISE EXCEPTION 'Unexpected evaluation contract for %: %',p_target,left(patch[1],100);
    END IF;
    definition:=replace(definition,patch[1],patch[2]);
  END LOOP;
  EXECUTE definition;
END $$;

SELECT pg_temp.extend_evaluation_financial_gate('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',ARRAY[
  ARRAY[$source$v_penalty numeric;$source$,
        $new$v_penalty numeric;
 v_settled_at timestamptz; v_ready_at timestamptz; v_assessment_complete boolean;$new$],
  ARRAY[$source$ IF p_persist AND (NOT v_terminal OR tnm_private.class_teaching_ended_at(p_request) IS NULL) THEN
  RAISE EXCEPTION 'Class teaching has not ended' USING ERRCODE='TF004'; END IF;
 SELECT COALESCE(max(revision),0) INTO v_revision FROM tnm_private.tutor_class_evaluations WHERE request_id=p_request;$source$,
        $new$ v_settled_at:=tnm_private.class_evaluation_settled_at(p_request);
 v_ready_at:=tnm_private.class_evaluation_ready_at(p_request,v_settled_at);
 v_terminal:=v_settled_at IS NOT NULL OR v_terminal;
 IF p_persist AND (v_ready_at IS NULL OR v_ready_at>clock_timestamp()) THEN
  RAISE EXCEPTION 'Final settlement and class maturity required' USING ERRCODE='TF004'; END IF;
 SELECT COALESCE(max(revision),0),COALESCE(bool_or(evaluated_at>=v_ready_at AND v_ready_at<=clock_timestamp()),false)
   INTO v_revision,v_assessment_complete FROM tnm_private.tutor_class_evaluations WHERE request_id=p_request;$new$],
  ARRAY[$source$'evaluationComplete',false,'rankEligible',NULL$source$, $new$'evaluationComplete',p_persist OR v_assessment_complete,
  'assessmentStatus',CASE WHEN p_persist OR v_assessment_complete THEN 'finalized'
    WHEN v_settled_at IS NULL THEN 'pending_financial_closeout'
    WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() THEN 'pending_class_maturity'
    ELSE 'ready_for_admin' END,'rankEligible',NULL$new$]
]);

SELECT pg_temp.extend_evaluation_financial_gate('tnm_private.tutor_rank_projection(uuid,uuid,boolean)',ARRAY[
  ARRAY[$source$    bool_and(o.status IN ('completed','cancelled')) AS terminal,
$source$,$new$$new$],
  ARRAY[$source$  ), current_facts AS MATERIALIZED (
   SELECT c.*,c.full_contract AND c.terminal AND$source$,
        $new$  ), financial AS MATERIALIZED (
   SELECT c.*,tnm_private.class_evaluation_settled_at(c.request_id) AS settlement_at FROM courses c
  ), current_facts AS MATERIALIZED (
   SELECT c.*,tnm_private.class_evaluation_ready_at(c.request_id,c.settlement_at) AS assessment_ready_at,
    c.full_contract AND c.settlement_at IS NOT NULL AND$new$],
  ARRAY[$source$    CASE WHEN c.full_contract AND c.terminal AND$source$,
        $new$    CASE WHEN c.full_contract AND c.settlement_at IS NOT NULL AND$new$],
  ARRAY[$source$   FROM courses c
  ), compared AS ($source$,
        $new$   FROM financial c
  ), compared AS ($new$],
  ARRAY[$source$    SELECT e.* FROM tnm_private.tutor_class_evaluations e WHERE e.request_id=c.request_id AND e.tutor_user_id=v_tutor$source$,
        $new$    SELECT e.* FROM tnm_private.tutor_class_evaluations e WHERE e.request_id=c.request_id AND e.tutor_user_id=v_tutor
      AND e.evaluated_at>=c.assessment_ready_at$new$],
  ARRAY[$source$   bool_and(full_contract AND terminal AND$source$,
        $new$   bool_and(settlement_at IS NOT NULL) AS settled,
   bool_and(settlement_at IS NOT NULL AND full_contract AND$new$],
  ARRAY[$source$  ELSIF NOT v_period.finalized OR v_anchor+make_interval(days=>28*(v_period.period_index+1))>v_now THEN$source$,
        $new$  ELSIF NOT v_period.settled THEN
   v_status:='pending'; v_reason:='class_financial_closeout_required'; v_blocked:=true;
  ELSIF NOT v_period.finalized OR v_anchor+make_interval(days=>28*(v_period.period_index+1))>v_now THEN$new$]
]);
DROP FUNCTION pg_temp.extend_evaluation_financial_gate(regprocedure,text[][]);

COMMIT;
