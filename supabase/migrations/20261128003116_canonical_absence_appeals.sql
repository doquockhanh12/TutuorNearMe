BEGIN;
SET LOCAL lock_timeout = '5s';

-- A verified cancellation controls full refund eligibility independently of teaching and absence adjudication.
CREATE FUNCTION tnm_private.class_absence_cancelled_lesson(p_lesson uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lessons l
    JOIN public.tutor_profiles t ON t.id=l.tutor_id
    JOIN public.lesson_cancellations c ON c.lesson_id=l.id
    JOIN tnm_private.lesson_absence_notices n ON n.id=c.absence_notice_id AND n.lesson_id=l.id
    WHERE l.id=p_lesson AND l.status='cancelled' AND c.class_termination_id IS NULL
      AND c.cancelled_by_role='system' AND c.cancellation_code='system_cancelled'
      AND n.cancellation_requested AND n.withdrawn_at IS NULL
      AND n.actor_account_id=CASE n.actor_role WHEN 'learner' THEN l.learner_id WHEN 'tutor' THEN t.user_id END
      AND n.reported_at<=c.cancelled_at AND c.cancelled_at<=l.ends_at
      AND n.is_timely=(n.reported_at<=l.starts_at-interval '24 hours')
      AND CASE c.reason
        WHEN 'absence_reported_late' THEN NOT n.is_timely AND n.reported_at=c.cancelled_at
        WHEN 'absence_agreed' THEN n.is_timely AND n.agreed IS TRUE
          AND n.responded_at<=l.starts_at-interval '24 hours' AND n.responded_at<=c.cancelled_at
        WHEN 'absence_withdrawal_deadline' THEN n.is_timely AND c.cancelled_at>l.starts_at-interval '24 hours'
          AND (n.agreed IS DISTINCT FROM TRUE OR n.responded_at>l.starts_at-interval '24 hours')
        ELSE false END
  );
$$;
REVOKE ALL ON FUNCTION tnm_private.class_absence_cancelled_lesson(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

ALTER TABLE tnm_private.class_appeal_decisions DROP CONSTRAINT class_appeal_decisions_outcome_check;
ALTER TABLE tnm_private.class_appeal_decisions ADD CONSTRAINT class_appeal_decisions_outcome_check
  CHECK (outcome IN ('completed','not_completed','verified_absence','not_verified','force_majeure','attendance_verified','attendance_rejected'));

CREATE FUNCTION tnm_private.class_absence_appeal_issues(p_actor uuid, p_lesson uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id',l.id,'lessonId',l.id,'requestId',l.request_id,'category','absence',
    'subjectRole',p.role,'expectedRevision',coalesce(a.revision,1),
    'classAppealDeadlineAt',c.closed_at+interval '24 hours')
  FROM public.lessons l
  JOIN public.tutoring_requests r ON r.id=l.request_id AND r.status='accepted'
    AND r.learner_id=l.learner_id AND r.tutor_id=l.tutor_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  CROSS JOIN LATERAL (VALUES ('learner',l.learner_id),('tutor',t.user_id)) p(role,account_id)
  LEFT JOIN tnm_private.class_financial_closeouts c ON c.request_id=l.request_id
  LEFT JOIN tnm_private.class_appeal_cases a ON a.request_id=l.request_id AND a.lesson_id=l.id AND a.subject_id=l.id
    AND a.issue_kind='absence' AND a.responsible_role=p.role AND a.responsible_account_id=p.account_id
  WHERE l.id=p_lesson AND p_actor IN (l.learner_id,t.user_id)
    AND p_actor::text=current_setting('tnm.actor_user_id',true)
    AND EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=l.id)
    AND NOT EXISTS (SELECT 1 FROM public.lesson_cancellations k WHERE k.lesson_id=l.id AND k.class_termination_id IS NOT NULL)
    AND statement_timestamp()>=l.ends_at AND (c.closed_at IS NULL OR statement_timestamp()<c.closed_at+interval '24 hours')
    AND a.resolved_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations f
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=f.escrow_id
      WHERE f.request_id=l.request_id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded')));
$$;

CREATE FUNCTION tnm_private.submit_canonical_lesson_fact_appeal(p_actor uuid,p_session uuid,p_lesson uuid,p_event uuid,p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  l public.lessons;
  r public.tutoring_requests;
  account_tutor uuid;
  actor_role text;
  subject_account uuid;
  subject_role text;
  case_row tnm_private.class_appeal_cases;
  lesson_id_to_lock uuid;
  original_evidence uuid;
  fact_kind text:=CASE WHEN p_event IS NULL THEN 'absence' ELSE 'attendance' END;
  fact_subject uuid;
  operation uuid;
  ids uuid[];
  hashes text[];
  created_case boolean;
  submission uuid;
  event_time timestamptz;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) THEN
    RAISE EXCEPTION 'Participant authorization required' USING ERRCODE='TF002';
  END IF;
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body-ARRAY['operationId','expectedRevision','reason','evidenceIds','subjectRole'] <> '{}'::jsonb
    OR (p_event IS NULL AND coalesce(p_body->>'subjectRole','') NOT IN ('learner','tutor'))
    OR (p_event IS NOT NULL AND p_body ? 'subjectRole')
    OR coalesce(p_body->>'operationId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR ((p_event IS NULL OR p_body ? 'expectedRevision') AND (
      jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
      OR coalesce(p_body->>'expectedRevision','') !~ '^[1-9][0-9]{0,9}$'))
    OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000
    OR jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid class appeal input' USING ERRCODE='TF001';
  END IF;
  IF jsonb_array_length(p_body->'evidenceIds') NOT BETWEEN (CASE WHEN p_event IS NULL THEN 1 ELSE 0 END) AND 10 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value)
    WHERE value IS NULL OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  ) THEN RAISE EXCEPTION 'Invalid class appeal evidence' USING ERRCODE='TF001'; END IF;

  SELECT lesson.* INTO l FROM public.lessons lesson JOIN public.tutor_profiles t ON t.id=lesson.tutor_id
    WHERE p_actor IN (lesson.learner_id,t.user_id)
      AND (p_lesson IS NULL OR lesson.id=p_lesson)
      AND (p_event IS NULL OR EXISTS (SELECT 1 FROM tnm_private.lesson_attendance_events a
        WHERE a.id=p_event AND a.lesson_id=lesson.id AND a.tutor_user_id=t.user_id));
  IF NOT FOUND OR (p_lesson IS NULL AND p_event IS NULL) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
  lesson_id_to_lock:=l.id;
  SELECT user_id INTO account_tutor FROM public.tutor_profiles WHERE id=l.tutor_id;
  PERFORM 1 FROM public.users u WHERE u.id IN (l.learner_id,account_tutor) ORDER BY u.id FOR UPDATE;
  r:=tnm_private.request_tuition_lock(l.request_id,false);
  SELECT * INTO l FROM public.lessons WHERE id=lesson_id_to_lock AND request_id=r.id FOR UPDATE;
  IF l.id IS NULL OR l.learner_id IS DISTINCT FROM r.learner_id OR l.tutor_id IS DISTINCT FROM r.tutor_id
    OR NOT EXISTS (SELECT 1 FROM public.tutor_profiles t WHERE t.id=l.tutor_id AND t.user_id=account_tutor) THEN
    RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003';
  END IF;
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s JOIN public.users u ON u.id=s.account_id
    WHERE s.account_id=p_actor AND u.role=s.role AND u.status='active' AND s.expires_at>clock_timestamp()
      AND ((s.role='learner' AND p_actor=l.learner_id) OR (s.role='tutor' AND p_actor=account_tutor));
  IF NOT FOUND THEN RAISE EXCEPTION 'Participant authorization required' USING ERRCODE='TF002'; END IF;

  event_time:=clock_timestamp();
  IF p_event IS NOT NULL THEN
    SELECT a.evidence_id INTO original_evidence FROM tnm_private.lesson_attendance_events a
    JOIN tnm_private.lesson_evidence e ON e.id=a.evidence_id AND e.lesson_id=l.id AND e.owner_user_id=account_tutor
      AND e.purpose='attendance' AND e.status='ready' AND e.sha256 ~ '^[0-9a-f]{64}$'
    WHERE a.id=p_event AND a.lesson_id=l.id AND a.tutor_user_id=account_tutor;
    IF NOT FOUND THEN RAISE EXCEPTION 'Attendance event not found' USING ERRCODE='TF003'; END IF;
  END IF;
  IF r.status<>'accepted' OR (p_event IS NULL AND event_time<l.ends_at) OR EXISTS (
    SELECT 1 FROM tnm_private.class_financial_closeouts c WHERE c.request_id=r.id AND event_time>=c.closed_at+interval '24 hours'
  ) OR NOT EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=l.id)
    OR EXISTS (SELECT 1 FROM public.lesson_cancellations k WHERE k.lesson_id=l.id AND k.class_termination_id IS NOT NULL)
  THEN RAISE EXCEPTION 'Class appeal is closed' USING ERRCODE='TF004'; END IF;
  IF tnm_private.lesson_workflow_funded(p_actor,l.id) IS DISTINCT FROM true OR EXISTS (
    SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
    WHERE a.request_id=r.id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded'))
  ) THEN RAISE EXCEPTION 'Class appeal requires unposted related escrow' USING ERRCODE='TF011'; END IF;

  ids:=ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value));
  SELECT ARRAY(SELECT DISTINCT e.sha256::text FROM tnm_private.lesson_evidence e WHERE e.id=ANY(ids)
    AND e.lesson_id=l.id AND e.owner_user_id=p_actor AND e.status='ready' AND e.sha256 ~ '^[0-9a-f]{64}$'
    ORDER BY e.sha256::text) INTO hashes;
  IF cardinality(ids)<>cardinality(hashes) THEN RAISE EXCEPTION 'Invalid class appeal evidence' USING ERRCODE='TF001'; END IF;

  subject_role:=CASE WHEN p_event IS NOT NULL THEN 'tutor' ELSE p_body->>'subjectRole' END;
  subject_account:=CASE subject_role WHEN 'learner' THEN l.learner_id ELSE account_tutor END;
  fact_subject:=coalesce(p_event,l.id);
  SELECT * INTO case_row FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.lesson_id=l.id
    AND c.subject_id=fact_subject AND c.issue_kind=fact_kind AND c.responsible_account_id=subject_account
    AND c.responsible_role=subject_role FOR UPDATE;
  created_case:=NOT FOUND;
  IF case_row.resolved_at IS NOT NULL OR (
    p_body ? 'expectedRevision' AND coalesce(case_row.revision,1)<>(p_body->>'expectedRevision')::numeric
  ) THEN
    RAISE EXCEPTION 'Class appeal is closed or has changed' USING ERRCODE='TF004';
  END IF;
  IF created_case THEN
    INSERT INTO tnm_private.class_appeal_cases(request_id,lesson_id,issue_kind,subject_id,responsible_account_id,
      responsible_role,affects_class_totals,queued_at,review_deadline_at)
    VALUES (r.id,l.id,fact_kind,fact_subject,subject_account,subject_role,true,event_time,event_time+interval '24 hours')
    RETURNING * INTO case_row;
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s WHERE s.case_id=case_row.id AND s.actor_account_id=p_actor
    AND s.reason=btrim(p_body->>'reason') AND hashes=ARRAY(SELECT e.content_sha256 FROM tnm_private.class_appeal_submission_evidence e
      WHERE e.submission_id=s.id ORDER BY e.content_sha256)) THEN
    RAISE EXCEPTION 'Class appeal submission already recorded' USING ERRCODE='TF004';
  END IF;
  operation:=(p_body->>'operationId')::uuid;
  INSERT INTO tnm_private.class_appeal_submissions(case_id,actor_account_id,actor_role,operation_id,submission_kind,submitted_at,reason)
  VALUES(case_row.id,p_actor,actor_role,operation,CASE WHEN created_case THEN 'initial' ELSE 'response' END,event_time,btrim(p_body->>'reason'))
  RETURNING id INTO submission;
  INSERT INTO tnm_private.class_appeal_submission_evidence(submission_id,evidence_id,content_sha256)
    SELECT submission,e.id,e.sha256 FROM tnm_private.lesson_evidence e WHERE e.id=ANY(ids);
  IF created_case THEN
    INSERT INTO public.notifications(recipient_id,type,title,body)
    VALUES (CASE actor_role WHEN 'learner' THEN account_tutor ELSE l.learner_id END,
      'lesson_' || fact_kind || '_appeal_received',
      CASE fact_kind WHEN 'attendance' THEN 'Khiếu nại điểm danh' ELSE 'Khiếu nại vắng mặt' END,
      'Khiếu nại đã được đưa vào hàng đợi xem xét.');
  ELSE
    UPDATE tnm_private.class_appeal_cases SET revision=revision+1 WHERE id=case_row.id RETURNING * INTO case_row;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'lesson.' || fact_kind || '_appeal.submit','class_appeal_case',case_row.id,
    jsonb_build_object('lessonId',l.id,'subjectRole',subject_role,'operationId',operation,'submissionId',submission));
  RETURN jsonb_build_object('canonicalCaseId',case_row.id,'lessonId',l.id,'subjectRole',subject_role,'status','open',
    'issueKind',fact_kind,'subjectId',fact_subject,'attendanceId',p_event,'recordId',case_row.id,'originalEvidenceId',original_evidence,
    'revision',case_row.revision,'queuedAt',case_row.queued_at,'reviewDeadlineAt',case_row.review_deadline_at,'submissionId',submission);
END $$;

CREATE FUNCTION tnm_private.submit_class_absence_appeal(p_actor uuid,p_session uuid,p_lesson uuid,p_body jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT tnm_private.submit_canonical_lesson_fact_appeal(p_actor,p_session,p_lesson,NULL,p_body);
$$;
CREATE FUNCTION tnm_private.submit_class_attendance_appeal(p_actor uuid,p_session uuid,p_lesson uuid,p_event uuid,p_body jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT CASE WHEN p_event IS NOT NULL THEN tnm_private.submit_canonical_lesson_fact_appeal(p_actor,p_session,p_lesson,p_event,p_body) END;
$$;

REVOKE ALL ON FUNCTION tnm_private.submit_canonical_lesson_fact_appeal(uuid,uuid,uuid,uuid,jsonb),
  tnm_private.class_absence_appeal_issues(uuid,uuid), tnm_private.submit_class_absence_appeal(uuid,uuid,uuid,jsonb),
  tnm_private.submit_class_attendance_appeal(uuid,uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_absence_appeal_issues(uuid,uuid),
  tnm_private.submit_class_absence_appeal(uuid,uuid,uuid,jsonb), tnm_private.submit_class_attendance_appeal(uuid,uuid,uuid,uuid,jsonb) TO tnm_backend;

CREATE FUNCTION tnm_private.class_attendance_case_evidence(p_case tnm_private.class_appeal_cases) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT a.evidence_id FROM tnm_private.lesson_attendance_events a
  JOIN public.lessons l ON l.id=a.lesson_id AND l.request_id=p_case.request_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id AND t.user_id=a.tutor_user_id
  JOIN tnm_private.lesson_evidence e ON e.id=a.evidence_id AND e.lesson_id=l.id AND e.owner_user_id=t.user_id
  WHERE p_case.issue_kind='attendance' AND p_case.responsible_role='tutor' AND p_case.responsible_account_id=t.user_id
    AND a.id=p_case.subject_id AND a.lesson_id=p_case.lesson_id AND e.purpose='attendance' AND e.status='ready'
    AND e.sha256 ~ '^[0-9a-f]{64}$';
$$;

CREATE FUNCTION tnm_private.class_attendance_appeal_verdict(p_event uuid,p_case uuid DEFAULT NULL)
RETURNS TABLE(finalized_at timestamptz,outcome text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT c.finalized_at,CASE d.outcome WHEN 'attendance_verified' THEN 'verified' WHEN 'attendance_rejected' THEN 'rejected' END
  FROM tnm_private.class_appeal_cases c
  JOIN tnm_private.class_appeal_decisions d ON d.case_id=c.id
    AND d.phase=CASE WHEN c.reopened_at IS NULL THEN 'initial' ELSE 'final' END
  WHERE c.issue_kind='attendance' AND c.subject_id=p_event AND (p_case IS NULL OR c.id=p_case) AND c.finalized_at IS NOT NULL
    AND d.outcome IN ('attendance_verified','attendance_rejected')
    AND tnm_private.class_attendance_case_evidence(c)=ANY(d.evidence_ids);
$$;

CREATE OR REPLACE VIEW tnm_private.lesson_attendance_effective_events AS
  SELECT a.id,a.lesson_id,a.tutor_user_id,a.event_type,a.evidence_id,a.recorded_at,a.latitude,a.longitude,a.accuracy_m,a.distance_m,
    coalesce(v.outcome,d.decision,a.verification_result) AS verification_result,a.anomaly_flags,a.created_at
  FROM tnm_private.lesson_attendance_events a
  LEFT JOIN LATERAL tnm_private.class_attendance_appeal_verdict(a.id) v ON true
  LEFT JOIN LATERAL (SELECT decision FROM tnm_private.lesson_attendance_decisions WHERE event_id=a.id ORDER BY revision DESC LIMIT 1) d ON true;

CREATE FUNCTION tnm_private.class_attendance_verification_conflicts(p_event uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.lesson_attendance_events a
    JOIN tnm_private.lesson_attendance_effective_events b ON b.lesson_id=a.lesson_id AND b.event_type=a.event_type AND b.id<>a.id
    WHERE a.id=p_event AND (
      b.verification_result='verified' OR EXISTS (
        SELECT 1 FROM tnm_private.class_appeal_cases c JOIN tnm_private.class_appeal_decisions d ON d.case_id=c.id
        WHERE c.issue_kind='attendance' AND c.subject_id=b.id AND c.finalized_at IS NULL AND d.phase='initial'
          AND d.outcome='attendance_verified'
      )
    )
  );
$$;

CREATE FUNCTION tnm_private.class_attendance_appeal_issues(p_actor uuid,p_lesson uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',a.id,'lessonId',l.id,'requestId',r.id,'category','attendance','subjectRole','tutor',
    'expectedRevision',coalesce(c.revision,1),'originalEvidenceId',e.id,'classAppealDeadlineAt',f.closed_at+interval '24 hours')
  FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id AND r.status='accepted'
    AND r.learner_id=l.learner_id AND r.tutor_id=l.tutor_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN tnm_private.lesson_attendance_events a ON a.lesson_id=l.id AND a.tutor_user_id=t.user_id
  JOIN tnm_private.lesson_evidence e ON e.id=a.evidence_id AND e.lesson_id=l.id AND e.owner_user_id=t.user_id
    AND e.purpose='attendance' AND e.status='ready' AND e.sha256 ~ '^[0-9a-f]{64}$'
  LEFT JOIN tnm_private.class_financial_closeouts f ON f.request_id=r.id
  LEFT JOIN tnm_private.class_appeal_cases c ON c.request_id=r.id AND c.lesson_id=l.id AND c.subject_id=a.id
    AND c.issue_kind='attendance' AND c.responsible_role='tutor' AND c.responsible_account_id=t.user_id
  WHERE l.id=p_lesson AND p_actor IN (l.learner_id,t.user_id) AND p_actor::text=current_setting('tnm.actor_user_id',true)
    AND tnm_private.lesson_workflow_access(p_actor,l.id) AND c.resolved_at IS NULL
    AND EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=l.id)
    AND NOT EXISTS (SELECT 1 FROM public.lesson_cancellations k WHERE k.lesson_id=l.id AND k.class_termination_id IS NOT NULL)
    AND (f.closed_at IS NULL OR statement_timestamp()<f.closed_at+interval '24 hours')
    AND NOT EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations x JOIN tnm_private.wallet_sandbox_operations o ON o.id=x.escrow_id
      WHERE x.request_id=r.id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled','refunded')))
  ORDER BY a.recorded_at,a.id;
$$;

CREATE FUNCTION tnm_private.class_attendance_appeal_lesson(p_actor uuid,p_event uuid,p_lesson uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.lesson_id FROM tnm_private.lesson_attendance_events a JOIN public.lessons l ON l.id=a.lesson_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id AND t.user_id=a.tutor_user_id
  WHERE a.id=p_event AND (p_lesson IS NULL OR l.id=p_lesson) AND p_actor IN (l.learner_id,t.user_id)
    AND p_actor::text=current_setting('tnm.actor_user_id',true) AND tnm_private.lesson_workflow_access(p_actor,l.id);
$$;

REVOKE ALL ON FUNCTION tnm_private.class_attendance_case_evidence(tnm_private.class_appeal_cases),
  tnm_private.class_attendance_appeal_verdict(uuid,uuid), tnm_private.class_attendance_appeal_issues(uuid,uuid),
  tnm_private.class_attendance_verification_conflicts(uuid), tnm_private.class_attendance_appeal_lesson(uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_attendance_appeal_issues(uuid,uuid),
  tnm_private.class_attendance_appeal_lesson(uuid,uuid,uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.canonical_teaching_appeal_mutate(
  p_actor uuid, p_session uuid, p_case uuid, p_action text, p_body jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  c tnm_private.class_appeal_cases;
  request public.tutoring_requests;
  learner_account uuid;
  tutor_account uuid;
  actor_role text;
  event_time timestamptz;
  operation uuid;
  evidence_ids uuid[];
  submission uuid;
  rejected boolean;
  first_decision boolean;
  original_evidence uuid;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id', true) THEN
    RAISE EXCEPTION 'Appeal authorization required' USING ERRCODE = 'TF002';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('assign', 'initial', 'respond', 'reconsider', 'review_reconsideration', 'final')
    OR jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body - (CASE p_action WHEN 'assign' THEN ARRAY['operationId','expectedRevision']
         WHEN 'reconsider' THEN ARRAY['operationId','expectedRevision','reason','evidenceIds']
         WHEN 'respond' THEN ARRAY['operationId','expectedRevision','reason','evidenceIds']
         WHEN 'review_reconsideration' THEN ARRAY['operationId','expectedRevision','reason','submissionId','accepted']
         ELSE ARRAY['operationId','expectedRevision','reason','outcome','evidenceIds'] END) <> '{}'::jsonb
    OR jsonb_typeof(p_body->'operationId') IS DISTINCT FROM 'string'
    OR p_body->>'operationId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
    OR p_body->>'expectedRevision' !~ '^[1-9][0-9]{0,9}$'
    OR (p_action <> 'assign' AND (jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string'
      OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000))
    OR (p_action IN ('initial', 'final') AND (jsonb_typeof(p_body->'outcome') IS DISTINCT FROM 'string'
      OR p_body->>'outcome' NOT IN ('completed','not_completed','verified_absence','not_verified','force_majeure','attendance_verified','attendance_rejected')))
    OR (p_action = 'review_reconsideration' AND (jsonb_typeof(p_body->'accepted') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(p_body->'submissionId') IS DISTINCT FROM 'string'
      OR p_body->>'submissionId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'))
    OR (p_body ? 'evidenceIds' AND jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Invalid appeal command' USING ERRCODE = 'TF001';
  END IF;

  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id=p_case AND (
    (issue_kind='teaching_outcome' AND subject_id=lesson_id AND responsible_account_id IS NULL)
    OR (issue_kind='absence' AND subject_id=lesson_id AND responsible_account_id IS NOT NULL)
    OR (issue_kind='attendance' AND responsible_role='tutor' AND responsible_account_id IS NOT NULL)
  );
  IF NOT FOUND THEN RAISE EXCEPTION 'Appeal not found' USING ERRCODE = 'TF003'; END IF;
  SELECT r.learner_id, t.user_id INTO learner_account, tutor_account
  FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id WHERE r.id = c.request_id;
  IF NOT FOUND OR (p_action IN ('respond', 'reconsider') AND p_actor NOT IN (learner_account, tutor_account))
    OR (p_action NOT IN ('respond', 'reconsider') AND NOT tnm_private.admin_actor_ready()) THEN
    RAISE EXCEPTION 'Appeal not found' USING ERRCODE = 'TF003';
  END IF;
  PERFORM 1 FROM public.users WHERE id IN (learner_account, tutor_account, p_actor) ORDER BY id FOR UPDATE;
  request := tnm_private.request_tuition_lock(c.request_id, false);
  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id = p_case FOR UPDATE;
  IF NOT FOUND OR request.learner_id IS DISTINCT FROM learner_account OR NOT EXISTS (
    SELECT 1 FROM public.tutor_profiles t WHERE t.id = request.tutor_id AND t.user_id = tutor_account
  ) THEN RAISE EXCEPTION 'Appeal not found' USING ERRCODE = 'TF003'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.id=c.lesson_id AND l.request_id=request.id
      AND l.learner_id=learner_account AND l.tutor_id=request.tutor_id)
    OR (c.issue_kind='absence' AND c.responsible_account_id IS DISTINCT FROM
      CASE c.responsible_role WHEN 'learner' THEN learner_account WHEN 'tutor' THEN tutor_account END)
  THEN RAISE EXCEPTION 'Appeal not found' USING ERRCODE='TF003'; END IF;
  IF c.issue_kind='attendance' THEN
    original_evidence:=tnm_private.class_attendance_case_evidence(c);
    IF original_evidence IS NULL THEN RAISE EXCEPTION 'Attendance event not found' USING ERRCODE='TF003'; END IF;
  END IF;
  IF p_action IN ('initial','final') AND (
    (c.issue_kind='teaching_outcome' AND p_body->>'outcome' NOT IN ('completed','not_completed'))
    OR (c.issue_kind='absence' AND p_body->>'outcome' NOT IN ('verified_absence','not_verified','force_majeure'))
    OR (c.issue_kind='attendance' AND p_body->>'outcome' NOT IN ('attendance_verified','attendance_rejected'))
  ) THEN RAISE EXCEPTION 'Decision does not match the issue type' USING ERRCODE='TF001'; END IF;
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s WHERE s.account_id = p_actor AND s.expires_at>clock_timestamp();
  IF NOT FOUND OR (p_action NOT IN ('respond', 'reconsider') AND (actor_role <> 'admin' OR NOT tnm_private.admin_actor_ready()))
    OR (p_action IN ('respond', 'reconsider') AND NOT ((actor_role = 'learner' AND p_actor = learner_account)
      OR (actor_role = 'tutor' AND p_actor = tutor_account))) THEN
    RAISE EXCEPTION 'Appeal authorization required' USING ERRCODE = 'TF002';
  END IF;
  IF c.finalized_at IS NOT NULL OR request.status <> 'accepted' OR c.revision <> (p_body->>'expectedRevision')::numeric
    OR EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
      WHERE a.request_id = c.request_id AND (c.affects_class_totals OR a.lesson_id = c.lesson_id)
      AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled', 'refunded'))) THEN
    RAISE EXCEPTION 'Appeal state changed or related escrow is final' USING ERRCODE = 'TF004';
  END IF;

  event_time := clock_timestamp();
  operation := (p_body->>'operationId')::uuid;
  evidence_ids := '{}';
  IF p_action IN ('initial', 'final', 'respond', 'reconsider') THEN
    IF jsonb_array_length(coalesce(p_body->'evidenceIds', '[]'::jsonb)) > 10 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value) WHERE value IS NULL
        OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    ) THEN RAISE EXCEPTION 'Invalid appeal evidence' USING ERRCODE = 'TF001'; END IF;
    evidence_ids := ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value));
    IF original_evidence IS NOT NULL AND p_action IN ('initial','final') AND NOT original_evidence=ANY(evidence_ids) THEN
      evidence_ids:=array_append(evidence_ids,original_evidence);
    END IF;
    IF cardinality(evidence_ids)>10 OR cardinality(evidence_ids) <> (SELECT count(DISTINCT e.sha256) FROM tnm_private.lesson_evidence e
      WHERE e.id = ANY(evidence_ids) AND e.lesson_id = c.lesson_id AND e.status = 'ready'
      AND e.sha256 ~ '^[0-9a-f]{64}$' AND e.owner_user_id IN (learner_account,tutor_account)
      AND (p_action NOT IN ('respond','reconsider') OR e.owner_user_id = p_actor))
      OR (c.issue_kind='absence' AND p_action IN ('initial','final') AND cardinality(evidence_ids)=0) THEN
      RAISE EXCEPTION 'Invalid appeal evidence' USING ERRCODE = 'TF001';
    END IF;
  END IF;

  IF p_action = 'assign' THEN
    UPDATE tnm_private.class_appeal_cases SET assigned_admin_id = p_actor, assigned_at = event_time, revision = revision + 1
    WHERE id = c.id RETURNING * INTO c;
  ELSIF p_action IN ('respond', 'reconsider') THEN
    IF p_action = 'respond' AND c.resolved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Initial appeal already decided' USING ERRCODE = 'TF004';
    ELSIF p_action = 'reconsider' AND (c.resolved_at IS NULL OR event_time >= c.original_reconsideration_deadline_at) THEN
      RAISE EXCEPTION 'Original reconsideration window is closed' USING ERRCODE = 'TF004';
    END IF;
    IF p_action = 'reconsider' AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_evidence e WHERE e.id = ANY(evidence_ids)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
        JOIN tnm_private.class_appeal_submission_evidence se ON se.submission_id = s.id
        WHERE s.case_id = c.id AND se.content_sha256 = e.sha256)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d, unnest(d.evidence_ids) de(id)
        JOIN tnm_private.lesson_evidence original ON original.id = de.id WHERE d.case_id = c.id AND original.sha256 = e.sha256)) THEN
      RAISE EXCEPTION 'New relevant evidence is required' USING ERRCODE = 'TF001';
    END IF;
    IF p_action = 'respond' AND EXISTS (
      SELECT 1 FROM tnm_private.class_appeal_submissions s WHERE s.case_id = c.id AND s.actor_account_id = p_actor
        AND s.reason = btrim(p_body->>'reason') AND ARRAY(
          SELECT e.content_sha256 FROM tnm_private.class_appeal_submission_evidence e
          WHERE e.submission_id = s.id ORDER BY e.content_sha256) = ARRAY(
          SELECT e.sha256::text FROM tnm_private.lesson_evidence e WHERE e.id = ANY(evidence_ids) ORDER BY e.sha256)
    ) THEN RAISE EXCEPTION 'Appeal submission already recorded' USING ERRCODE = 'TF004'; END IF;
    INSERT INTO tnm_private.class_appeal_submissions (case_id, actor_account_id, actor_role, operation_id, submission_kind, submitted_at, reason)
    VALUES (c.id, p_actor, actor_role, operation, CASE p_action WHEN 'respond' THEN 'response' ELSE 'reconsideration' END,
      event_time, btrim(p_body->>'reason')) RETURNING id INTO submission;
    INSERT INTO tnm_private.class_appeal_submission_evidence (submission_id, evidence_id, content_sha256)
    SELECT submission, e.id, e.sha256 FROM tnm_private.lesson_evidence e WHERE e.id = ANY(evidence_ids);
    UPDATE tnm_private.class_appeal_cases SET revision = revision + 1 WHERE id = c.id RETURNING * INTO c;
  ELSIF p_action = 'review_reconsideration' THEN
    submission := (p_body->>'submissionId')::uuid;
    IF c.resolved_at IS NULL OR NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
        WHERE s.id = submission AND s.case_id = c.id AND s.submission_kind = 'reconsideration')
      OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_reconsideration_reviews rr WHERE rr.submission_id = submission) THEN
      RAISE EXCEPTION 'Reconsideration submission is not pending' USING ERRCODE = 'TF004';
    END IF;
    rejected := (p_body->>'accepted')::boolean = false;
    INSERT INTO tnm_private.class_appeal_reconsideration_reviews (submission_id, admin_account_id, operation_id, reviewed_at, qualifies, reason)
    VALUES (submission, p_actor, operation, event_time, NOT rejected, btrim(p_body->>'reason'));
    UPDATE tnm_private.class_appeal_cases SET reopened_at = CASE WHEN rejected THEN reopened_at ELSE coalesce(reopened_at, event_time) END,
      revision = revision + 1 WHERE id = c.id RETURNING * INTO c;
  ELSE
    first_decision := p_action = 'initial';
    IF (first_decision AND c.resolved_at IS NOT NULL)
      OR (NOT first_decision AND (c.reopened_at IS NULL OR event_time < c.original_reconsideration_deadline_at
        OR tnm_private.class_appeal_pending_reconsideration(c.id))) THEN
      RAISE EXCEPTION 'Appeal decision is not yet available' USING ERRCODE = 'TF004';
    END IF;
    IF p_body->>'outcome'='attendance_verified' AND tnm_private.class_attendance_verification_conflicts(c.subject_id) THEN
      RAISE EXCEPTION 'Another attendance event of this type is already verified' USING ERRCODE='TF004';
    END IF;
    INSERT INTO tnm_private.class_appeal_decisions (case_id, phase, admin_account_id, operation_id, decided_at, outcome, reason, evidence_ids)
    VALUES (c.id, p_action, p_actor, operation, event_time, p_body->>'outcome', btrim(p_body->>'reason'), evidence_ids);
    UPDATE tnm_private.class_appeal_cases SET
      resolved_at = CASE WHEN first_decision THEN event_time ELSE resolved_at END,
      original_reconsideration_deadline_at = CASE WHEN first_decision THEN event_time + interval '24 hours' ELSE original_reconsideration_deadline_at END,
      finalized_at = CASE WHEN first_decision THEN finalized_at ELSE event_time END,
      revision = revision + 1 WHERE id = c.id RETURNING * INTO c;
    INSERT INTO public.notifications (recipient_id, type, title, body)
    SELECT participant, CASE c.issue_kind WHEN 'absence' THEN 'lesson_absence_appeal_decided'
      WHEN 'attendance' THEN 'lesson_attendance_appeal_decided' ELSE 'lesson_teaching_appeal_decided' END, 'Kết quả khiếu nại buổi học',
      CASE WHEN first_decision THEN 'Đã có quyết định. Bạn có thể gửi chứng cứ mới để đề nghị xem xét lại trong 24 giờ.'
           ELSE 'Đã có quyết định cuối cùng cho khiếu nại buổi học.' END
    FROM unnest(ARRAY[learner_account, tutor_account]) participant;
  END IF;

  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, (CASE c.issue_kind WHEN 'absence' THEN 'lesson.absence_appeal.' WHEN 'attendance' THEN 'lesson.attendance_appeal.'
    ELSE 'lesson.teaching_appeal.' END) || p_action, 'class_appeal_case', c.id,
    jsonb_build_object('lessonId', c.lesson_id, 'revision', c.revision, 'operationId', operation, 'submissionId', submission));
  RETURN jsonb_build_object('canonicalCaseId', c.id, 'lessonId', c.lesson_id, 'revision', c.revision,
    'queuedAt', c.queued_at, 'reviewDeadlineAt', c.review_deadline_at, 'assignedAt', c.assigned_at,
    'resolvedAt', c.resolved_at, 'reconsiderationDeadlineAt', c.original_reconsideration_deadline_at,
    'reopenedAt', c.reopened_at, 'finalizedAt', c.finalized_at, 'submissionId', submission);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.canonical_teaching_appeal_read(p_actor uuid, p_case uuid, p_lesson uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', c.id, 'canonicalCaseId', c.id, 'lessonId', c.lesson_id, 'requestId', c.request_id,
    'issueKind',c.issue_kind,'subjectRole',c.responsible_role,'subjectId',c.subject_id,
    'originalEvidenceId',tnm_private.class_attendance_case_evidence(c),'revision', c.revision, 'queuedAt', c.queued_at, 'reviewDeadlineAt', c.review_deadline_at, 'assignedAt', c.assigned_at,
    'resolvedAt', c.resolved_at, 'reconsiderationDeadlineAt', c.original_reconsideration_deadline_at,
    'reopenedAt', c.reopened_at, 'finalizedAt', c.finalized_at,
    'status', CASE WHEN c.finalized_at IS NOT NULL THEN 'finalized' WHEN c.reopened_at IS NOT NULL THEN 'reopened'
      WHEN c.resolved_at IS NOT NULL THEN 'decided' ELSE 'open' END,
    'attentionRequired', c.resolved_at IS NULL AND c.review_deadline_at <= statement_timestamp(),
    'decisions', coalesce((SELECT jsonb_agg(jsonb_build_object('phase', d.phase, 'decidedAt', d.decided_at,
      'outcome', d.outcome, 'reason', d.reason, 'evidenceIds', d.evidence_ids) ORDER BY d.decided_at)
      FROM tnm_private.class_appeal_decisions d WHERE d.case_id = c.id), '[]'::jsonb),
    'submissions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'actorRole', s.actor_role, 'kind', s.submission_kind,
      'reason', s.reason, 'submittedAt', s.submitted_at, 'reconsiderationReview', CASE WHEN rr.submission_id IS NOT NULL
        THEN jsonb_build_object('reviewedAt', rr.reviewed_at, 'qualifies', rr.qualifies, 'reason', rr.reason) END,
      'evidenceIds', ARRAY(SELECT e.evidence_id FROM tnm_private.class_appeal_submission_evidence e
        WHERE e.submission_id = s.id ORDER BY e.evidence_id)) ORDER BY s.submitted_at, s.id)
      FROM tnm_private.class_appeal_submissions s
      LEFT JOIN tnm_private.class_appeal_reconsideration_reviews rr ON rr.submission_id = s.id
      WHERE s.case_id = c.id), '[]'::jsonb))
  FROM tnm_private.class_appeal_cases c
  JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  WHERE ((c.subject_id=c.lesson_id AND (
      (c.issue_kind='teaching_outcome' AND c.responsible_account_id IS NULL)
      OR (c.issue_kind='absence' AND c.responsible_account_id=CASE c.responsible_role
        WHEN 'learner' THEN l.learner_id WHEN 'tutor' THEN t.user_id END)
    )) OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL))
    AND (p_case IS NOT NULL OR c.issue_kind='teaching_outcome')
    AND (p_case IS NOT NULL OR p_lesson IS NOT NULL) AND (p_case IS NULL OR c.id = p_case) AND (p_lesson IS NULL OR c.lesson_id = p_lesson)
    AND p_actor::text = current_setting('tnm.actor_user_id', true) AND tnm_private.lesson_workflow_access(p_actor, c.lesson_id);
$$;

CREATE OR REPLACE FUNCTION tnm_private.canonical_teaching_appeal_queue(p_actor uuid)
RETURNS TABLE (id uuid, lesson_id uuid, status text, reason text, created_at timestamptz, attention_required boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id, c.lesson_id, CASE WHEN c.finalized_at IS NULL THEN 'open'
       WHEN c.issue_kind IN ('absence','attendance') THEN 'resolved'
       WHEN tnm_private.lesson_adjudicated_teaching_outcome(c.lesson_id) = 'completed' THEN 'release' ELSE 'refund' END,
    (SELECT s.reason FROM tnm_private.class_appeal_submissions s
      WHERE s.case_id = c.id AND s.submission_kind = 'initial' ORDER BY s.submitted_at, s.id LIMIT 1),
    c.queued_at, c.resolved_at IS NULL AND c.review_deadline_at <= statement_timestamp()
  FROM tnm_private.class_appeal_cases c
  JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  WHERE ((c.subject_id=c.lesson_id AND (
      (c.issue_kind='teaching_outcome' AND c.responsible_account_id IS NULL)
      OR (c.issue_kind='absence' AND c.responsible_account_id=CASE c.responsible_role
        WHEN 'learner' THEN l.learner_id WHEN 'tutor' THEN t.user_id END)
    )) OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL))
    AND p_actor::text = current_setting('tnm.actor_user_id', true) AND tnm_private.admin_actor_ready();
$$;

CREATE OR REPLACE FUNCTION tnm_private.finalize_due_teaching_appeals() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  candidate tnm_private.class_appeal_cases;
  r public.tutoring_requests;
  event_time timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT * INTO candidate FROM tnm_private.class_appeal_cases c WHERE c.finalized_at IS NULL
    AND ((c.subject_id=c.lesson_id AND (
      (c.issue_kind='teaching_outcome' AND c.responsible_account_id IS NULL)
      OR (c.issue_kind='absence' AND c.responsible_account_id IS NOT NULL)
    )) OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL
      AND EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id=c.id AND d.phase='initial' AND (
        d.outcome='attendance_rejected' OR (d.outcome='attendance_verified'
          AND NOT tnm_private.class_attendance_verification_conflicts(c.subject_id))
      ))
    ))
    AND c.reopened_at IS NULL AND c.original_reconsideration_deadline_at <= clock_timestamp()
    AND NOT tnm_private.class_appeal_pending_reconsideration(c.id)
    ORDER BY c.original_reconsideration_deadline_at, c.id LIMIT 1;
  IF NOT FOUND THEN RETURN 0; END IF;
  r := tnm_private.request_tuition_lock(candidate.request_id, false);
  SELECT * INTO candidate FROM tnm_private.class_appeal_cases WHERE id = candidate.id FOR UPDATE;
  event_time := clock_timestamp();
  IF NOT FOUND OR r.status <> 'accepted' OR candidate.finalized_at IS NOT NULL OR candidate.reopened_at IS NOT NULL
    OR candidate.original_reconsideration_deadline_at > event_time
    OR tnm_private.class_appeal_pending_reconsideration(candidate.id)
    OR NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id = candidate.id AND d.phase = 'initial'
    AND ((candidate.issue_kind='teaching_outcome' AND d.outcome IN ('completed','not_completed'))
      OR (candidate.issue_kind='absence' AND d.outcome IN ('verified_absence','not_verified','force_majeure'))
      OR (candidate.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(candidate)=ANY(d.evidence_ids)
        AND (d.outcome='attendance_rejected' OR (d.outcome='attendance_verified'
          AND NOT tnm_private.class_attendance_verification_conflicts(candidate.subject_id)))))) THEN
    RETURN 0;
  END IF;
  UPDATE tnm_private.class_appeal_cases SET finalized_at = event_time, revision = revision + 1 WHERE id = candidate.id;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (NULL, CASE candidate.issue_kind WHEN 'absence' THEN 'lesson.absence_appeal.finalize_original'
    WHEN 'attendance' THEN 'lesson.attendance_appeal.finalize_original' ELSE 'lesson.teaching_appeal.finalize_original' END, 'class_appeal_case', candidate.id,
    jsonb_build_object('originalDecisionAt', candidate.resolved_at, 'reconsiderationDeadlineAt', candidate.original_reconsideration_deadline_at));
  RETURN 1;
END $$;

CREATE FUNCTION tnm_private.class_absence_appeal_verdict(p_lesson uuid, p_role text, p_account uuid)
RETURNS TABLE (finalized_at timestamptz, outcome text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT c.finalized_at,d.outcome FROM tnm_private.class_appeal_cases c
  JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
  LEFT JOIN tnm_private.class_appeal_decisions d ON d.case_id=c.id
    AND d.phase=CASE WHEN c.reopened_at IS NULL THEN 'initial' ELSE 'final' END
    AND d.outcome IN ('verified_absence','not_verified','force_majeure')
  WHERE c.lesson_id=p_lesson AND c.subject_id=c.lesson_id AND c.issue_kind='absence'
    AND c.responsible_role=p_role AND c.responsible_account_id=p_account AND c.finalized_at IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION tnm_private.class_absence_appeal_verdict(uuid,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.canonical_class_appeal_evidence(p_actor uuid,p_case uuid,p_evidence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  evidence_row tnm_private.lesson_evidence;
BEGIN
  IF tnm_private.canonical_teaching_appeal_read(p_actor,p_case,NULL) IS NULL THEN RETURN NULL; END IF;
  SELECT e.* INTO evidence_row FROM tnm_private.lesson_evidence e
  JOIN tnm_private.class_appeal_cases c ON c.id=p_case AND c.lesson_id=e.lesson_id
  WHERE e.id=p_evidence AND e.status='ready' AND (
    EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s JOIN tnm_private.class_appeal_submission_evidence se
      ON se.submission_id=s.id WHERE s.case_id=c.id AND se.evidence_id=e.id AND se.content_sha256=e.sha256)
    OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id=c.id AND e.id=ANY(d.evidence_ids))
    OR tnm_private.class_attendance_case_evidence(c)=e.id
  );
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'class_appeal.evidence.read','class_appeal_case',p_case,jsonb_build_object('evidenceId',p_evidence));
  RETURN jsonb_build_object('object_path',evidence_row.object_path,'watermark_object_path',evidence_row.watermark_object_path);
END $$;
REVOKE ALL ON FUNCTION tnm_private.canonical_class_appeal_evidence(uuid,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.canonical_class_appeal_evidence(uuid,uuid,uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.class_appeal_participant_refs(p_actor uuid)
RETURNS TABLE(id uuid,queued_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT c.id,c.queued_at FROM tnm_private.class_appeal_cases c
  JOIN public.lessons l ON l.id=c.lesson_id AND l.request_id=c.request_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id
  WHERE p_actor::text=current_setting('tnm.actor_user_id',true) AND p_actor IN (l.learner_id,t.user_id)
    AND tnm_private.lesson_workflow_access(p_actor,l.id)
    AND ((c.subject_id=l.id AND (
      (c.issue_kind='teaching_outcome' AND c.responsible_account_id IS NULL)
      OR (c.issue_kind='absence' AND c.responsible_account_id=CASE c.responsible_role
        WHEN 'learner' THEN l.learner_id WHEN 'tutor' THEN t.user_id END)
    )) OR (c.issue_kind='attendance' AND tnm_private.class_attendance_case_evidence(c) IS NOT NULL));
$$;
REVOKE ALL ON FUNCTION tnm_private.class_appeal_participant_refs(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.class_appeal_participant_refs(uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.class_absence_liability_rows(p_request uuid)
RETURNS TABLE (lesson_id uuid, actor_role text, state text, weight_half_units smallint)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH facts AS (
    SELECT l.id, party.role, c.class_termination_id, l.status,
      tnm_private.class_absence_cancelled_lesson(l.id) AS absence_cancelled,
      CASE WHEN final_teaching.finalized_at IS NOT NULL THEN final_teaching.outcome ELSE teaching.outcome END AS outcome,
      notice.id AS notice_id, notice.is_timely, notice.agreed,
      CASE WHEN appeal.finalized_at IS NOT NULL THEN appeal.outcome ELSE resolution.decision END AS decision,
      appeal.finalized_at AS appeal_finalized_at,
      legacy_no_show.id AS legacy_no_show_id,
      party.role='tutor' AND EXISTS (SELECT 1 FROM tnm_private.lesson_evidence e
        WHERE e.lesson_id=l.id AND e.purpose='no_show' AND e.status='ready') AS filed_no_show
    FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    CROSS JOIN LATERAL (VALUES ('learner',l.learner_id),('tutor',t.user_id)) AS party(role,account_id)
    LEFT JOIN public.lesson_cancellations c ON c.lesson_id=l.id
    LEFT JOIN tnm_private.lesson_teaching_outcomes teaching ON teaching.lesson_id=l.id
    LEFT JOIN LATERAL (
      SELECT a.finalized_at,d.outcome FROM tnm_private.class_appeal_cases a
      LEFT JOIN tnm_private.class_appeal_decisions d ON d.case_id=a.id
        AND d.phase=CASE WHEN a.reopened_at IS NULL THEN 'initial' ELSE 'final' END
        AND d.outcome IN ('completed','not_completed')
      WHERE a.request_id=l.request_id AND a.lesson_id=l.id AND a.subject_id=l.id AND a.issue_kind='teaching_outcome'
        AND a.responsible_account_id IS NULL AND a.finalized_at IS NOT NULL
    ) final_teaching ON true
    LEFT JOIN tnm_private.lesson_absence_notices notice ON notice.lesson_id=l.id
      AND notice.actor_role=party.role AND notice.actor_account_id=party.account_id AND notice.withdrawn_at IS NULL
    LEFT JOIN LATERAL (
      SELECT d.decision FROM tnm_private.lesson_absence_resolutions d WHERE d.lesson_id=l.id
        AND d.actor_role=party.role AND d.subject_account_id=party.account_id ORDER BY d.revision DESC LIMIT 1
    ) resolution ON true
    LEFT JOIN LATERAL tnm_private.class_absence_appeal_verdict(l.id,party.role,party.account_id) appeal ON true
    LEFT JOIN LATERAL (
      SELECT d.id FROM tnm_private.lesson_no_show_decisions d WHERE d.lesson_id=l.id AND party.role='tutor' LIMIT 1
    ) legacy_no_show ON true
    WHERE l.request_id=p_request
  ), evaluated AS (
    SELECT facts.*, CASE
      WHEN status='cancelled' AND class_termination_id IS NOT NULL THEN 0
      WHEN appeal_finalized_at IS NOT NULL AND decision IS NULL THEN NULL
      WHEN decision IN ('not_verified','force_majeure') THEN 0
      WHEN decision='verified_absence' AND outcome='completed' AND NOT absence_cancelled AND agreed IS DISTINCT FROM true THEN NULL
      WHEN decision='verified_absence' THEN CASE WHEN agreed IS TRUE THEN 0 WHEN is_timely IS TRUE THEN 1 ELSE 2 END
      WHEN legacy_no_show_id IS NOT NULL OR notice_id IS NOT NULL OR filed_no_show THEN NULL
      WHEN outcome IN ('completed','not_completed') THEN 0
      WHEN absence_cancelled THEN 0
      ELSE NULL END AS units
    FROM facts
  )
  SELECT id, role, CASE WHEN units IS NULL THEN 'pending' WHEN units=0 THEN 'clear' ELSE 'verified' END, units::smallint
  FROM evaluated;
$$;

CREATE OR REPLACE FUNCTION tnm_private.lesson_attendance_adjudicate(p_actor uuid,p_lesson uuid,p_event uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; l record; v_revision integer; v_id uuid; v_decision text;
BEGIN
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 SELECT x.request_id,x.learner_id,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson;
 PERFORM 1 FROM public.users WHERE id IN(p_actor,l.tutor_user_id,l.learner_id) ORDER BY id FOR UPDATE;
 PERFORM tnm_private.request_tuition_lock(l.request_id,false);
 SELECT x.*,t.user_id AS tutor_user_id INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
 PERFORM tnm_private.lesson_adjudication_access(p_actor,p_lesson,p_action);
 SELECT * INTO a FROM tnm_private.lesson_attendance_events WHERE id=p_event AND lesson_id=p_lesson;
 IF NOT FOUND THEN RAISE EXCEPTION 'Attendance event not found' USING ERRCODE='TF003'; END IF;
 IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=l.request_id AND c.lesson_id=p_lesson
   AND c.issue_kind='attendance' AND c.subject_id=p_event) OR (
   p_action='attendance-appeal' AND EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=p_lesson)
 ) THEN RAISE EXCEPTION 'Use the canonical attendance appeal command' USING ERRCODE='TF004'; END IF;
 IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR COALESCE(length(btrim(p_body->>'reason')),0) NOT BETWEEN 10 AND 2000 THEN
  RAISE EXCEPTION 'Reason required' USING ERRCODE='TF001'; END IF;
 IF p_action='attendance-appeal' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason')) THEN RAISE EXCEPTION 'Invalid appeal' USING ERRCODE='TF001'; END IF;
  INSERT INTO tnm_private.lesson_attendance_appeals(event_id,appellant_user_id,reason) VALUES(p_event,p_actor,btrim(p_body->>'reason')) RETURNING id INTO v_id;
 ELSE
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN ('operationId','reason','decision','evidenceId','expectedRevision'))
   OR p_body->>'decision' IS NULL OR p_body->>'decision' NOT IN ('verified','rejected')
   OR p_body->>'expectedRevision' IS NULL OR p_body->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$'
   OR (p_body->>'evidenceId')::uuid IS DISTINCT FROM a.evidence_id THEN RAISE EXCEPTION 'Original evidence and decision required' USING ERRCODE='TF001'; END IF;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.lesson_evidence WHERE id=a.evidence_id AND lesson_id=p_lesson AND owner_user_id=a.tutor_user_id AND purpose='attendance' AND status='ready') THEN
   RAISE EXCEPTION 'Ready original photo required' USING ERRCODE='TF001'; END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow' AND status IN ('settled','refunded')) THEN
   RAISE EXCEPTION 'Financial closeout cannot be rewritten' USING ERRCODE='TF004'; END IF;
  SELECT COALESCE(max(revision),0) INTO v_revision FROM tnm_private.lesson_attendance_decisions WHERE event_id=p_event;
  IF v_revision<>(p_body->>'expectedRevision')::integer THEN RAISE EXCEPTION 'Attendance decision revision changed' USING ERRCODE='TF004'; END IF;
  IF p_body->>'decision'='verified' AND tnm_private.class_attendance_verification_conflicts(p_event) THEN
   RAISE EXCEPTION 'An event of this type is already verified' USING ERRCODE='TF004'; END IF;
  INSERT INTO tnm_private.lesson_attendance_decisions(event_id,admin_user_id,evidence_id,revision,decision,reason)
   VALUES(p_event,p_actor,a.evidence_id,v_revision+1,p_body->>'decision',btrim(p_body->>'reason')) RETURNING id,decision,revision INTO v_id,v_decision,v_revision;
 END IF;
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(p_actor,'lesson.'||p_action,'lessons',p_lesson,jsonb_build_object('attendanceId',p_event,'recordId',v_id,'decision',v_decision));
 IF p_action='attendance-decision' THEN PERFORM tnm_private.refresh_tutor_class_warnings(l.request_id); END IF;
 RETURN jsonb_build_object('lessonId',p_lesson,'attendanceId',p_event,'recordId',v_id,'decision',v_decision,'revision',v_revision);
END $$;

COMMIT;
