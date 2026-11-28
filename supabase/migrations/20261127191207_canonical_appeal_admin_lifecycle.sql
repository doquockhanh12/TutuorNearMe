BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.class_appeal_cases
  ADD COLUMN assigned_admin_id uuid REFERENCES public.users(id) ON DELETE RESTRICT;

CREATE TABLE tnm_private.class_appeal_decisions (
  case_id uuid NOT NULL REFERENCES tnm_private.class_appeal_cases(id) ON DELETE RESTRICT,
  phase text NOT NULL CHECK (phase IN ('initial', 'final')),
  admin_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  decided_at timestamptz NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('completed', 'not_completed')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  evidence_ids uuid[] NOT NULL CHECK (cardinality(evidence_ids) <= 10 AND array_position(evidence_ids, NULL) IS NULL),
  PRIMARY KEY (case_id, phase),
  UNIQUE (admin_account_id, operation_id)
);

CREATE TABLE tnm_private.class_appeal_reconsideration_reviews (
  submission_id uuid PRIMARY KEY REFERENCES tnm_private.class_appeal_submissions(id) ON DELETE RESTRICT,
  admin_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  reviewed_at timestamptz NOT NULL,
  qualifies boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 2000),
  UNIQUE (admin_account_id, operation_id)
);

ALTER TABLE tnm_private.class_appeal_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.class_appeal_reconsideration_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_appeal_decisions, tnm_private.class_appeal_reconsideration_reviews
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(p_lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce((
    SELECT d.outcome FROM tnm_private.class_appeal_cases c
    JOIN tnm_private.class_appeal_decisions d ON d.case_id = c.id
    WHERE c.lesson_id = p_lesson AND c.issue_kind = 'teaching_outcome' AND c.subject_id = p_lesson
      AND c.responsible_account_id IS NULL
    ORDER BY CASE d.phase WHEN 'final' THEN 0 ELSE 1 END LIMIT 1
  ), (SELECT o.outcome FROM tnm_private.lesson_teaching_outcomes o WHERE o.lesson_id = p_lesson));
$$;

CREATE FUNCTION tnm_private.class_appeal_pending_reconsideration(p_case uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM tnm_private.class_appeal_submissions s
    LEFT JOIN tnm_private.class_appeal_reconsideration_reviews r ON r.submission_id = s.id
    WHERE s.case_id = p_case AND s.submission_kind = 'reconsideration' AND r.submission_id IS NULL);
$$;

CREATE FUNCTION tnm_private.canonical_teaching_appeal_mutate(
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
      OR p_body->>'outcome' NOT IN ('completed', 'not_completed')))
    OR (p_action = 'review_reconsideration' AND (jsonb_typeof(p_body->'accepted') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(p_body->'submissionId') IS DISTINCT FROM 'string'
      OR p_body->>'submissionId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'))
    OR (p_body ? 'evidenceIds' AND jsonb_typeof(p_body->'evidenceIds') IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Invalid appeal command' USING ERRCODE = 'TF001';
  END IF;

  SELECT * INTO c FROM tnm_private.class_appeal_cases WHERE id = p_case AND issue_kind = 'teaching_outcome'
    AND subject_id = lesson_id AND responsible_account_id IS NULL;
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
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s WHERE s.account_id = p_actor;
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
    IF cardinality(evidence_ids) <> (SELECT count(DISTINCT e.sha256) FROM tnm_private.lesson_evidence e
      WHERE e.id = ANY(evidence_ids) AND e.lesson_id = c.lesson_id AND e.status = 'ready'
      AND e.sha256 ~ '^[0-9a-f]{64}$' AND (p_action NOT IN ('respond','reconsider') OR e.owner_user_id = p_actor)) THEN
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
    INSERT INTO tnm_private.class_appeal_decisions (case_id, phase, admin_account_id, operation_id, decided_at, outcome, reason, evidence_ids)
    VALUES (c.id, p_action, p_actor, operation, event_time, p_body->>'outcome', btrim(p_body->>'reason'), evidence_ids);
    UPDATE tnm_private.class_appeal_cases SET
      resolved_at = CASE WHEN first_decision THEN event_time ELSE resolved_at END,
      original_reconsideration_deadline_at = CASE WHEN first_decision THEN event_time + interval '24 hours' ELSE original_reconsideration_deadline_at END,
      finalized_at = CASE WHEN first_decision THEN finalized_at ELSE event_time END,
      revision = revision + 1 WHERE id = c.id RETURNING * INTO c;
    INSERT INTO public.notifications (recipient_id, type, title, body)
    SELECT participant, 'lesson_teaching_appeal_decided', 'Kết quả khiếu nại buổi học',
      CASE WHEN first_decision THEN 'Đã có quyết định. Bạn có thể gửi chứng cứ mới để đề nghị xem xét lại trong 24 giờ.'
           ELSE 'Đã có quyết định cuối cùng cho khiếu nại buổi học.' END
    FROM unnest(ARRAY[learner_account, tutor_account]) participant;
  END IF;

  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, 'lesson.teaching_appeal.' || p_action, 'class_appeal_case', c.id,
    jsonb_build_object('lessonId', c.lesson_id, 'revision', c.revision, 'operationId', operation, 'submissionId', submission));
  RETURN jsonb_build_object('canonicalCaseId', c.id, 'lessonId', c.lesson_id, 'revision', c.revision,
    'queuedAt', c.queued_at, 'reviewDeadlineAt', c.review_deadline_at, 'assignedAt', c.assigned_at,
    'resolvedAt', c.resolved_at, 'reconsiderationDeadlineAt', c.original_reconsideration_deadline_at,
    'reopenedAt', c.reopened_at, 'finalizedAt', c.finalized_at, 'submissionId', submission);
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_adjudicated_teaching_outcome(uuid),
  tnm_private.class_appeal_pending_reconsideration(uuid),
  tnm_private.canonical_teaching_appeal_mutate(uuid, uuid, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
