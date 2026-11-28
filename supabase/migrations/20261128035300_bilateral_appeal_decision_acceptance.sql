BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.class_appeal_decisions ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE tnm_private.class_appeal_decisions ADD CONSTRAINT class_appeal_decision_case_id_unique UNIQUE (case_id, id);
ALTER TABLE tnm_private.class_appeal_cases ADD COLUMN early_finalized_at timestamptz;

DO $$
DECLARE old_names text[];
BEGIN
  SELECT array_agg(conname) INTO old_names FROM pg_constraint
  WHERE conrelid='tnm_private.class_appeal_cases'::regclass AND contype='c'
    AND position('finalized_at >= original_reconsideration_deadline_at' IN pg_get_constraintdef(oid))>0;
  IF cardinality(old_names) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Unexpected appeal finality constraint'; END IF;
  EXECUTE format('ALTER TABLE tnm_private.class_appeal_cases DROP CONSTRAINT %I',old_names[1]);
END $$;

ALTER TABLE tnm_private.class_appeal_cases ADD CONSTRAINT class_appeal_finality_check CHECK (
  (early_finalized_at IS NULL AND (finalized_at IS NULL OR
    (resolved_at IS NOT NULL AND finalized_at>=original_reconsideration_deadline_at)))
  OR (early_finalized_at IS NOT NULL AND finalized_at IS NOT NULL AND finalized_at=early_finalized_at
    AND resolved_at IS NOT NULL AND reopened_at IS NULL
    AND finalized_at>=resolved_at AND finalized_at<original_reconsideration_deadline_at)
);

CREATE TABLE tnm_private.class_appeal_decision_acceptances (
  case_id uuid NOT NULL,
  decision_id uuid NOT NULL,
  actor_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('learner','tutor')),
  operation_id uuid NOT NULL,
  accepted_at timestamptz NOT NULL,
  PRIMARY KEY (case_id,decision_id,actor_role),
  UNIQUE (actor_account_id,operation_id),
  FOREIGN KEY (case_id,decision_id) REFERENCES tnm_private.class_appeal_decisions(case_id,id) ON DELETE RESTRICT
);
ALTER TABLE tnm_private.class_appeal_decision_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.class_appeal_decision_acceptances
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.class_appeal_decision_acceptance_view(p_case tnm_private.class_appeal_cases)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('decisionId',d.id,
    'acceptedRoles',coalesce((SELECT jsonb_agg(a.actor_role ORDER BY a.actor_role)
      FROM tnm_private.class_appeal_decision_acceptances a WHERE a.case_id=d.case_id AND a.decision_id=d.id),'[]'::jsonb),
    'canAccept',p_case.finalized_at IS NULL AND p_case.reopened_at IS NULL
      AND statement_timestamp()<p_case.original_reconsideration_deadline_at
      AND NOT tnm_private.class_appeal_pending_reconsideration(p_case.id),
    'finalizedByAgreement',p_case.early_finalized_at IS NOT NULL)
  FROM tnm_private.class_appeal_decisions d WHERE d.case_id=p_case.id AND d.phase='initial';
$$;

CREATE FUNCTION tnm_private.accept_class_appeal_decision(
  p_actor uuid,p_session uuid,p_case uuid,p_decision uuid,p_operation uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  c tnm_private.class_appeal_cases;
  r public.tutoring_requests;
  v_learner uuid;
  v_tutor uuid;
  v_role text;
  v_now timestamptz;
  accepted tnm_private.class_appeal_decision_acceptances;
BEGIN
  IF p_operation IS NULL OR p_decision IS NULL THEN
    RAISE EXCEPTION 'Decision and operation required' USING ERRCODE='TF001'; END IF;
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) THEN
    RAISE EXCEPTION 'Appeal authorization required' USING ERRCODE='TF002'; END IF;
  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id=p_case;
  IF c.id IS NULL OR tnm_private.canonical_teaching_appeal_read(p_actor,p_case,NULL) IS NULL THEN
    RAISE EXCEPTION 'Appeal not found' USING ERRCODE='TF003'; END IF;
  SELECT x.learner_id,t.user_id INTO v_learner,v_tutor FROM public.tutoring_requests x
    JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=c.request_id;
  IF p_actor IS DISTINCT FROM v_learner AND p_actor IS DISTINCT FROM v_tutor THEN
    RAISE EXCEPTION 'Appeal not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users WHERE id IN(v_learner,v_tutor) ORDER BY id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(c.request_id,false);
  SELECT * INTO STRICT c FROM tnm_private.class_appeal_cases WHERE id=p_case FOR UPDATE;
  SELECT s.role INTO v_role FROM tnm_private.auth_v5_session_lookup(p_session) s
    JOIN public.users u ON u.id=s.account_id AND u.status='active' AND u.role=s.role
    WHERE s.account_id=p_actor AND s.expires_at>clock_timestamp()
      AND ((s.role='learner' AND p_actor=r.learner_id)
        OR (s.role='tutor' AND EXISTS(SELECT 1 FROM public.tutor_profiles t WHERE t.id=r.tutor_id AND t.user_id=p_actor)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Appeal authorization required' USING ERRCODE='TF002'; END IF;

  SELECT * INTO accepted FROM tnm_private.class_appeal_decision_acceptances
    WHERE actor_account_id=p_actor AND operation_id=p_operation;
  IF FOUND THEN
    IF (accepted.case_id,accepted.decision_id) IS DISTINCT FROM (p_case,p_decision) THEN
      RAISE EXCEPTION 'Appeal acceptance operation reused' USING ERRCODE='TF004'; END IF;
  ELSE
    v_now:=clock_timestamp();
    IF r.status<>'accepted' OR c.resolved_at IS NULL OR c.finalized_at IS NOT NULL OR c.reopened_at IS NOT NULL
      OR v_now>=c.original_reconsideration_deadline_at
      OR tnm_private.class_appeal_pending_reconsideration(c.id)
      OR NOT EXISTS(SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id=c.id AND d.id=p_decision AND d.phase='initial')
      OR EXISTS(SELECT 1 FROM tnm_private.class_financial_settlements f WHERE f.request_id=c.request_id) THEN
      RAISE EXCEPTION 'Appeal decision no longer accepts confirmations' USING ERRCODE='TF004'; END IF;
    INSERT INTO tnm_private.class_appeal_decision_acceptances(case_id,decision_id,actor_account_id,actor_role,operation_id,accepted_at)
      VALUES(c.id,p_decision,p_actor,v_role,p_operation,v_now) ON CONFLICT (case_id,decision_id,actor_role) DO NOTHING;
    IF FOUND THEN
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES(p_actor,'class.appeal.decision.accept','class_appeal_case',c.id,jsonb_build_object('decisionId',p_decision,'role',v_role));
    END IF;
    IF (SELECT count(*) FROM tnm_private.class_appeal_decision_acceptances a
      WHERE a.case_id=c.id AND a.decision_id=p_decision AND ((a.actor_role='learner' AND a.actor_account_id=v_learner)
        OR (a.actor_role='tutor' AND a.actor_account_id=v_tutor)))=2
      AND NOT tnm_private.class_appeal_pending_reconsideration(c.id) THEN
      UPDATE tnm_private.class_appeal_cases SET early_finalized_at=v_now,finalized_at=v_now,revision=revision+1
        WHERE id=c.id RETURNING * INTO STRICT c;
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES(p_actor,'class.appeal.finalize_by_agreement','class_appeal_case',c.id,jsonb_build_object('decisionId',p_decision));
    END IF;
  END IF;
  RETURN jsonb_build_object('caseId',c.id,'finalizedAt',c.finalized_at,
    'decisionAcceptance',tnm_private.class_appeal_decision_acceptance_view(c));
END $$;

CREATE FUNCTION tnm_private.class_settlement_appeal_gate(p_request uuid,p_closed_at timestamptz,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT p_closed_at IS NOT NULL AND p_at>=p_closed_at
    AND (p_at>p_closed_at+interval '24 hours' OR (
      EXISTS(SELECT 1 FROM tnm_private.class_appeal_cases c
        WHERE c.request_id=p_request AND c.affects_class_totals AND c.finalized_at<=p_at)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=p_request
        AND (c.finalized_at IS NULL OR c.finalized_at>p_at))));
$$;

REVOKE ALL ON FUNCTION tnm_private.class_appeal_decision_acceptance_view(tnm_private.class_appeal_cases),
  tnm_private.accept_class_appeal_decision(uuid,uuid,uuid,uuid,uuid),
  tnm_private.class_settlement_appeal_gate(uuid,timestamptz,timestamptz)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.accept_class_appeal_decision(uuid,uuid,uuid,uuid,uuid) TO tnm_backend;

CREATE FUNCTION pg_temp.patch_appeal_finality(p_fn regprocedure,p_old text,p_new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_fn),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_old,''))<>length(p_old) THEN
    RAISE EXCEPTION 'Unexpected appeal finality contract for %',p_fn; END IF;
  EXECUTE replace(definition,p_old,p_new);
END $$;

SELECT pg_temp.patch_appeal_finality('tnm_private.canonical_teaching_appeal_read(uuid,uuid,uuid)',
  $old$'reopenedAt', c.reopened_at, 'finalizedAt', c.finalized_at,$old$,
  $new$'reopenedAt', c.reopened_at, 'finalizedAt', c.finalized_at,
    'decisionAcceptance',tnm_private.class_appeal_decision_acceptance_view(c),$new$);
SELECT pg_temp.patch_appeal_finality('tnm_private.class_settlement_post_clean(uuid)',
  $old$NOT FOUND OR clock_timestamp() <= v_closed + interval '24 hours'$old$,
  $new$NOT FOUND OR NOT tnm_private.class_settlement_appeal_gate(p_request,v_closed,clock_timestamp())$new$);
SELECT pg_temp.patch_appeal_finality('tnm_private.try_settle_next_sandbox_class(uuid)',
  $old$c.closed_at<v_observed-interval '24 hours'$old$,
  $new$tnm_private.class_settlement_appeal_gate(c.request_id,c.closed_at,v_observed)$new$);
SELECT pg_temp.patch_appeal_finality('tnm_private.class_evaluation_settled_at(uuid)',
  $old$tx.posted_at>closeout.closed_at+interval '24 hours'$old$,
  $new$tnm_private.class_settlement_appeal_gate(p_request,closeout.closed_at,tx.posted_at)$new$);
DROP FUNCTION pg_temp.patch_appeal_finality(regprocedure,text,text);

COMMIT;
