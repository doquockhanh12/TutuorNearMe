BEGIN;
SET LOCAL lock_timeout='5s';

-- A teaching outcome and a financial outcome are deliberately separate.
CREATE FUNCTION tnm_private.class_teaching_ended_at(p_request uuid) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(*)>0 AND bool_and(COALESCE(
  c.status IN ('completion_confirmed','resolved_release','resolved_refund') OR
  (l.status='cancelled' AND x.lesson_id IS NOT NULL AND x.policy_version_id IS NOT NULL),false))
 THEN greatest(max(l.ends_at),max(a.created_at),max(d.created_at),max(x.cancelled_at)) END
 FROM public.lessons l LEFT JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id
 LEFT JOIN tnm_private.lesson_completion_assessments a ON a.lesson_id=l.id
 LEFT JOIN tnm_private.lesson_disputes q ON q.lesson_id=l.id
 LEFT JOIN tnm_private.lesson_dispute_decisions d ON d.dispute_id=q.id
 LEFT JOIN public.lesson_cancellations x ON x.lesson_id=l.id
 WHERE l.request_id=p_request
$$;

ALTER FUNCTION tnm_private.lesson_escrow_finalize(uuid,uuid,text) RENAME TO lesson_escrow_finalize_before_v3;
REVOKE ALL ON FUNCTION tnm_private.lesson_escrow_finalize_before_v3(uuid,uuid,text) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_escrow_finalize(p_actor uuid,p_lesson uuid,p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ended timestamptz;
BEGIN
 IF p_outcome NOT IN ('release','refund') OR p_outcome IS NULL THEN RAISE EXCEPTION 'Invalid outcome' USING ERRCODE='TF001'; END IF;
 SELECT tnm_private.class_teaching_ended_at(request_id) INTO ended FROM public.lessons WHERE id=p_lesson;
 -- Preserve the recorded decision while the durable worker waits for the full window.
 IF ended IS NULL OR clock_timestamp()<ended+interval '24 hours' THEN RETURN; END IF;
 PERFORM tnm_private.lesson_escrow_finalize_before_v3(p_actor,p_lesson,p_outcome);
END $$;

-- Recompile the caller after replacing the finalizer entry point.
DO $$ BEGIN EXECUTE pg_get_functiondef('tnm_private.lesson_workflow(uuid,uuid,text,jsonb)'::regprocedure); END $$;
ALTER FUNCTION tnm_private.lesson_workflow(uuid,uuid,text,jsonb) RENAME TO lesson_workflow_before_v3_window;
REVOKE ALL ON FUNCTION tnm_private.lesson_workflow_before_v3_window(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.lesson_workflow(p_actor uuid,p_lesson uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;c record;deadline timestamptz;d uuid;v_reason text;
BEGIN
 IF p_action<>'dispute' AND NOT(p_action='review' AND p_body->>'decision'='dispute') THEN
  RETURN tnm_private.lesson_workflow_before_v3_window(p_actor,p_lesson,p_action,p_body);
 END IF;
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT tnm_private.lesson_workflow_access(p_actor,p_lesson) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(l.learner_id,l.tutor_user_id,p_actor) ORDER BY id FOR UPDATE;
 PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
 IF l.learner_id IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'Learner participant required' USING ERRCODE='TF002'; END IF;
 PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;
 SELECT * INTO c FROM tnm_private.lesson_completions WHERE lesson_id=p_lesson FOR UPDATE;
 IF c.status IS DISTINCT FROM 'completion_confirmed' THEN RETURN tnm_private.lesson_workflow_before_v3_window(p_actor,p_lesson,p_action,p_body); END IF;
 deadline:=tnm_private.class_teaching_ended_at(l.request_id)+interval '24 hours';
 IF deadline IS NOT NULL AND clock_timestamp()>=deadline THEN RAISE EXCEPTION 'Dispute window closed' USING ERRCODE='TF013'; END IF;
 v_reason:=COALESCE(p_body->>'assessment',p_body->>'reason');
 IF COALESCE(length(btrim(v_reason)),0) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Dispute reason required' USING ERRCODE='TF001'; END IF;
 PERFORM 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow' AND status='held' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Held escrow required' USING ERRCODE='TF012'; END IF;
 INSERT INTO tnm_private.lesson_disputes(lesson_id,opened_by,reason) VALUES(p_lesson,p_actor,btrim(v_reason)) RETURNING id INTO d;
 UPDATE tnm_private.lesson_completions SET status='disputed' WHERE lesson_id=p_lesson;
 UPDATE tnm_private.wallet_sandbox_operations SET status='disputed',updated_at=clock_timestamp() WHERE lesson_id=p_lesson AND kind='escrow' AND status='held';
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) VALUES(p_actor,'lesson.workflow.dispute','lessons',p_lesson,jsonb_build_object('disputeId',d,'namespace','v3-dispute-window'));
 RETURN jsonb_build_object('lessonId',p_lesson,'status','disputed','disputeId',d);
END $$;

CREATE FUNCTION tnm_private.finalize_due_lesson_escrows(p_limit integer DEFAULT 20) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r record;n integer:=0;ended timestamptz;v_actor uuid;v_outcome text;
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE='TF001'; END IF;
 FOR r IN SELECT l.id,l.request_id,l.learner_id,t.user_id AS tutor_user_id FROM public.lessons l
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN tnm_private.wallet_sandbox_operations o ON o.lesson_id=l.id AND o.kind='escrow' AND o.status IN ('held','disputed')
  JOIN tnm_private.lesson_completions c ON c.lesson_id=l.id AND c.status IN ('completion_confirmed','resolved_release','resolved_refund')
  WHERE tnm_private.class_teaching_ended_at(l.request_id)+interval '24 hours'<=clock_timestamp()
  ORDER BY l.ends_at,l.id LIMIT p_limit
 LOOP
  -- Match the existing workflow's participant-before-lesson lock order.
  PERFORM 1 FROM public.users WHERE id IN(r.learner_id,r.tutor_user_id) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.lessons WHERE id=r.id FOR UPDATE;
  PERFORM 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=r.id AND status IN ('held','disputed') FOR UPDATE;
  IF NOT FOUND THEN CONTINUE; END IF;
  ended:=tnm_private.class_teaching_ended_at(r.request_id);
  IF ended IS NULL OR ended+interval '24 hours'>clock_timestamp() THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.lesson_disputes WHERE lesson_id=r.id AND status='open') THEN CONTINUE; END IF;
  SELECT CASE WHEN c.status='completion_confirmed' THEN a.learner_user_id ELSE q.admin_user_id END,
   CASE WHEN c.status='resolved_refund' THEN 'refund' ELSE 'release' END INTO v_actor,v_outcome
  FROM tnm_private.lesson_completions c LEFT JOIN tnm_private.lesson_completion_assessments a ON a.lesson_id=c.lesson_id AND a.decision='approve'
  LEFT JOIN tnm_private.lesson_disputes d ON d.lesson_id=c.lesson_id
  LEFT JOIN tnm_private.lesson_dispute_decisions q ON q.dispute_id=d.id
  WHERE c.lesson_id=r.id;
  IF v_actor IS NULL THEN CONTINUE; END IF;
  PERFORM tnm_private.lesson_escrow_finalize(v_actor,r.id,v_outcome);
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
CREATE FUNCTION tnm_private.lesson_financial_window(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('classTeachingEndedAt',ended,'disputeDeadline',ended+interval '24 hours','settlementPolicy','class_end_plus_24_hours')
 FROM (SELECT tnm_private.class_teaching_ended_at(l.request_id) AS ended FROM public.lessons l
 WHERE l.id=p_lesson AND tnm_private.lesson_workflow_access(p_actor,l.id)) s
$$;
REVOKE ALL ON FUNCTION tnm_private.class_teaching_ended_at(uuid),tnm_private.lesson_escrow_finalize(uuid,uuid,text),
 tnm_private.finalize_due_lesson_escrows(integer),tnm_private.lesson_financial_window(uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.finalize_due_lesson_escrows(integer),tnm_private.lesson_financial_window(uuid,uuid),tnm_private.lesson_workflow(uuid,uuid,text,jsonb) TO tnm_backend;
COMMIT;
