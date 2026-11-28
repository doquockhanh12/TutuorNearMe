BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.submit_early_teaching_appeal(p_actor uuid, p_session uuid, p_lesson uuid, p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  parent_id uuid;
  actor_role text;
  tutor_account uuid;
  counterpart uuid;
  r public.tutoring_requests;
  l public.lessons;
  w tnm_private.lesson_completion_windows;
  appeal tnm_private.class_appeal_cases;
  operation uuid;
  source_evidence uuid[];
  evidence_hashes text[];
  note text;
  now_at timestamptz;
  newly_queued boolean;
  submission uuid;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id', true) THEN
    RAISE EXCEPTION 'Participant access required' USING ERRCODE = 'TF002';
  END IF;
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body - ARRAY['operationId', 'expectedRevision', 'reason', 'evidenceIds'] <> '{}'::jsonb
    OR jsonb_typeof(p_body->'operationId') IS DISTINCT FROM 'string'
    OR p_body->>'operationId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number' OR p_body->>'expectedRevision' !~ '^[1-9][0-9]{0,9}$'
    OR jsonb_typeof(p_body->'reason') IS DISTINCT FROM 'string' OR length(btrim(p_body->>'reason')) NOT BETWEEN 10 AND 2000
    OR (p_body ? 'evidenceIds' AND jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Invalid teaching appeal input' USING ERRCODE = 'TF001';
  END IF;

  SELECT lesson.request_id INTO parent_id FROM public.lessons lesson
  JOIN public.tutor_profiles tutor ON tutor.id = lesson.tutor_id
  WHERE lesson.id = p_lesson AND p_actor IN (tutor.user_id, lesson.learner_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE = 'TF003'; END IF;
  r := tnm_private.request_tuition_lock(parent_id, true);
  SELECT * INTO l FROM public.lessons WHERE id = p_lesson AND request_id = parent_id FOR UPDATE;
  SELECT user_id INTO tutor_account FROM public.tutor_profiles WHERE id = r.tutor_id;
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s
  WHERE s.account_id = p_actor AND ((s.role = 'learner' AND p_actor = l.learner_id) OR (s.role = 'tutor' AND p_actor = tutor_account));
  IF NOT FOUND OR l.id IS NULL OR l.learner_id IS DISTINCT FROM r.learner_id OR l.tutor_id IS DISTINCT FROM r.tutor_id THEN
    RAISE EXCEPTION 'Participant access required' USING ERRCODE = 'TF002';
  END IF;
  SELECT * INTO w FROM tnm_private.lesson_completion_windows WHERE lesson_id = p_lesson FOR UPDATE;
  now_at := clock_timestamp();
  IF NOT FOUND OR w.request_id <> parent_id OR r.status <> 'accepted' OR l.status NOT IN ('scheduled', 'in_progress', 'completed')
    OR w.revision <> (p_body->>'expectedRevision')::numeric OR now_at < w.opens_at OR now_at >= w.deadline_at THEN
    RAISE EXCEPTION 'Teaching appeal window changed or is closed' USING ERRCODE = 'TF004';
  END IF;
  IF tnm_private.lesson_workflow_funded(p_actor, p_lesson) IS DISTINCT FROM true
    OR EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations a JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
      WHERE a.request_id = parent_id AND (o.final_transaction_id IS NOT NULL OR o.status IN ('settled', 'refunded'))) THEN
    RAISE EXCEPTION 'Teaching appeal requires unposted related escrow' USING ERRCODE = 'TF011';
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.lesson_disputes d WHERE d.lesson_id = p_lesson) THEN
    RAISE EXCEPTION 'Lesson already has a historical dispute' USING ERRCODE = 'TF004';
  END IF;

  IF jsonb_array_length(coalesce(p_body->'evidenceIds', '[]'::jsonb)) > 10 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value) WHERE value IS NULL
      OR value !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
  ) THEN RAISE EXCEPTION 'Invalid teaching appeal evidence' USING ERRCODE = 'TF001'; END IF;
  source_evidence := ARRAY(SELECT item.value::uuid FROM jsonb_array_elements_text(p_body->'evidenceIds') item(value));
  SELECT ARRAY(SELECT DISTINCT e.sha256::text FROM tnm_private.lesson_evidence e
    WHERE e.id = ANY(source_evidence) AND e.lesson_id = p_lesson AND e.owner_user_id = p_actor
      AND e.status = 'ready' AND e.sha256 ~ '^[0-9a-f]{64}$' ORDER BY e.sha256::text) INTO evidence_hashes;
  IF cardinality(source_evidence) <> cardinality(evidence_hashes) THEN
    RAISE EXCEPTION 'Invalid teaching appeal evidence' USING ERRCODE = 'TF001';
  END IF;

  SELECT * INTO appeal FROM tnm_private.class_appeal_cases c
  WHERE c.request_id = parent_id AND c.issue_kind = 'teaching_outcome' AND c.subject_id = p_lesson
    AND c.responsible_account_id IS NULL AND c.responsible_role IS NULL FOR UPDATE;
  newly_queued := NOT FOUND;
  IF newly_queued THEN
    INSERT INTO tnm_private.class_appeal_cases (request_id, lesson_id, issue_kind, subject_id,
      affects_class_totals, queued_at, review_deadline_at)
    VALUES (parent_id, p_lesson, 'teaching_outcome', p_lesson, true, now_at, now_at + interval '24 hours') RETURNING * INTO appeal;
  ELSIF appeal.finalized_at IS NOT NULL OR appeal.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Teaching appeal already decided' USING ERRCODE = 'TF004';
  END IF;

  operation := (p_body->>'operationId')::uuid;
  note := btrim(p_body->>'reason');
  IF EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s WHERE s.case_id = appeal.id
    AND s.actor_account_id = p_actor AND s.reason = note AND ARRAY(
      SELECT e.content_sha256 FROM tnm_private.class_appeal_submission_evidence e
      WHERE e.submission_id = s.id ORDER BY e.content_sha256) = evidence_hashes) THEN
    RAISE EXCEPTION 'Teaching appeal submission already recorded' USING ERRCODE = 'TF004';
  END IF;
  INSERT INTO tnm_private.class_appeal_submissions (case_id, actor_account_id, actor_role, operation_id, submission_kind, submitted_at, reason)
  VALUES (appeal.id, p_actor, actor_role, operation, CASE WHEN newly_queued THEN 'initial' ELSE 'response' END, now_at, note)
  RETURNING id INTO submission;
  INSERT INTO tnm_private.class_appeal_submission_evidence (submission_id, evidence_id, content_sha256)
  SELECT submission, e.id, e.sha256 FROM tnm_private.lesson_evidence e WHERE e.id = ANY(source_evidence);

  IF newly_queued THEN
    counterpart := CASE WHEN actor_role = 'learner' THEN tutor_account ELSE r.learner_id END;
    INSERT INTO public.notifications (recipient_id, type, title, body)
    VALUES (counterpart, 'lesson_teaching_appeal_received', 'Khiếu nại buổi học', 'Một khiếu nại về kết quả giảng dạy đã được đưa vào hàng đợi xem xét.');
  END IF;
  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, 'lesson.teaching_appeal.submit', 'class_appeal_case', appeal.id,
    jsonb_build_object('lessonId', p_lesson, 'operationId', operation, 'submissionId', submission));
  RETURN jsonb_build_object('lessonId', p_lesson, 'disputeId', appeal.id, 'canonicalCaseId', appeal.id,
    'status', 'open', 'submissionId', submission, 'queuedAt', appeal.queued_at, 'reviewDeadlineAt', appeal.review_deadline_at);
END $$;

-- The API grant is installed only with the settlement guard and route cutover.
REVOKE ALL ON FUNCTION tnm_private.submit_early_teaching_appeal(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
