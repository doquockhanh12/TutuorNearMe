BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.class_legal_termination_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  admin_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  decision_reference text NOT NULL CHECK (length(btrim(decision_reference)) BETWEEN 1 AND 160),
  issuing_authority text NOT NULL CHECK (length(btrim(issuing_authority)) BETWEEN 1 AND 300),
  legal_basis text NOT NULL CHECK (length(btrim(legal_basis)) BETWEEN 10 AND 2000),
  evidence_ids uuid[] NOT NULL CHECK (cardinality(evidence_ids) BETWEEN 1 AND 10 AND array_position(evidence_ids,NULL) IS NULL),
  verified_at timestamptz NOT NULL,
  effect text NOT NULL CHECK (effect IN ('applied','already_ended','recorded_only')),
  UNIQUE (request_id,id)
);
ALTER TABLE tnm_private.class_legal_termination_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.class_legal_termination_decisions FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE TRIGGER class_legal_termination_decision_immutable
  BEFORE UPDATE OR DELETE ON tnm_private.class_legal_termination_decisions
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

ALTER TABLE tnm_private.class_terminations
  ADD COLUMN legal_decision_id uuid,
  ADD CONSTRAINT class_termination_legal_decision_request FOREIGN KEY (request_id,legal_decision_id)
    REFERENCES tnm_private.class_legal_termination_decisions(request_id,id) ON DELETE RESTRICT;

DO $$
DECLARE names text[];
BEGIN
  SELECT array_agg(conname) INTO names FROM pg_constraint
  WHERE conrelid='tnm_private.class_terminations'::regclass AND contype='c'
    AND position('effective_at < voluntary_cutoff' IN pg_get_constraintdef(oid))>0;
  IF cardinality(names) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Voluntary cutoff constraint is unavailable'; END IF;
  EXECUTE format('ALTER TABLE tnm_private.class_terminations DROP CONSTRAINT %I',names[1]);
END $$;
ALTER TABLE tnm_private.class_terminations
  DROP CONSTRAINT class_terminations_requested_role_check,
  ADD CONSTRAINT class_termination_verified_source CHECK (
    (legal_decision_id IS NULL AND requested_role IN ('learner','tutor') AND (effective_at IS NULL OR effective_at<voluntary_cutoff))
    OR (legal_decision_id IS NOT NULL AND requested_role IN ('learner','tutor','admin') AND effective_at IS NOT NULL)
  );

CREATE FUNCTION pg_temp.patch_legal_termination(p_fn regprocedure,p_old text,p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_fn),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_old,''))<>length(p_old) THEN
    RAISE EXCEPTION 'Unexpected legal termination contract for %: %',p_fn,left(p_old,90);
  END IF;
  EXECUTE replace(definition,p_old,p_new);
END $$;

CREATE FUNCTION tnm_private.cancel_future_class_termination_lessons(p_request uuid,p_termination uuid,p_time timestamptz)
RETURNS integer LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE lesson record; cancelled integer:=0;
BEGIN
  FOR lesson IN SELECT l.id, l.confirmed_schedule_slot_id FROM public.lessons l
    WHERE l.request_id=p_request AND l.starts_at>p_time AND l.status='scheduled'
    ORDER BY l.starts_at,l.id FOR UPDATE OF l
  LOOP
    UPDATE public.lessons SET status='cancelled' WHERE id=lesson.id;
    INSERT INTO public.lesson_cancellations(
      lesson_id,cancelled_by_role,cancellation_code,cancelled_at,reason,class_termination_id
    ) VALUES (lesson.id,'system','system_cancelled',p_time,'class_terminated',p_termination);
    UPDATE public.confirmed_schedule_slots SET status='cancelled',cancelled_at=p_time,cancellation_reason='class_terminated'
    WHERE id=lesson.confirmed_schedule_slot_id AND status='confirmed';
    IF NOT FOUND THEN RAISE EXCEPTION 'Confirmed lesson schedule changed' USING ERRCODE='CT008'; END IF;
    cancelled:=cancelled+1;
  END LOOP;
  RETURN cancelled;
END $$;

SELECT pg_temp.patch_legal_termination('tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)',
  $old$      FOR lesson IN SELECT l.id, l.confirmed_schedule_slot_id FROM public.lessons l
        WHERE l.request_id = p_request AND l.starts_at > server_now AND l.status = 'scheduled'
        ORDER BY l.starts_at, l.id FOR UPDATE OF l
      LOOP
        UPDATE public.lessons SET status = 'cancelled' WHERE id = lesson.id;
        INSERT INTO public.lesson_cancellations (
          lesson_id, cancelled_by_role, cancellation_code, cancelled_at, reason, class_termination_id
        ) VALUES (lesson.id, 'system', 'system_cancelled', server_now, 'class_terminated', termination.id);
        UPDATE public.confirmed_schedule_slots SET status = 'cancelled', cancelled_at = server_now, cancellation_reason = 'class_terminated'
        WHERE id = lesson.confirmed_schedule_slot_id AND status = 'confirmed';
        IF NOT FOUND THEN RAISE EXCEPTION 'Confirmed lesson schedule changed' USING ERRCODE = 'CT008'; END IF;
      END LOOP;$old$,
  $new$      PERFORM tnm_private.cancel_future_class_termination_lessons(p_request,termination.id,server_now);$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)',
  $old$  lesson record;
$old$,$new$$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)',
  $old$'agreed', termination.agreed, 'terminationEffectiveAt'$old$,
  $new$'agreed', termination.agreed, 'source', CASE WHEN termination.legal_decision_id IS NULL THEN 'voluntary' ELSE 'legal' END,
    'terminationEffectiveAt'$new$);

CREATE FUNCTION tnm_private.verify_class_legal_termination(p_actor uuid,p_session uuid,p_request uuid,
  p_reference text,p_authority text,p_basis text,p_evidence_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests; term tnm_private.class_terminations;
  decision tnm_private.class_legal_termination_decisions; tutor uuid; v_time timestamptz; cutoff timestamptz;
  v_effect text; cancelled integer;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Legal termination authorization required' USING ERRCODE='CT002'; END IF;
  IF coalesce(length(btrim(p_reference)),0) NOT BETWEEN 1 AND 160
    OR coalesce(length(btrim(p_authority)),0) NOT BETWEEN 1 AND 300
    OR coalesce(length(btrim(p_basis)),0) NOT BETWEEN 10 AND 2000
    OR coalesce(cardinality(p_evidence_ids),0) NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Legal decision and evidence are required' USING ERRCODE='CT001'; END IF;
  SELECT * INTO r FROM public.tutoring_requests WHERE id=p_request AND status='accepted';
  IF r.id IS NULL THEN RAISE EXCEPTION 'Class not found' USING ERRCODE='CT004'; END IF;
  SELECT user_id INTO tutor FROM public.tutor_profiles WHERE id=r.tutor_id;
  PERFORM 1 FROM public.users WHERE id IN (r.learner_id,tutor,p_actor) ORDER BY id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(p_request,false);
  v_time:=clock_timestamp();
  IF NOT tnm_private.admin_actor_ready() OR NOT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s
    WHERE s.account_id=p_actor AND s.role='admin' AND s.expires_at>v_time
  ) THEN RAISE EXCEPTION 'Legal termination authorization required' USING ERRCODE='CT002'; END IF;
  IF r.status IS DISTINCT FROM 'accepted' THEN RAISE EXCEPTION 'Class not found' USING ERRCODE='CT004'; END IF;
  SELECT * INTO term FROM tnm_private.class_terminations WHERE request_id=p_request FOR UPDATE;
  SELECT * INTO decision FROM tnm_private.class_legal_termination_decisions WHERE request_id=p_request;
  IF decision.id IS NOT NULL THEN
    IF (decision.decision_reference,decision.issuing_authority,decision.legal_basis,decision.evidence_ids)
       IS DISTINCT FROM (btrim(p_reference),btrim(p_authority),btrim(p_basis),p_evidence_ids) THEN
      RAISE EXCEPTION 'Class already has a verified legal decision' USING ERRCODE='CT008'; END IF;
    RETURN jsonb_build_object('requestId',p_request,'decisionId',decision.id,'verifiedAt',decision.verified_at,
      'effect',decision.effect,'terminationEffectiveAt',term.effective_at);
  END IF;
  IF cardinality(p_evidence_ids)<>(SELECT count(DISTINCT e.sha256)
    FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
    WHERE e.id=ANY(p_evidence_ids) AND l.request_id=p_request AND e.status='ready'
      AND e.sha256 ~ '^[a-f0-9]{64}$' AND e.owner_user_id IN (p_actor,r.learner_id,tutor)) THEN
    RAISE EXCEPTION 'Invalid legal decision evidence' USING ERRCODE='CT001'; END IF;
  v_effect:=CASE WHEN term.effective_at IS NOT NULL THEN 'already_ended'
    WHEN EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=p_request AND l.ends_at>v_time
      AND l.status IN ('scheduled','in_progress') AND tnm_private.lesson_adjudicated_teaching_outcome(l.id) IS NULL)
      THEN 'applied' ELSE 'recorded_only' END;

  INSERT INTO tnm_private.class_legal_termination_decisions(
    request_id,admin_account_id,decision_reference,issuing_authority,legal_basis,evidence_ids,verified_at,effect
  ) VALUES(p_request,p_actor,btrim(p_reference),btrim(p_authority),btrim(p_basis),p_evidence_ids,v_time,v_effect)
  RETURNING * INTO decision;

  IF v_effect='applied' THEN
    IF term.id IS NULL THEN
      SELECT starts_at INTO STRICT cutoff FROM public.lessons WHERE request_id=p_request ORDER BY starts_at DESC,id LIMIT 1;
      INSERT INTO tnm_private.class_terminations(request_id,requested_by,requested_role,reason,requested_at,
        response_deadline,voluntary_cutoff,effective_at,legal_decision_id)
      VALUES(p_request,p_actor,'admin','Chấm dứt theo quyết định pháp lý đã xác minh',v_time,
        least(v_time+interval '24 hours',cutoff),cutoff,v_time,decision.id) RETURNING * INTO term;
    ELSE
      UPDATE tnm_private.class_terminations SET effective_at=v_time,legal_decision_id=decision.id,revision=least(revision+1,3)
        WHERE id=term.id RETURNING * INTO term;
    END IF;
    cancelled:=tnm_private.cancel_future_class_termination_lessons(p_request,term.id,v_time);
  END IF;

  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'class.termination.legal','tutoring_requests',p_request,
    jsonb_build_object('decisionId',decision.id,'effect',decision.effect,'futureLessonsReleased',coalesce(cancelled,0)));
  INSERT INTO public.notifications(recipient_id,type,title,body)
    SELECT participant,'class_termination_updated','Thông báo quyết định pháp lý về lớp',
      'Mở lớp để xem trạng thái. Các khoản liên quan được xử lý theo quy trình tài chính.'
    FROM unnest(ARRAY[r.learner_id,tutor]) participant;
  RETURN jsonb_build_object('requestId',p_request,'decisionId',decision.id,'verifiedAt',decision.verified_at,
    'effect',decision.effect,'terminationEffectiveAt',term.effective_at);
END $$;

REVOKE ALL ON FUNCTION tnm_private.cancel_future_class_termination_lessons(uuid,uuid,timestamptz),
  tnm_private.verify_class_legal_termination(uuid,uuid,uuid,text,text,text,uuid[])
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.verify_class_legal_termination(uuid,uuid,uuid,text,text,text,uuid[]) TO tnm_backend;

SELECT pg_temp.patch_legal_termination('tnm_private.class_termination_cancelled_lesson(uuid,uuid)',
  $old$WHERE term.request_id=p_request AND term.effective_at<term.voluntary_cutoff
      AND (
        (term.responded_at BETWEEN term.requested_at AND term.response_deadline
          AND term.responded_at<=term.effective_at AND term.agreed IS NOT NULL)
        OR (term.agreed IS NULL AND term.responded_at IS NULL AND term.effective_at>term.response_deadline)
      )$old$,
  $new$WHERE term.request_id=p_request AND (
      (term.legal_decision_id IS NULL AND term.effective_at<term.voluntary_cutoff AND (
        (term.responded_at BETWEEN term.requested_at AND term.response_deadline
          AND term.responded_at<=term.effective_at AND term.agreed IS NOT NULL)
        OR (term.agreed IS NULL AND term.responded_at IS NULL AND term.effective_at>term.response_deadline)
      )) OR EXISTS (SELECT 1 FROM tnm_private.class_legal_termination_decisions d
        WHERE d.id=term.legal_decision_id AND d.request_id=p_request AND d.effect='applied' AND d.verified_at=term.effective_at)
    )$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_unilateral_termination_audit(uuid,uuid,uuid,boolean,text,uuid[])',
  $old$term.effective_at IS NULL OR term.agreed IS TRUE$old$,
  $new$term.effective_at IS NULL OR term.agreed IS TRUE OR term.legal_decision_id IS NOT NULL$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_termination_appeal_subject(uuid)',
  $old$AND term.effective_at IS NOT NULL AND term.agreed IS DISTINCT FROM true$old$,
  $new$AND term.effective_at IS NOT NULL AND term.legal_decision_id IS NULL AND term.agreed IS DISTINCT FROM true$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_material_obligations_ready(uuid,timestamptz)',
  $old$AND (term.agreed IS TRUE OR EXISTS$old$,
  $new$AND (term.agreed IS TRUE OR term.legal_decision_id IS NOT NULL OR EXISTS$new$);
SELECT pg_temp.patch_legal_termination('tnm_private.class_settlement_post_clean(uuid)',
  $old$OR (k.effective_at IS NOT NULL AND (
          (k.agreed IS DISTINCT FROM true AND NOT EXISTS ($old$,
  $new$OR (k.effective_at IS NOT NULL AND k.legal_decision_id IS NULL AND (
          (k.agreed IS DISTINCT FROM true AND NOT EXISTS ($new$);

DROP FUNCTION pg_temp.patch_legal_termination(regprocedure,text,text);
COMMIT;
