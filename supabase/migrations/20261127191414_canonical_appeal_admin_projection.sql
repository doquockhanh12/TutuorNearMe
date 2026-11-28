BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.canonical_teaching_appeal_read(p_actor uuid, p_case uuid, p_lesson uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id', c.id, 'canonicalCaseId', c.id, 'lessonId', c.lesson_id, 'requestId', c.request_id,
    'revision', c.revision, 'queuedAt', c.queued_at, 'reviewDeadlineAt', c.review_deadline_at, 'assignedAt', c.assigned_at,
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
  FROM tnm_private.class_appeal_cases c WHERE c.issue_kind = 'teaching_outcome' AND c.subject_id = c.lesson_id AND c.responsible_account_id IS NULL
    AND (p_case IS NOT NULL OR p_lesson IS NOT NULL) AND (p_case IS NULL OR c.id = p_case) AND (p_lesson IS NULL OR c.lesson_id = p_lesson)
    AND p_actor::text = current_setting('tnm.actor_user_id', true) AND tnm_private.lesson_workflow_access(p_actor, c.lesson_id);
$$;

CREATE FUNCTION tnm_private.canonical_teaching_appeal_queue(p_actor uuid)
RETURNS TABLE (id uuid, lesson_id uuid, status text, reason text, created_at timestamptz, attention_required boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id, c.lesson_id, CASE WHEN c.finalized_at IS NULL THEN 'open'
       WHEN tnm_private.lesson_adjudicated_teaching_outcome(c.lesson_id) = 'completed' THEN 'release' ELSE 'refund' END,
    (SELECT s.reason FROM tnm_private.class_appeal_submissions s
      WHERE s.case_id = c.id AND s.submission_kind = 'initial' ORDER BY s.submitted_at, s.id LIMIT 1),
    c.queued_at, c.resolved_at IS NULL AND c.review_deadline_at <= statement_timestamp()
  FROM tnm_private.class_appeal_cases c WHERE c.issue_kind = 'teaching_outcome' AND c.subject_id = c.lesson_id AND c.responsible_account_id IS NULL
    AND p_actor::text = current_setting('tnm.actor_user_id', true) AND tnm_private.admin_actor_ready();
$$;

CREATE INDEX class_appeal_reconsideration_due ON tnm_private.class_appeal_cases (original_reconsideration_deadline_at, request_id)
  WHERE finalized_at IS NULL AND reopened_at IS NULL;

CREATE FUNCTION tnm_private.finalize_due_teaching_appeals() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  candidate tnm_private.class_appeal_cases;
  r public.tutoring_requests;
  event_time timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  SELECT * INTO candidate FROM tnm_private.class_appeal_cases c WHERE c.issue_kind = 'teaching_outcome' AND c.finalized_at IS NULL
    AND c.subject_id = c.lesson_id AND c.responsible_account_id IS NULL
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
    OR NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id = candidate.id AND d.phase = 'initial') THEN
    RETURN 0;
  END IF;
  UPDATE tnm_private.class_appeal_cases SET finalized_at = event_time, revision = revision + 1 WHERE id = candidate.id;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (NULL, 'lesson.teaching_appeal.finalize_original', 'class_appeal_case', candidate.id,
    jsonb_build_object('originalDecisionAt', candidate.resolved_at, 'reconsiderationDeadlineAt', candidate.original_reconsideration_deadline_at));
  RETURN 1;
END $$;

REVOKE ALL ON FUNCTION tnm_private.canonical_teaching_appeal_read(uuid, uuid, uuid),
  tnm_private.canonical_teaching_appeal_queue(uuid), tnm_private.finalize_due_teaching_appeals()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.canonical_teaching_appeal_read(uuid, uuid, uuid),
  tnm_private.canonical_teaching_appeal_queue(uuid), tnm_private.finalize_due_teaching_appeals(),
  tnm_private.submit_early_teaching_appeal(uuid, uuid, uuid, jsonb),
  tnm_private.canonical_teaching_appeal_mutate(uuid, uuid, uuid, text, jsonb) TO tnm_backend;

CREATE FUNCTION tnm_private.canonical_teaching_appeal_evidence(p_actor uuid, p_lesson uuid, p_evidence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  evidence_row tnm_private.lesson_evidence;
BEGIN
  IF p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id', true)
    OR NOT coalesce(tnm_private.lesson_workflow_access(p_actor, p_lesson), false) THEN
    RETURN NULL;
  END IF;
  SELECT e.* INTO evidence_row FROM tnm_private.lesson_evidence e WHERE e.id = p_evidence
    AND e.lesson_id = p_lesson AND e.status = 'ready' AND EXISTS (
      SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.lesson_id = p_lesson AND c.issue_kind = 'teaching_outcome'
        AND c.subject_id = c.lesson_id AND c.responsible_account_id IS NULL
        AND (EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
          JOIN tnm_private.class_appeal_submission_evidence se ON se.submission_id = s.id
          WHERE s.case_id = c.id AND se.evidence_id = e.id AND se.content_sha256 = e.sha256)
          OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_decisions d WHERE d.case_id = c.id AND e.id = ANY(d.evidence_ids)))
    );
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, 'lesson.teaching_appeal.evidence.read', 'lessons', p_lesson, jsonb_build_object('evidenceId', p_evidence));
  RETURN jsonb_build_object('object_path', evidence_row.object_path, 'watermark_object_path', evidence_row.watermark_object_path);
END $$;
REVOKE ALL ON FUNCTION tnm_private.canonical_teaching_appeal_evidence(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.canonical_teaching_appeal_evidence(uuid, uuid, uuid) TO tnm_backend;

DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.lesson_workflow(uuid,uuid,text,jsonb)'::regprocedure);
  delegation constant text := $old$ RETURN tnm_private.lesson_workflow_before_camera_capture(p_actor,p_lesson,p_action,p_body);$old$;
  early_return constant text := $old$  RETURN jsonb_build_object('lessonId', p_lesson, 'disputeId', appeal.id, 'canonicalCaseId', appeal.id,
    'status', 'open', 'submissionId', submission, 'queuedAt', appeal.queued_at, 'reviewDeadlineAt', appeal.review_deadline_at);$old$;
BEGIN
  IF length(definition) - length(replace(definition, delegation, '')) <> length(delegation) THEN
    RAISE EXCEPTION 'Unexpected legacy lesson workflow delegation';
  END IF;
  EXECUTE replace(definition, delegation, $new$ IF (p_action IN ('dispute','dispute-evidence','resolve')
       OR (p_action='review' AND p_body->>'decision'='dispute'))
   AND tnm_private.lesson_workflow_access(p_actor,p_lesson)
   AND EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=p_lesson)
 THEN RAISE EXCEPTION 'Use the canonical teaching appeal command' USING ERRCODE='TF004'; END IF;
$new$ || delegation);
  definition := pg_get_functiondef('tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)'::regprocedure);
  IF length(definition) - length(replace(definition, early_return, '')) <> length(early_return) THEN
    RAISE EXCEPTION 'Unexpected early teaching appeal result';
  END IF;
  EXECUTE replace(definition, early_return, $new$  IF NOT newly_queued THEN
    UPDATE tnm_private.class_appeal_cases SET revision = revision + 1 WHERE id = appeal.id RETURNING * INTO appeal;
  END IF;
  RETURN jsonb_build_object('lessonId', p_lesson, 'disputeId', appeal.id, 'canonicalCaseId', appeal.id,
    'status', 'open', 'submissionId', submission, 'queuedAt', appeal.queued_at, 'reviewDeadlineAt', appeal.review_deadline_at,
    'revision', appeal.revision);$new$);
END
$migration$;

COMMIT;
