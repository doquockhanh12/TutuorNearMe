BEGIN;
SET LOCAL lock_timeout='5s';

-- An obligation is the original Lesson plus the graded kind, never the
-- current upload or its revision. Replacement files do not create new cases.
CREATE FUNCTION tnm_private.lesson_material_appeal_obligations(p_lesson uuid)
RETURNS TABLE(subject_id uuid,kind text,deadline_at timestamptz,qualified boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT overlay(overlay(md5('class-material-appeal-v1:'||l.id::text||':'||k.kind)
    placing '5' from 13) placing '8' from 17)::uuid,k.kind,k.deadline_at,upload.qualified
  FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
  CROSS JOIN LATERAL tnm_private.class_material_obligation_state(l.request_id,statement_timestamp()) o
  CROSS JOIN LATERAL (VALUES ('lesson_material',o.main_deadline_at),('homework',o.supplements_deadline_at)) k(kind,deadline_at)
  LEFT JOIN tnm_private.class_terminations term ON term.request_id=l.request_id AND term.effective_at IS NOT NULL
  CROSS JOIN LATERAL (SELECT EXISTS (
      SELECT 1 FROM tnm_private.lesson_material_uploads u JOIN public.lesson_materials m ON m.id=u.id
        AND (m.lesson_id,m.uploaded_by,m.kind,m.size_bytes,m.sha256::text,m.created_at)
          =(u.lesson_id,u.uploaded_by,u.kind,u.size_bytes,u.sha256,u.ready_at)
      WHERE u.lesson_id=l.id AND u.uploaded_by=t.user_id AND u.kind=k.kind
        AND u.deadline_at=k.deadline_at AND u.ready_at<k.deadline_at
        AND (term.effective_at IS NULL OR u.ready_at<=term.effective_at)) AS qualified) upload
  WHERE l.id=p_lesson AND o.lesson_id=l.id AND o.obligation_state<>'cancelled_before_teaching'
    AND NOT tnm_private.class_termination_cancelled_lesson(l.request_id,l.id)
    AND (term.effective_at IS NULL OR k.deadline_at<=term.effective_at OR upload.qualified);
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_subjects(p_lesson uuid,p_request uuid)
RETURNS TABLE(request_id uuid,lesson_id uuid,issue_kind text,subject_id uuid,obligation_kind text,
  learner_id uuid,tutor_account_id uuid,deadline_at timestamptz,qualified boolean,closed_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT r.id,l.id,'learning_material',o.subject_id,o.kind,r.learner_id,t.user_id,o.deadline_at,o.qualified,c.closed_at
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id AND r.status='accepted'
  JOIN public.tutor_profiles t ON t.id=r.tutor_id
  CROSS JOIN LATERAL tnm_private.lesson_material_appeal_obligations(l.id) o
  LEFT JOIN tnm_private.class_financial_closeouts c ON c.request_id=r.id
  WHERE l.id=p_lesson AND l.tutor_id=r.tutor_id AND l.learner_id=r.learner_id
  UNION ALL
  SELECT r.id,l.id,'financial_calculation',x.id,NULL::text,r.learner_id,t.user_id,NULL::timestamptz,NULL::boolean,c.closed_at
  FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
  JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id AND f.status='bound'
    AND f.learner_id=r.learner_id AND f.tutor_user_id=t.user_id
  JOIN public.ledger_transactions x ON x.id=f.initial_transaction_id AND x.status='posted'
    AND x.transaction_type='escrow_hold' AND x.reference_type='wallet_staging_sandbox' AND x.reference_id=r.id
    AND x.idempotency_key='request-tuition-v1:hold:'||r.id::text AND x.currency='VND'
    AND x.metadata@>'{"namespace":"wallet-staging-v1","sandbox":true}'::jsonb
  JOIN tnm_private.class_financial_closeouts c ON c.request_id=r.id
  JOIN LATERAL (SELECT id FROM public.lessons l WHERE l.request_id=r.id AND l.tutor_id=r.tutor_id
    AND l.learner_id=r.learner_id ORDER BY l.starts_at DESC,l.id LIMIT 1) l ON true
  WHERE r.id=p_request AND r.status='accepted';
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_valid(p_case tnm_private.class_appeal_cases)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT p_case.issue_kind IN ('learning_material','financial_calculation') AND EXISTS (
    SELECT 1 FROM tnm_private.class_independent_appeal_subjects(p_case.lesson_id,p_case.request_id) s
    WHERE s.issue_kind=p_case.issue_kind AND s.subject_id=p_case.subject_id AND s.lesson_id=p_case.lesson_id
      AND s.request_id=p_case.request_id AND (
        (s.issue_kind='learning_material' AND NOT p_case.affects_class_totals
          AND p_case.responsible_role='tutor' AND p_case.responsible_account_id=s.tutor_account_id)
        OR (s.issue_kind='financial_calculation' AND p_case.affects_class_totals
          AND p_case.responsible_role IS NULL AND p_case.responsible_account_id IS NULL)));
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_verdict(p_case tnm_private.class_appeal_cases)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT d.outcome FROM tnm_private.class_appeal_decisions d
  WHERE tnm_private.class_independent_appeal_valid(p_case) AND p_case.finalized_at IS NOT NULL
    AND d.case_id=p_case.id AND d.phase=CASE WHEN p_case.reopened_at IS NULL THEN 'initial' ELSE 'final' END
    AND ((p_case.issue_kind='learning_material' AND d.outcome IN ('material_qualified','material_not_qualified'))
      OR (p_case.issue_kind='financial_calculation' AND d.outcome IN ('ledger_reconcile','ledger_no_discrepancy')));
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_subject_view(p_case tnm_private.class_appeal_cases)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE s.issue_kind WHEN 'learning_material' THEN jsonb_build_object('kind',s.obligation_kind,
      'deadlineAt',s.deadline_at,'qualifiedOnTime',s.qualified)
    ELSE jsonb_build_object('escrowHoldTransactionId',s.subject_id) END
  FROM tnm_private.class_independent_appeal_subjects(p_case.lesson_id,p_case.request_id) s
  WHERE p_case.issue_kind=s.issue_kind AND p_case.subject_id=s.subject_id AND tnm_private.class_independent_appeal_valid(p_case);
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_issues(p_actor uuid,p_lesson uuid,p_request uuid)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',s.subject_id,'code',s.issue_kind,'category',s.issue_kind,'issueKind',s.issue_kind,
    'subjectId',s.subject_id,'sourceId',CASE s.issue_kind WHEN 'learning_material' THEN s.lesson_id ELSE s.request_id END,
    'requestId',s.request_id,'lessonId',s.lesson_id,'obligationKind',s.obligation_kind,
    'obligationDeadlineAt',s.deadline_at,'qualifiedOnTime',s.qualified,'canonicalCaseId',c.id,
    'expectedRevision',coalesce(c.revision,1),'intakeDeadlineAt',s.closed_at+interval '24 hours')
  FROM tnm_private.class_independent_appeal_subjects(p_lesson,p_request) s
  LEFT JOIN tnm_private.class_appeal_cases c ON c.request_id=s.request_id AND c.issue_kind=s.issue_kind AND c.subject_id=s.subject_id
  WHERE p_actor::text=current_setting('tnm.actor_user_id',true) AND p_actor IN (s.learner_id,s.tutor_account_id)
    AND tnm_private.lesson_workflow_access(p_actor,s.lesson_id) AND c.resolved_at IS NULL
    AND (s.deadline_at IS NULL OR statement_timestamp()>=s.deadline_at)
    AND (s.closed_at IS NULL OR statement_timestamp()<s.closed_at+interval '24 hours')
    AND NOT EXISTS(SELECT 1 FROM tnm_private.class_financial_settlements x WHERE x.request_id=s.request_id)
  ORDER BY s.lesson_id,s.obligation_kind;
$$;

CREATE FUNCTION tnm_private.class_independent_appeal_anchor(p_actor uuid,p_source uuid,p_subject uuid,p_kind text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT s.lesson_id
  FROM tnm_private.class_independent_appeal_subjects(
    CASE WHEN p_kind='learning_material' THEN p_source END,
    CASE WHEN p_kind='financial_calculation' THEN p_source END) s
  WHERE s.issue_kind=p_kind AND s.subject_id=p_subject AND p_actor IN (s.learner_id,s.tutor_account_id)
    AND p_actor::text=current_setting('tnm.actor_user_id',true) AND tnm_private.lesson_workflow_access(p_actor,s.lesson_id);
$$;

CREATE FUNCTION tnm_private.submit_class_independent_appeal(p_actor uuid,p_session uuid,p_source uuid,p_subject uuid,p_kind text,p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  v_lesson uuid;
  v_request uuid;
  r public.tutoring_requests;
  s record;
  c tnm_private.class_appeal_cases;
  v_role text;
  v_now timestamptz;
  v_new boolean;
  v_ids uuid[];
  v_hashes text[];
  v_submission uuid;
BEGIN
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body-ARRAY['operationId','expectedRevision','reason','evidenceIds']<>'{}'::jsonb
    OR coalesce(p_body->>'operationId','')!~*'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
    OR coalesce(p_body->>'expectedRevision','')!~'^[1-9][0-9]{0,9}$'
    OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_body->>'reason')) NOT BETWEEN 20 AND 2000
    OR jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid class appeal input' USING ERRCODE='TF001';
  END IF;
  IF jsonb_array_length(p_body->'evidenceIds')>10 OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') ev(id)
    WHERE id IS NULL OR id!~*'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') THEN
    RAISE EXCEPTION 'Invalid class appeal evidence' USING ERRCODE='TF001';
  END IF;
  v_lesson:=tnm_private.class_independent_appeal_anchor(p_actor,p_source,p_subject,p_kind);
  IF v_lesson IS NULL THEN RAISE EXCEPTION 'Class appeal issue not found' USING ERRCODE='TF003'; END IF;
  SELECT l.request_id INTO v_request FROM public.lessons l WHERE l.id=v_lesson;
  SELECT source.* INTO s FROM tnm_private.class_independent_appeal_subjects(v_lesson,v_request) source
    WHERE source.issue_kind=p_kind AND source.subject_id=p_subject;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class appeal issue not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users WHERE id IN (s.learner_id,s.tutor_account_id) ORDER BY id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(v_request,false);
  SELECT source.* INTO s FROM tnm_private.class_independent_appeal_subjects(v_lesson,r.id) source
    WHERE source.issue_kind=p_kind AND source.subject_id=p_subject AND source.lesson_id=v_lesson;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class appeal issue not found' USING ERRCODE='TF003'; END IF;
  v_now:=clock_timestamp();
  SELECT a.role INTO v_role FROM tnm_private.auth_v5_session_lookup(p_session) a JOIN public.users u
    ON u.id=a.account_id AND u.status='active' AND u.role=a.role WHERE a.account_id=p_actor AND a.expires_at>v_now
    AND ((a.role='learner' AND p_actor=s.learner_id) OR (a.role='tutor' AND p_actor=s.tutor_account_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Appeal authorization required' USING ERRCODE='TF002'; END IF;
  IF (s.deadline_at IS NOT NULL AND v_now<s.deadline_at)
    OR (s.closed_at IS NOT NULL AND v_now>=s.closed_at+interval '24 hours')
    OR EXISTS(SELECT 1 FROM tnm_private.class_financial_settlements x WHERE x.request_id=r.id)
    OR EXISTS(SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE a.request_id=r.id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded'))) THEN
    RAISE EXCEPTION 'Class appeal window closed or not yet available' USING ERRCODE='TF004';
  END IF;
  v_ids:=ARRAY(SELECT id::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') ev(id));
  SELECT ARRAY(SELECT DISTINCT e.sha256::text FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
    WHERE e.id=ANY(v_ids) AND e.owner_user_id=p_actor AND e.status='ready' AND e.sha256~'^[a-f0-9]{64}$'
      AND (l.id=v_lesson OR (p_kind='financial_calculation' AND l.request_id=r.id)) ORDER BY e.sha256::text) INTO v_hashes;
  IF cardinality(v_ids)<>cardinality(v_hashes) THEN RAISE EXCEPTION 'Invalid class appeal evidence' USING ERRCODE='TF001'; END IF;
  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE request_id=r.id AND issue_kind=p_kind AND subject_id=p_subject FOR UPDATE;
  v_new:=NOT FOUND;
  IF c.resolved_at IS NOT NULL OR coalesce(c.revision,1)<>(p_body->>'expectedRevision')::numeric THEN
    RAISE EXCEPTION 'Class appeal is decided or its revision changed' USING ERRCODE='TF004';
  END IF;
  IF v_new THEN
    INSERT INTO tnm_private.class_appeal_cases(request_id,lesson_id,issue_kind,subject_id,responsible_account_id,responsible_role,
      affects_class_totals,queued_at,review_deadline_at)
    VALUES(r.id,v_lesson,p_kind,p_subject,CASE WHEN p_kind='learning_material' THEN s.tutor_account_id END,
      CASE WHEN p_kind='learning_material' THEN 'tutor' END,p_kind='financial_calculation',v_now,v_now+interval '24 hours') RETURNING * INTO c;
  ELSIF NOT tnm_private.class_independent_appeal_valid(c) THEN
    RAISE EXCEPTION 'Class appeal issue not found' USING ERRCODE='TF003';
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions a WHERE a.case_id=c.id AND a.actor_account_id=p_actor
    AND a.reason=btrim(p_body->>'reason') AND v_hashes=ARRAY(SELECT e.content_sha256 FROM tnm_private.class_appeal_submission_evidence e
      WHERE e.submission_id=a.id ORDER BY e.content_sha256)) THEN RAISE EXCEPTION 'Appeal submission already recorded' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.class_appeal_submissions(case_id,actor_account_id,actor_role,operation_id,submission_kind,submitted_at,reason)
    VALUES(c.id,p_actor,v_role,(p_body->>'operationId')::uuid,CASE WHEN v_new THEN 'initial' ELSE 'response' END,
      v_now,btrim(p_body->>'reason')) RETURNING id INTO v_submission;
  INSERT INTO tnm_private.class_appeal_submission_evidence(submission_id,evidence_id,content_sha256)
    SELECT v_submission,e.id,e.sha256 FROM tnm_private.lesson_evidence e WHERE e.id=ANY(v_ids);
  IF v_new THEN
    INSERT INTO public.notifications(recipient_id,type,title,body)
    VALUES(CASE v_role WHEN 'learner' THEN s.tutor_account_id ELSE s.learner_id END,'class_appeal_received',
      'Khiếu nại lớp học','Hồ sơ đã vào hàng đợi xem xét.');
  ELSE
    UPDATE tnm_private.class_appeal_cases SET revision=revision+1 WHERE id=c.id RETURNING * INTO c;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'class.independent_appeal.submit','class_appeal_case',c.id,
      jsonb_build_object('requestId',r.id,'subjectId',p_subject,'issueKind',p_kind,'submissionId',v_submission));
  RETURN jsonb_build_object('canonicalCaseId',c.id,'lessonId',v_lesson,'requestId',r.id,'issueKind',p_kind,
    'subjectId',p_subject,'status','open','revision',c.revision,'queuedAt',c.queued_at,'reviewDeadlineAt',c.review_deadline_at,
    'submissionId',v_submission);
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_material_appeal_obligations(uuid),tnm_private.class_independent_appeal_subjects(uuid,uuid),
  tnm_private.class_independent_appeal_valid(tnm_private.class_appeal_cases),tnm_private.class_independent_appeal_verdict(tnm_private.class_appeal_cases),
  tnm_private.class_independent_appeal_subject_view(tnm_private.class_appeal_cases),
  tnm_private.class_independent_appeal_issues(uuid,uuid,uuid),tnm_private.class_independent_appeal_anchor(uuid,uuid,uuid,text),
  tnm_private.submit_class_independent_appeal(uuid,uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_independent_appeal_issues(uuid,uuid,uuid),
  tnm_private.class_independent_appeal_anchor(uuid,uuid,uuid,text),
  tnm_private.submit_class_independent_appeal(uuid,uuid,uuid,uuid,text,jsonb) TO tnm_backend;

ALTER TABLE tnm_private.class_appeal_decisions DROP CONSTRAINT class_appeal_decisions_outcome_check,
  ADD CONSTRAINT class_appeal_decisions_outcome_check CHECK (outcome IN ('completed','not_completed','verified_absence','not_verified',
    'force_majeure','attendance_verified','attendance_rejected','termination_exempt','termination_chargeable',
    'material_qualified','material_not_qualified','ledger_reconcile','ledger_no_discrepancy'));

ALTER TABLE tnm_private.tutor_class_evaluations DROP CONSTRAINT tutor_class_evaluations_materials_max_points_check,
  ADD CONSTRAINT tutor_class_evaluations_materials_max_points_check CHECK (materials_max_points>=0);

CREATE FUNCTION tnm_private.class_appeal_evidence_matches(p_case tnm_private.class_appeal_cases,p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT tnm_private.class_termination_appeal_evidence_scoped(p_case,p_lesson)
    OR (p_case.issue_kind='financial_calculation' AND EXISTS(
      SELECT 1 FROM public.lessons l WHERE l.id=p_lesson AND l.request_id=p_case.request_id));
$$;

CREATE FUNCTION tnm_private.route_final_ledger_appeal_to_reconciliation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF tnm_private.class_independent_appeal_verdict(NEW) IS DISTINCT FROM 'ledger_reconcile' THEN RETURN NEW; END IF;
  INSERT INTO tnm_private.class_settlement_worker_retries AS retry
    (request_id,failure_count,retry_at,reconciliation_required,last_sqlstate,updated_at)
  VALUES(NEW.request_id,1,NULL,true,'TF019',clock_timestamp())
  ON CONFLICT (request_id) DO UPDATE SET retry_at=NULL,reconciliation_required=true,
    last_sqlstate='TF019',updated_at=EXCLUDED.updated_at;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(NULL,'class.settlement.reconciliation_required','tutoring_requests',NEW.request_id,
    jsonb_build_object('databaseCode','TF019','reason','final_ledger_calculation_appeal',
      'caseId',NEW.id,'escrowHoldTransactionId',NEW.subject_id));
  INSERT INTO public.notifications(recipient_id,type,title,body)
  SELECT u.id,'class_settlement_reconciliation','Lớp học cần đối soát',
    'Khiếu nại phép tính Ledger đã được chốt và chuyển đối soát tài chính.'
  FROM public.users u WHERE u.role='admin' AND u.status='active';
  RETURN NEW;
END $$;
CREATE TRIGGER route_final_ledger_appeal_to_reconciliation
  AFTER UPDATE OF finalized_at ON tnm_private.class_appeal_cases FOR EACH ROW
  WHEN (OLD.finalized_at IS NULL AND NEW.finalized_at IS NOT NULL AND NEW.issue_kind='financial_calculation')
  EXECUTE FUNCTION tnm_private.route_final_ledger_appeal_to_reconciliation();

CREATE FUNCTION tnm_private.canonical_lesson_material_points(p_lesson uuid)
RETURNS TABLE(points integer,max_points integer) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH grades AS (
    SELECT o.kind,o.deadline_at,o.qualified,tnm_private.class_independent_appeal_verdict(c) AS verdict,
      least(statement_timestamp(),coalesce(term.effective_at,statement_timestamp())) AS as_of
    FROM public.lessons l CROSS JOIN LATERAL tnm_private.lesson_material_appeal_obligations(l.id) o
    LEFT JOIN tnm_private.class_appeal_cases c ON c.request_id=l.request_id AND c.lesson_id=l.id
      AND c.issue_kind='learning_material' AND c.subject_id=o.subject_id
    LEFT JOIN tnm_private.class_terminations term ON term.request_id=l.request_id AND term.effective_at IS NOT NULL
    WHERE l.id=p_lesson
  ), scored AS (
    SELECT CASE WHEN verdict='material_qualified' THEN true WHEN verdict='material_not_qualified' THEN false ELSE qualified END AS qualified
    FROM grades WHERE deadline_at<=as_of OR qualified OR verdict IS NOT NULL
  )
  SELECT (count(*) FILTER (WHERE qualified)*5)::integer,(count(*)*5)::integer FROM scored
  HAVING EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows WHERE lesson_id=p_lesson);
$$;
REVOKE ALL ON FUNCTION tnm_private.class_appeal_evidence_matches(tnm_private.class_appeal_cases,uuid),
  tnm_private.route_final_ledger_appeal_to_reconciliation(),tnm_private.canonical_lesson_material_points(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION pg_temp.patch_independent_appeals(p_target regprocedure,p_old text,p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_target),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_old,''))<>length(p_old) THEN
    RAISE EXCEPTION 'Unexpected independent appeal contract for %: %',p_target,left(p_old,90);
  END IF;
  EXECUTE replace(definition,p_old,p_new);
END $$;

SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$'termination_exempt','termination_chargeable')))$old$,
  $new$'termination_exempt','termination_chargeable','material_qualified','material_not_qualified','ledger_reconcile','ledger_no_discrepancy')))$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$    OR issue_kind='termination'$old$,
  $new$    OR issue_kind IN ('termination','learning_material','financial_calculation')$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$    OR (c.issue_kind='termination' AND NOT tnm_private.class_termination_appeal_valid(c))$old$,
  $new$    OR (c.issue_kind='termination' AND NOT tnm_private.class_termination_appeal_valid(c))
    OR (c.issue_kind IN ('learning_material','financial_calculation') AND NOT tnm_private.class_independent_appeal_valid(c))$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$    OR (c.issue_kind='termination' AND p_body->>'outcome' NOT IN ('termination_exempt','termination_chargeable'))$old$,
  $new$    OR (c.issue_kind='termination' AND p_body->>'outcome' NOT IN ('termination_exempt','termination_chargeable'))
    OR (c.issue_kind='learning_material' AND p_body->>'outcome' NOT IN ('material_qualified','material_not_qualified'))
    OR (c.issue_kind='financial_calculation' AND p_body->>'outcome' NOT IN ('ledger_reconcile','ledger_no_discrepancy'))$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$tnm_private.class_termination_appeal_evidence_scoped(c,e.lesson_id)$old$,
  $new$tnm_private.class_appeal_evidence_matches(c,e.lesson_id)$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$(c.issue_kind='absence' OR p_body->>'outcome'='termination_exempt')$old$,
  $new$(c.issue_kind IN ('absence','learning_material') OR p_body->>'outcome'='termination_exempt')$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$WHEN 'termination' THEN 'class.termination_appeal.'$old$,
  $new$WHEN 'termination' THEN 'class.termination_appeal.' WHEN 'learning_material' THEN 'lesson.material_appeal.'
    WHEN 'financial_calculation' THEN 'class.ledger_appeal.'$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',
  $old$WHEN 'termination' THEN 'class_termination_appeal_decided' ELSE 'lesson_teaching_appeal_decided' END,$old$,
  $new$WHEN 'termination' THEN 'class_termination_appeal_decided' WHEN 'learning_material' THEN 'lesson_material_appeal_decided'
      WHEN 'financial_calculation' THEN 'class_ledger_appeal_decided' ELSE 'lesson_teaching_appeal_decided' END,$new$);

DO $migration$
DECLARE target regprocedure;
BEGIN
  FOREACH target IN ARRAY ARRAY['tnm_private.canonical_teaching_appeal_read(uuid,uuid,uuid)'::regprocedure,
    'tnm_private.canonical_teaching_appeal_queue(uuid)'::regprocedure,'tnm_private.class_appeal_participant_refs(uuid)'::regprocedure] LOOP
    PERFORM pg_temp.patch_independent_appeals(target,$old$OR tnm_private.class_termination_appeal_valid(c))$old$,
      $new$OR tnm_private.class_termination_appeal_valid(c) OR tnm_private.class_independent_appeal_valid(c))$new$);
  END LOOP;
END $migration$;
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_read(uuid,uuid,uuid)',
  $old$'issueKind',c.issue_kind,'subjectRole',c.responsible_role,'subjectId',c.subject_id,$old$,
  $new$'issueKind',c.issue_kind,'subjectRole',c.responsible_role,'subjectId',c.subject_id,
    'independentSubject',tnm_private.class_independent_appeal_subject_view(c),$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_teaching_appeal_queue(uuid)',
  $old$c.issue_kind IN ('absence','attendance','termination')$old$,
  $new$c.issue_kind IN ('absence','attendance','termination','learning_material','financial_calculation')$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.canonical_class_appeal_evidence(uuid,uuid,uuid)',
  $old$tnm_private.class_termination_appeal_evidence_scoped(c,e.lesson_id)$old$,
  $new$tnm_private.class_appeal_evidence_matches(c,e.lesson_id)$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.finalize_due_teaching_appeals()',
  $old$) OR tnm_private.class_termination_appeal_valid(c))$old$,
  $new$) OR tnm_private.class_termination_appeal_valid(c) OR tnm_private.class_independent_appeal_valid(c))$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.finalize_due_teaching_appeals()',
  $old$      OR (tnm_private.class_termination_appeal_valid(candidate)$old$,
  $new$      OR (tnm_private.class_independent_appeal_valid(candidate) AND (
        (candidate.issue_kind='learning_material' AND d.outcome IN ('material_qualified','material_not_qualified'))
        OR (candidate.issue_kind='financial_calculation' AND d.outcome IN ('ledger_reconcile','ledger_no_discrepancy'))))
      OR (tnm_private.class_termination_appeal_valid(candidate)$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.finalize_due_teaching_appeals()',
  $old$WHEN 'termination' THEN 'class.termination_appeal.finalize_original'$old$,
  $new$WHEN 'termination' THEN 'class.termination_appeal.finalize_original'
    WHEN 'learning_material' THEN 'lesson.material_appeal.finalize_original'
    WHEN 'financial_calculation' THEN 'class.ledger_appeal.finalize_original'$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.class_settlement_post_clean(uuid)',
  $old$OR tnm_private.class_termination_appeal_verdict(c) IS NOT NULL,false))$old$,
  $new$OR tnm_private.class_termination_appeal_verdict(c) IS NOT NULL
        OR tnm_private.class_independent_appeal_verdict(c) IN ('material_qualified','material_not_qualified','ledger_no_discrepancy'),false))$new$);

SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$v_points integer; v_ratings$old$,$new$v_points integer; v_material_max integer; v_ratings$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$  SELECT l.*,a.recorded_at AS check_in,$old$,
  $new$  SELECT l.*,a.recorded_at AS check_in,grade.points AS material_points,grade.max_points AS material_max,$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$ORDER BY recorded_at,id LIMIT 1) a ON true
  WHERE l.request_id=p_request$old$,
  $new$ORDER BY recorded_at,id LIMIT 1) a ON true
  LEFT JOIN LATERAL tnm_private.canonical_lesson_material_points(l.id) grade ON true
  WHERE l.request_id=p_request$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$  COALESCE(sum(CASE WHEN material AND homework THEN 10 WHEN material OR homework THEN 5 ELSE 0 END),0)::integer,$old$,
  $new$  COALESCE(sum(coalesce(material_points,CASE WHEN material AND homework THEN 10 WHEN material OR homework THEN 5 ELSE 0 END)),0)::integer,
  COALESCE(sum(coalesce(material_max,10)),0)::integer,$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$v_total,v_early,v_late,v_points,v_ratings$old$,$new$v_total,v_early,v_late,v_points,v_material_max,v_ratings$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$CASE WHEN v_ratings>0 THEN v_rating_sum/v_ratings END,v_points,v_total*10,$old$,
  $new$CASE WHEN v_ratings>0 THEN v_rating_sum/v_ratings END,v_points,v_material_max,$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$'materialsMaxPoints',v_total*10$old$,$new$'materialsMaxPoints',v_material_max$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$v_early*5>v_total*4,v_points*10>=v_total*90$old$,
  $new$v_early*5>v_total*4,v_material_max>0 AND v_points*10>=v_material_max*9$new$);
SELECT pg_temp.patch_independent_appeals('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',
  $old$'dedicatedBadge',v_terminal AND v_points*10>=v_total*90$old$,
  $new$'dedicatedBadge',v_terminal AND v_material_max>0 AND v_points*10>=v_material_max*9$new$);

DROP FUNCTION pg_temp.patch_independent_appeals(regprocedure,text,text);
COMMIT;
