BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.class_termination_financial_audits (
  termination_id uuid PRIMARY KEY REFERENCES tnm_private.class_terminations(id) ON DELETE RESTRICT,
  admin_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  audited_at timestamptz NOT NULL,
  exempt boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  evidence_ids uuid[] NOT NULL CHECK (cardinality(evidence_ids) <= 10 AND array_position(evidence_ids,NULL) IS NULL),
  CHECK (NOT exempt OR cardinality(evidence_ids)>0)
);
ALTER TABLE tnm_private.class_termination_financial_audits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_termination_financial_audits
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE TRIGGER class_termination_financial_audit_immutable
  BEFORE UPDATE OR DELETE ON tnm_private.class_termination_financial_audits
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

CREATE FUNCTION tnm_private.class_termination_cancelled_lesson(p_request uuid,p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.class_terminations term
    JOIN public.lessons l ON l.request_id=term.request_id AND l.id=p_lesson
    JOIN public.lesson_cancellations k ON k.lesson_id=l.id AND k.class_termination_id=term.id
    JOIN public.confirmed_schedule_slots s ON s.id=l.confirmed_schedule_slot_id AND s.request_id=l.request_id
    WHERE term.request_id=p_request AND term.effective_at<term.voluntary_cutoff
      AND (
        (term.responded_at BETWEEN term.requested_at AND term.response_deadline
          AND term.responded_at<=term.effective_at AND term.agreed IS NOT NULL)
        OR (term.agreed IS NULL AND term.responded_at IS NULL AND term.effective_at>term.response_deadline)
      )
      AND l.status='cancelled' AND k.absence_notice_id IS NULL AND k.cancelled_at=term.effective_at
      AND k.cancelled_by_role='system' AND k.cancellation_code='system_cancelled' AND k.reason='class_terminated'
      AND k.cancelled_at<l.starts_at AND s.status='cancelled' AND s.cancelled_at=k.cancelled_at
      AND s.cancellation_reason='class_terminated'
  );
$$;

CREATE FUNCTION tnm_private.class_unilateral_termination_audit(
  p_actor uuid,p_session uuid,p_request uuid,p_exempt boolean,p_reason text,p_evidence_ids uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  term tnm_private.class_terminations;
  v_tutor uuid;
  v_audit tnm_private.class_termination_financial_audits;
  v_time timestamptz;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Termination audit authorization required' USING ERRCODE='CT002';
  END IF;
  IF p_exempt IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 2000
    OR p_evidence_ids IS NULL OR cardinality(p_evidence_ids)>10
    OR (p_exempt AND cardinality(p_evidence_ids)=0) THEN
    RAISE EXCEPTION 'Invalid termination audit' USING ERRCODE='CT001';
  END IF;
  SELECT * INTO r FROM public.tutoring_requests WHERE id=p_request;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Class not found' USING ERRCODE='CT004'; END IF;
  SELECT user_id INTO v_tutor FROM public.tutor_profiles WHERE id=r.tutor_id;
  PERFORM 1 FROM public.users WHERE id IN (r.learner_id,v_tutor,p_actor) ORDER BY id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(p_request,false);
  v_time:=clock_timestamp();
  IF NOT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) a
    WHERE a.account_id=p_actor AND a.role='admin' AND a.expires_at>v_time
  ) OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Termination audit authorization required' USING ERRCODE='CT002';
  END IF;
  SELECT * INTO term FROM tnm_private.class_terminations k WHERE k.request_id=p_request FOR UPDATE;
  IF r.status <> 'accepted' OR term.effective_at IS NULL OR term.agreed IS TRUE
    OR NOT coalesce(tnm_private.canonical_bound_funding_valid(p_request),false)
    OR NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=p_request
      AND tnm_private.class_termination_cancelled_lesson(p_request,l.id))
    OR EXISTS (SELECT 1 FROM tnm_private.class_termination_financial_audits a WHERE a.termination_id=term.id)
    OR EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c WHERE c.request_id=p_request) THEN
    RAISE EXCEPTION 'Termination audit is unavailable or already recorded' USING ERRCODE='CT008';
  END IF;
  IF cardinality(p_evidence_ids)<>(SELECT count(DISTINCT e.sha256)
    FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
    WHERE e.id=ANY(p_evidence_ids) AND l.request_id=p_request AND e.status='ready'
      AND e.sha256 ~ '^[a-f0-9]{64}$' AND e.owner_user_id IN (r.learner_id,v_tutor)) THEN
    RAISE EXCEPTION 'Invalid termination audit evidence' USING ERRCODE='CT001';
  END IF;
  INSERT INTO tnm_private.class_termination_financial_audits
    (termination_id,admin_account_id,audited_at,exempt,reason,evidence_ids)
  VALUES (term.id,p_actor,v_time,p_exempt,btrim(p_reason),p_evidence_ids)
  RETURNING * INTO v_audit;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES (p_actor,'class.termination.audit','class_termination',term.id,
      jsonb_build_object('requestId',p_request,'exempt',p_exempt,'auditedAt',v_time));
  INSERT INTO public.notifications(recipient_id,type,title,body)
    SELECT participant,'class_termination_audited','Kết quả kiểm toán chấm dứt lớp',
      'Kết quả xét miễn phạt đã có. Bạn có thể xem và khiếu nại trong hồ sơ lớp.'
    FROM unnest(ARRAY[r.learner_id,v_tutor]) participant;
  RETURN jsonb_build_object('requestId',p_request,'terminationId',v_audit.termination_id,
    'auditedAt',v_audit.audited_at,'exempt',v_audit.exempt,'reason',v_audit.reason,'evidenceIds',v_audit.evidence_ids);
END $$;

REVOKE ALL ON FUNCTION tnm_private.class_termination_cancelled_lesson(uuid,uuid),
  tnm_private.class_unilateral_termination_audit(uuid,uuid,uuid,boolean,text,uuid[])
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_unilateral_termination_audit(uuid,uuid,uuid,boolean,text,uuid[]) TO tnm_backend;

CREATE FUNCTION tnm_private.class_termination_appeal_subject(p_request uuid)
RETURNS TABLE(termination_id uuid,anchor_lesson_id uuid,requested_by uuid,requested_role text,
  learner_id uuid,tutor_account_id uuid,audited_at timestamptz,exempt boolean,audit_reason text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT term.id,anchor.id,term.requested_by,term.requested_role,r.learner_id,t.user_id,a.audited_at,a.exempt,a.reason
  FROM tnm_private.class_terminations term
  JOIN public.tutoring_requests r ON r.id=term.request_id AND r.status='accepted'
  JOIN public.tutor_profiles t ON t.id=r.tutor_id
  JOIN tnm_private.class_termination_financial_audits a ON a.termination_id=term.id
  JOIN LATERAL (
    SELECT l.id FROM public.lessons l WHERE l.request_id=r.id AND l.learner_id=r.learner_id AND l.tutor_id=r.tutor_id
    ORDER BY l.starts_at DESC,l.id LIMIT 1
  ) anchor ON true
  WHERE term.request_id=p_request AND term.effective_at IS NOT NULL AND term.agreed IS DISTINCT FROM true
    AND term.requested_by=CASE term.requested_role WHEN 'learner' THEN r.learner_id WHEN 'tutor' THEN t.user_id END;
$$;

CREATE FUNCTION tnm_private.class_termination_appeal_valid(p_case tnm_private.class_appeal_cases)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT p_case.issue_kind='termination' AND p_case.affects_class_totals AND EXISTS (
    SELECT 1 FROM tnm_private.class_termination_appeal_subject(p_case.request_id) s
    WHERE s.termination_id=p_case.subject_id AND s.anchor_lesson_id=p_case.lesson_id
      AND s.requested_by=p_case.responsible_account_id AND s.requested_role=p_case.responsible_role
  );
$$;

CREATE FUNCTION tnm_private.class_termination_appeal_verdict(p_case tnm_private.class_appeal_cases)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT d.outcome FROM tnm_private.class_appeal_decisions d
  WHERE tnm_private.class_termination_appeal_valid(p_case) AND p_case.finalized_at IS NOT NULL
    AND d.case_id=p_case.id AND d.phase=CASE WHEN p_case.reopened_at IS NULL THEN 'initial' ELSE 'final' END
    AND d.outcome IN ('termination_exempt','termination_chargeable');
$$;

CREATE FUNCTION tnm_private.class_termination_appeal_evidence_scoped(
  p_case tnm_private.class_appeal_cases,p_lesson uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT p_case.lesson_id=p_lesson OR (p_case.issue_kind='termination' AND EXISTS (
    SELECT 1 FROM public.lessons l WHERE l.id=p_lesson AND l.request_id=p_case.request_id
  ));
$$;

CREATE FUNCTION tnm_private.class_termination_appeal_issue(p_actor uuid,p_request uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',s.termination_id,'code','class_termination','category','termination',
    'created_at',s.audited_at,'issueKind','termination','subjectId',s.termination_id,
    'requestId',p_request,'lessonId',s.anchor_lesson_id,'canonicalCaseId',c.id,
    'revision',coalesce(c.revision,1),'exempt',s.exempt,'auditReason',s.audit_reason,
    'intakeDeadlineAt',closeout.closed_at+interval '24 hours')
  FROM tnm_private.class_termination_appeal_subject(p_request) s
  LEFT JOIN tnm_private.class_appeal_cases c ON c.request_id=p_request AND c.issue_kind='termination' AND c.subject_id=s.termination_id
    AND c.responsible_account_id=s.requested_by AND c.responsible_role=s.requested_role
  LEFT JOIN tnm_private.class_financial_closeouts closeout ON closeout.request_id=p_request
  WHERE p_actor::text=current_setting('tnm.actor_user_id',true) AND p_actor IN (s.learner_id,s.tutor_account_id)
    AND tnm_private.lesson_workflow_access(p_actor,s.anchor_lesson_id)
    AND c.resolved_at IS NULL
    AND (closeout.closed_at IS NULL OR statement_timestamp()<closeout.closed_at+interval '24 hours')
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements f WHERE f.request_id=p_request);
$$;

CREATE FUNCTION tnm_private.class_termination_appeal_lesson(p_actor uuid,p_termination uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT s.anchor_lesson_id FROM tnm_private.class_terminations term
  CROSS JOIN LATERAL tnm_private.class_termination_appeal_subject(term.request_id) s
  WHERE term.id=p_termination AND s.termination_id=term.id AND p_actor IN (s.learner_id,s.tutor_account_id)
    AND p_actor::text=current_setting('tnm.actor_user_id',true)
    AND tnm_private.lesson_workflow_access(p_actor,s.anchor_lesson_id);
$$;

CREATE FUNCTION tnm_private.submit_class_termination_appeal(
  p_actor uuid,p_session uuid,p_termination uuid,p_body jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  subject record;
  candidate tnm_private.class_appeal_cases;
  v_role text;
  v_time timestamptz;
  v_ids uuid[];
  v_hashes text[];
  v_submission uuid;
  v_created boolean;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) THEN
    RAISE EXCEPTION 'Participant authorization required' USING ERRCODE='TF002';
  END IF;
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body-ARRAY['operationId','expectedRevision','reason','evidenceIds'] <> '{}'::jsonb
    OR coalesce(p_body->>'operationId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
    OR coalesce(p_body->>'expectedRevision','') !~ '^[1-9][0-9]{0,9}$'
    OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000
    OR jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid termination appeal input' USING ERRCODE='TF001';
  END IF;
  IF jsonb_array_length(p_body->'evidenceIds') NOT BETWEEN 1 AND 10 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value)
    WHERE value IS NULL OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  ) THEN RAISE EXCEPTION 'Invalid termination appeal evidence' USING ERRCODE='TF001'; END IF;

  SELECT term.request_id,s.* INTO subject FROM tnm_private.class_terminations term
    CROSS JOIN LATERAL tnm_private.class_termination_appeal_subject(term.request_id) s
    WHERE term.id=p_termination AND s.termination_id=term.id AND p_actor IN (s.learner_id,s.tutor_account_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Termination not found' USING ERRCODE='TF003'; END IF;
  PERFORM 1 FROM public.users WHERE id IN (subject.learner_id,subject.tutor_account_id) ORDER BY id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(subject.request_id,false);
  SELECT r.id AS request_id,s.* INTO subject FROM tnm_private.class_termination_appeal_subject(r.id) s
    WHERE s.termination_id=p_termination AND p_actor IN (s.learner_id,s.tutor_account_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Termination not found' USING ERRCODE='TF003'; END IF;
  v_time:=clock_timestamp();
  SELECT s.role INTO v_role FROM tnm_private.auth_v5_session_lookup(p_session) s JOIN public.users u ON u.id=s.account_id
    WHERE s.account_id=p_actor AND u.role=s.role AND u.status='active' AND s.expires_at>v_time
      AND ((s.role='learner' AND p_actor=subject.learner_id) OR (s.role='tutor' AND p_actor=subject.tutor_account_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Participant authorization required' USING ERRCODE='TF002'; END IF;
  IF NOT coalesce(tnm_private.canonical_bound_funding_valid(r.id),false)
    OR EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements f WHERE f.request_id=r.id)
    OR EXISTS (SELECT 1 FROM tnm_private.class_financial_closeouts c
      WHERE c.request_id=r.id AND v_time>=c.closed_at+interval '24 hours') THEN
    RAISE EXCEPTION 'Termination appeal is closed or related escrow is final' USING ERRCODE='TF004';
  END IF;
  v_ids:=ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value));
  SELECT ARRAY(SELECT DISTINCT e.sha256::text FROM tnm_private.lesson_evidence e JOIN public.lessons l ON l.id=e.lesson_id
    WHERE e.id=ANY(v_ids) AND l.request_id=r.id AND e.owner_user_id=p_actor AND e.status='ready'
      AND e.sha256 ~ '^[a-f0-9]{64}$' ORDER BY e.sha256::text) INTO v_hashes;
  IF cardinality(v_ids)<>cardinality(v_hashes) THEN RAISE EXCEPTION 'Invalid termination appeal evidence' USING ERRCODE='TF001'; END IF;
  SELECT * INTO candidate FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.issue_kind='termination'
    AND c.subject_id=p_termination AND c.responsible_account_id=subject.requested_by AND c.responsible_role=subject.requested_role FOR UPDATE;
  v_created:=NOT FOUND;
  IF candidate.resolved_at IS NOT NULL OR coalesce(candidate.revision,1)<>(p_body->>'expectedRevision')::numeric THEN
    RAISE EXCEPTION 'Termination appeal is closed or has changed' USING ERRCODE='TF004';
  END IF;
  IF v_created THEN
    INSERT INTO tnm_private.class_appeal_cases(request_id,lesson_id,issue_kind,subject_id,responsible_account_id,responsible_role,
      affects_class_totals,queued_at,review_deadline_at)
    VALUES(r.id,subject.anchor_lesson_id,'termination',p_termination,subject.requested_by,subject.requested_role,
      true,v_time,v_time+interval '24 hours') RETURNING * INTO candidate;
  ELSIF NOT tnm_private.class_termination_appeal_valid(candidate) THEN
    RAISE EXCEPTION 'Termination appeal is unavailable' USING ERRCODE='TF004';
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s WHERE s.case_id=candidate.id AND s.actor_account_id=p_actor
    AND s.reason=btrim(p_body->>'reason') AND v_hashes=ARRAY(SELECT e.content_sha256 FROM tnm_private.class_appeal_submission_evidence e
      WHERE e.submission_id=s.id ORDER BY e.content_sha256)) THEN
    RAISE EXCEPTION 'Appeal submission already recorded' USING ERRCODE='TF004';
  END IF;
  INSERT INTO tnm_private.class_appeal_submissions(case_id,actor_account_id,actor_role,operation_id,submission_kind,submitted_at,reason)
  VALUES(candidate.id,p_actor,v_role,(p_body->>'operationId')::uuid,CASE WHEN v_created THEN 'initial' ELSE 'response' END,
    v_time,btrim(p_body->>'reason')) RETURNING id INTO v_submission;
  INSERT INTO tnm_private.class_appeal_submission_evidence(submission_id,evidence_id,content_sha256)
    SELECT v_submission,e.id,e.sha256 FROM tnm_private.lesson_evidence e WHERE e.id=ANY(v_ids);
  IF v_created THEN
    INSERT INTO public.notifications(recipient_id,type,title,body)
    VALUES(CASE v_role WHEN 'learner' THEN subject.tutor_account_id ELSE subject.learner_id END,
      'class_termination_appeal_received','Khiếu nại chấm dứt lớp','Khiếu nại đã được đưa vào hàng đợi xem xét.');
  ELSE
    UPDATE tnm_private.class_appeal_cases SET revision=revision+1 WHERE id=candidate.id RETURNING * INTO candidate;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'class.termination_appeal.submit','class_appeal_case',candidate.id,
    jsonb_build_object('terminationId',p_termination,'requestId',r.id,'submissionId',v_submission));
  RETURN jsonb_build_object('canonicalCaseId',candidate.id,'lessonId',candidate.lesson_id,'requestId',r.id,'issueKind','termination',
    'subjectId',p_termination,'status','open','revision',candidate.revision,'queuedAt',candidate.queued_at,
    'reviewDeadlineAt',candidate.review_deadline_at,'submissionId',v_submission);
END $$;

ALTER TABLE tnm_private.class_appeal_decisions DROP CONSTRAINT class_appeal_decisions_outcome_check,
  ADD CONSTRAINT class_appeal_decisions_outcome_check CHECK (outcome IN ('completed','not_completed','verified_absence',
    'not_verified','force_majeure','attendance_verified','attendance_rejected','termination_exempt','termination_chargeable'));

REVOKE ALL ON FUNCTION tnm_private.class_termination_appeal_subject(uuid),
  tnm_private.class_termination_appeal_valid(tnm_private.class_appeal_cases),
  tnm_private.class_termination_appeal_verdict(tnm_private.class_appeal_cases),
  tnm_private.class_termination_appeal_evidence_scoped(tnm_private.class_appeal_cases,uuid),
  tnm_private.class_termination_appeal_issue(uuid,uuid),tnm_private.class_termination_appeal_lesson(uuid,uuid),
  tnm_private.submit_class_termination_appeal(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_termination_appeal_issue(uuid,uuid),
  tnm_private.class_termination_appeal_lesson(uuid,uuid),tnm_private.submit_class_termination_appeal(uuid,uuid,uuid,jsonb) TO tnm_backend;

-- Preserve the existing shared case lifecycle and alter only the allowlists and evidence scope.
CREATE FUNCTION pg_temp.extend_termination_contract(p_function regprocedure,p_fragments text[][])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_definition text:=replace(pg_get_functiondef(p_function),chr(13),'');
  v_patch text[];
BEGIN
  FOREACH v_patch SLICE 1 IN ARRAY p_fragments LOOP
    IF position(v_patch[1] IN v_definition)=0 THEN
      RAISE EXCEPTION 'Termination contract does not match %: %',p_function,left(v_patch[1],160);
    END IF;
    v_definition:=replace(v_definition,v_patch[1],v_patch[2]);
  END LOOP;
  EXECUTE v_definition;
END $$;

SELECT pg_temp.extend_termination_contract('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',ARRAY[
  ARRAY[$source$'attendance_verified','attendance_rejected')))$source$,
        $new$'attendance_verified','attendance_rejected','termination_exempt','termination_chargeable')))$new$],
  ARRAY[$source$    OR (issue_kind='attendance' AND responsible_role='tutor' AND responsible_account_id IS NOT NULL)$source$,
        $new$    OR (issue_kind='attendance' AND responsible_role='tutor' AND responsible_account_id IS NOT NULL)
    OR issue_kind='termination'$new$],
  ARRAY[$source$      CASE c.responsible_role WHEN 'learner' THEN learner_account WHEN 'tutor' THEN tutor_account END)
  THEN$source$,
        $new$      CASE c.responsible_role WHEN 'learner' THEN learner_account WHEN 'tutor' THEN tutor_account END)
    OR (c.issue_kind='termination' AND NOT tnm_private.class_termination_appeal_valid(c))
  THEN$new$],
  ARRAY[$source$    OR (c.issue_kind='attendance' AND p_body->>'outcome' NOT IN ('attendance_verified','attendance_rejected'))$source$,
        $new$    OR (c.issue_kind='attendance' AND p_body->>'outcome' NOT IN ('attendance_verified','attendance_rejected'))
    OR (c.issue_kind='termination' AND p_body->>'outcome' NOT IN ('termination_exempt','termination_chargeable'))$new$],
  ARRAY[$source$e.lesson_id = c.lesson_id AND e.status = 'ready'$source$,
        $new$tnm_private.class_termination_appeal_evidence_scoped(c,e.lesson_id) AND e.status = 'ready'$new$],
  ARRAY[$source$OR (c.issue_kind='absence' AND p_action IN ('initial','final') AND cardinality(evidence_ids)=0)$source$,
        $new$OR ((c.issue_kind='absence' OR p_body->>'outcome'='termination_exempt')
        AND p_action IN ('initial','final') AND cardinality(evidence_ids)=0)$new$],
  ARRAY[$source$WHEN 'attendance' THEN 'lesson.attendance_appeal.'$source$,
        $new$WHEN 'attendance' THEN 'lesson.attendance_appeal.' WHEN 'termination' THEN 'class.termination_appeal.'$new$],
  ARRAY[$source$WHEN 'attendance' THEN 'lesson_attendance_appeal_decided' ELSE 'lesson_teaching_appeal_decided' END, 'Kết quả khiếu nại buổi học',$source$,
        $new$WHEN 'attendance' THEN 'lesson_attendance_appeal_decided'
      WHEN 'termination' THEN 'class_termination_appeal_decided' ELSE 'lesson_teaching_appeal_decided' END,
      CASE WHEN c.issue_kind='termination' THEN 'Kết quả khiếu nại chấm dứt lớp' ELSE 'Kết quả khiếu nại buổi học' END,$new$],
  ARRAY[$source$ELSE 'Đã có quyết định cuối cùng cho khiếu nại buổi học.' END$source$,
        $new$ELSE 'Đã có quyết định cuối cùng cho khiếu nại.' END$new$],
  ARRAY[$source$'queuedAt', c.queued_at, 'reviewDeadlineAt'$source$,
        $new$'requestId', c.request_id, 'issueKind', c.issue_kind, 'queuedAt', c.queued_at, 'reviewDeadlineAt'$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.canonical_teaching_appeal_read(uuid,uuid,uuid)',ARRAY[
  ARRAY[$source$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL))$source$,
        $new$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL)
      OR tnm_private.class_termination_appeal_valid(c))$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.canonical_teaching_appeal_queue(uuid)',ARRAY[
  ARRAY[$source$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL))$source$,
        $new$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL)
      OR tnm_private.class_termination_appeal_valid(c))$new$],
  ARRAY[$source$c.issue_kind IN ('absence','attendance')$source$,$new$c.issue_kind IN ('absence','attendance','termination')$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.class_appeal_participant_refs(uuid)',ARRAY[
  ARRAY[$source$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL))$source$,
        $new$OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL)
      OR tnm_private.class_termination_appeal_valid(c))$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.canonical_class_appeal_evidence(uuid,uuid,uuid)',ARRAY[
  ARRAY[$source$c.id=p_case AND c.lesson_id=e.lesson_id$source$,$new$c.id=p_case AND tnm_private.class_termination_appeal_evidence_scoped(c,e.lesson_id)$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.finalize_due_teaching_appeals()',ARRAY[
  ARRAY[$source$    ))
    AND c.reopened_at IS NULL$source$,
        $new$    ) OR tnm_private.class_termination_appeal_valid(c))
    AND c.reopened_at IS NULL$new$],
  ARRAY[$source$      OR (candidate.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(candidate)=ANY(d.evidence_ids)$source$,
        $new$      OR (tnm_private.class_termination_appeal_valid(candidate) AND d.outcome IN ('termination_exempt','termination_chargeable'))
      OR (candidate.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(candidate)=ANY(d.evidence_ids)$new$],
  ARRAY[$source$WHEN 'attendance' THEN 'lesson.attendance_appeal.finalize_original'$source$,
        $new$WHEN 'attendance' THEN 'lesson.attendance_appeal.finalize_original'
    WHEN 'termination' THEN 'class.termination_appeal.finalize_original'$new$]
]);

CREATE FUNCTION tnm_private.class_unilateral_termination_liable_role(p_request uuid)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT s.requested_role FROM tnm_private.class_termination_appeal_subject(p_request) s
  LEFT JOIN tnm_private.class_appeal_cases c ON c.request_id=p_request AND c.issue_kind='termination'
    AND c.subject_id=s.termination_id AND c.responsible_account_id=s.requested_by AND c.responsible_role=s.requested_role
  WHERE (c.id IS NULL AND NOT s.exempt) OR tnm_private.class_termination_appeal_verdict(c)='termination_chargeable';
$$;
REVOKE ALL ON FUNCTION tnm_private.class_unilateral_termination_liable_role(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

SELECT pg_temp.extend_termination_contract('tnm_private.class_material_obligations_ready(uuid,timestamptz)',ARRAY[
  ARRAY[$source$tnm_private.class_agreed_termination_cancelled_lesson$source$,$new$tnm_private.class_termination_cancelled_lesson$new$],
  ARRAY[$source$    WHERE term.request_id=p_request AND term.effective_at<=p_as_of$source$,
        $new$    WHERE term.request_id=p_request AND term.effective_at<=p_as_of
      AND (term.agreed IS TRUE OR EXISTS (SELECT 1 FROM tnm_private.class_termination_appeal_subject(p_request) a
        WHERE a.termination_id=term.id AND a.audited_at<=p_as_of))$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.class_financial_closeout_try(uuid)',ARRAY[
  ARRAY[$source$tnm_private.class_agreed_termination_cancelled_lesson$source$,$new$tnm_private.class_termination_cancelled_lesson$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.finalize_due_class_closeout_marker()',ARRAY[
  ARRAY[$source$tnm_private.class_agreed_termination_cancelled_lesson$source$,$new$tnm_private.class_termination_cancelled_lesson$new$]
]);

ALTER TABLE tnm_private.class_financial_settlements
  ADD COLUMN tutor_termination_hundredths numeric(30,0) NOT NULL DEFAULT 0 CHECK(tutor_termination_hundredths>=0),
  ADD COLUMN learner_termination_hundredths numeric(30,0) NOT NULL DEFAULT 0 CHECK(learner_termination_hundredths>=0),
  ADD CONSTRAINT class_termination_compensation_account_check
    CHECK (learner_termination_hundredths=0 OR tutor_financial_account_id IS NOT NULL);

SELECT pg_temp.extend_termination_contract('tnm_private.class_settlement_post_clean(uuid)',ARRAY[
  ARRAY[$source$  v_learner_penalty numeric;$source$,
        $new$  v_learner_penalty numeric;
  v_termination_role text;
  v_termination_base numeric;
  v_tutor_termination numeric := 0;
  v_learner_termination numeric := 0;$new$],
  ARRAY[$source$            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified','rejected'))=1),false))$source$,
        $new$            WHERE v.finalized_at=c.finalized_at AND v.outcome IN ('verified','rejected'))=1)
        OR tnm_private.class_termination_appeal_verdict(c) IS NOT NULL,false))$new$],
  ARRAY[$source$        OR (k.effective_at IS NOT NULL AND (k.agreed IS DISTINCT FROM true OR NOT EXISTS (
          SELECT 1 FROM public.lessons l WHERE l.request_id=p_request
            AND tnm_private.class_agreed_termination_cancelled_lesson(p_request,l.id))))))$source$,
        $new$        OR (k.effective_at IS NOT NULL AND (
          (k.agreed IS DISTINCT FROM true AND NOT EXISTS (
            SELECT 1 FROM tnm_private.class_termination_appeal_subject(p_request) subject))
          OR NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=p_request
            AND tnm_private.class_termination_cancelled_lesson(p_request,l.id))))))$new$],
  ARRAY[$source$tnm_private.class_agreed_termination_cancelled_lesson$source$,$new$tnm_private.class_termination_cancelled_lesson$new$],
  ARRAY[$source$  IF v_tutor_penalty>v_gross OR v_learner_penalty>v_refund THEN$source$,
        $new$  v_termination_role:=tnm_private.class_unilateral_termination_liable_role(p_request);
  IF v_termination_role IS NOT NULL THEN
    SELECT coalesce(sum(a.amount_minor),0)*100 INTO v_termination_base
      FROM tnm_private.request_tuition_allocations a WHERE a.request_id=p_request
        AND tnm_private.class_termination_cancelled_lesson(p_request,a.lesson_id);
    v_tutor_termination:=CASE WHEN v_termination_role='tutor' THEN round(least(v_gross,v_termination_base)/5) ELSE 0 END;
    v_learner_termination:=CASE WHEN v_termination_role='learner' THEN round(v_termination_base/5) ELSE 0 END;
  END IF;
  IF v_tutor_penalty+v_tutor_termination>v_gross OR v_learner_penalty+v_learner_termination>v_refund THEN$new$],
  ARRAY[$source$v_gross-v_tutor_penalty$source$,$new$v_gross-v_tutor_penalty-v_tutor_termination$new$],
  ARRAY[$source$v_refund-v_learner_penalty$source$,$new$v_refund-v_learner_penalty-v_learner_termination$new$],
  ARRAY[$source$v_income+v_refund+v_fee+v_tutor_penalty+v_learner_penalty$source$,
        $new$v_income+v_refund+v_fee+v_tutor_penalty+v_learner_penalty+v_tutor_termination+v_learner_termination$new$],
  ARRAY[$source$v_income > 0 OR v_learner_penalty>0$source$,$new$v_income > 0 OR v_learner_penalty+v_learner_termination>0$new$],
  ARRAY[$source$v_refund > 0 OR v_tutor_penalty>0$source$,$new$v_refund > 0 OR v_tutor_penalty+v_tutor_termination>0$new$],
  ARRAY[$source$  UPDATE public.ledger_transactions SET status = 'posted'$source$,
        $new$  IF v_learner_termination>0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_tutor_account,trunc(v_learner_termination/100)::bigint,mod(v_learner_termination,100)::smallint);
  END IF;
  IF v_tutor_termination>0 THEN
    INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES (v_tx,v_learner_account,trunc(v_tutor_termination/100)::bigint,mod(v_tutor_termination,100)::smallint);
  END IF;
  UPDATE public.ledger_transactions SET status = 'posted'$new$],
  ARRAY[$source$tutor_absence_hundredths,learner_absence_hundredths,platform_fee_hundredths$source$,
        $new$tutor_absence_hundredths,learner_absence_hundredths,tutor_termination_hundredths,learner_termination_hundredths,platform_fee_hundredths$new$],
  ARRAY[$source$v_gross,v_tutor_penalty,v_learner_penalty,v_fee,v_income,v_refund$source$,
        $new$v_gross,v_tutor_penalty,v_learner_penalty,v_tutor_termination,v_learner_termination,v_fee,v_income,v_refund$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.class_payout_credit_sources(uuid)',ARRAY[
  ARRAY[$source$s.tutor_income_hundredths+s.learner_absence_hundredths$source$,
        $new$s.tutor_income_hundredths+s.learner_absence_hundredths+s.learner_termination_hundredths$new$]
]);
SELECT pg_temp.extend_termination_contract('tnm_private.class_settlement_earnings_summary(uuid)',ARRAY[
  ARRAY[$source$s.tutor_income_hundredths+s.learner_absence_hundredths$source$,
        $new$s.tutor_income_hundredths+s.learner_absence_hundredths+s.learner_termination_hundredths$new$],
  ARRAY[$source$sum(learner_absence_hundredths)$source$,$new$sum(learner_absence_hundredths+learner_termination_hundredths)$new$]
]);

DROP FUNCTION pg_temp.extend_termination_contract(regprocedure,text[][]);

COMMIT;
