BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.lesson_teaching_outcomes (
  lesson_id uuid PRIMARY KEY REFERENCES public.lessons(id) ON DELETE RESTRICT,
  outcome text NOT NULL CHECK (outcome IN ('completed', 'not_completed')),
  recorded_at timestamptz NOT NULL,
  learner_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  window_revision integer NOT NULL CHECK (window_revision >= 1),
  assessment text NOT NULL CHECK (length(btrim(assessment)) BETWEEN 10 AND 2000),
  rating integer CHECK (rating BETWEEN 1 AND 10),
  tutor_on_time boolean,
  tutor_taught_full_duration boolean,
  UNIQUE (learner_account_id, operation_id),
  CHECK ((tutor_on_time IS NULL) = (tutor_taught_full_duration IS NULL)),
  CHECK (outcome = 'completed' OR tutor_on_time IS NULL)
);
ALTER TABLE tnm_private.lesson_teaching_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.lesson_teaching_outcomes
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.lesson_completion_has_effective_check_in(p_lessons uuid[])
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM tnm_private.lesson_attendance_effective_events a
    WHERE a.lesson_id = p_lessons[1] AND a.event_type = 'check_in' AND a.verification_result = 'verified');
$$;

CREATE FUNCTION tnm_private.lesson_teaching_confirmation_state(p_actor uuid, p_lesson uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('outcome', o.outcome, 'recordedAt', o.recorded_at, 'assessment', o.assessment,
    'rating', o.rating, 'tutorOnTime', o.tutor_on_time, 'tutorTaughtFullDuration', o.tutor_taught_full_duration,
    'attendanceQuestionsRequired', NOT tnm_private.lesson_completion_has_effective_check_in(w.group_lesson_ids))
  FROM tnm_private.lesson_completion_windows w
  LEFT JOIN tnm_private.lesson_teaching_outcomes o ON o.lesson_id = w.lesson_id
  WHERE w.lesson_id = p_lesson AND p_actor::text = current_setting('tnm.actor_user_id', true)
    AND tnm_private.lesson_workflow_access(p_actor, p_lesson);
$$;

CREATE FUNCTION tnm_private.confirm_lesson_teaching(p_actor uuid, p_session uuid, p_lesson uuid, p_body jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  parent_id uuid;
  decision text;
  now_at timestamptz;
  r public.tutoring_requests;
  l public.lessons;
  w tnm_private.lesson_completion_windows;
  outcome_row tnm_private.lesson_teaching_outcomes;
  questions_required boolean;
BEGIN
  IF p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id', true) OR p_actor IS NULL THEN
    RAISE EXCEPTION 'Learner access required' USING ERRCODE = 'TF002';
  END IF;
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR p_body - ARRAY['operationId', 'expectedRevision', 'decision', 'assessment', 'rating', 'tutorOnTime', 'tutorTaughtFullDuration'] <> '{}'::jsonb
    OR jsonb_typeof(p_body->'operationId') IS DISTINCT FROM 'string'
    OR p_body->>'operationId' !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    OR jsonb_typeof(p_body->'expectedRevision') IS DISTINCT FROM 'number'
    OR p_body->>'expectedRevision' !~ '^[1-9][0-9]{0,9}$'
    OR jsonb_typeof(p_body->'decision') IS DISTINCT FROM 'string' OR p_body->>'decision' NOT IN ('approve', 'decline')
    OR jsonb_typeof(p_body->'assessment') IS DISTINCT FROM 'string' OR length(btrim(p_body->>'assessment')) NOT BETWEEN 10 AND 2000
    OR (p_body ? 'rating' AND (jsonb_typeof(p_body->'rating') <> 'number' OR p_body->>'rating' !~ '^([1-9]|10)$')) THEN
    RAISE EXCEPTION 'Invalid teaching confirmation input' USING ERRCODE = 'TF001';
  END IF;
  SELECT request_id INTO parent_id FROM public.lessons WHERE id = p_lesson AND learner_id = p_actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE = 'TF003'; END IF;
  r := tnm_private.request_tuition_lock(parent_id, true);
  SELECT * INTO l FROM public.lessons WHERE id = p_lesson AND request_id = parent_id AND learner_id = p_actor FOR UPDATE;
  IF NOT FOUND OR r.learner_id IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE = 'TF003'; END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) a
    WHERE a.account_id = p_actor AND a.role = 'learner') THEN
    RAISE EXCEPTION 'Learner access required' USING ERRCODE = 'TF002';
  END IF;
  SELECT * INTO w FROM tnm_private.lesson_completion_windows WHERE lesson_id = p_lesson FOR UPDATE;
  IF NOT FOUND OR w.request_id <> parent_id OR r.status <> 'accepted'
    OR l.status NOT IN ('scheduled', 'in_progress') THEN
    RAISE EXCEPTION 'Teaching confirmation unavailable for this lesson' USING ERRCODE = 'TF004';
  END IF;
  now_at := clock_timestamp();
  IF w.revision <> (p_body->>'expectedRevision')::numeric OR now_at < w.opens_at OR now_at >= w.deadline_at THEN
    RAISE EXCEPTION 'Teaching confirmation window changed or is closed' USING ERRCODE = 'TF004';
  END IF;
  IF tnm_private.lesson_workflow_funded(p_actor, p_lesson) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Held teaching escrow required' USING ERRCODE = 'TF011';
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.lesson_teaching_outcomes o WHERE o.lesson_id = p_lesson)
    OR EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = p_lesson
      AND c.status IN ('completion_confirmed', 'resolved_release', 'resolved_refund')) THEN
    RAISE EXCEPTION 'Teaching outcome already recorded' USING ERRCODE = 'TF004';
  END IF;

  decision := p_body->>'decision';
  questions_required := decision = 'approve' AND NOT tnm_private.lesson_completion_has_effective_check_in(w.group_lesson_ids);
  IF questions_required AND (jsonb_typeof(p_body->'tutorOnTime') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_body->'tutorTaughtFullDuration') IS DISTINCT FROM 'boolean') THEN
    RAISE EXCEPTION 'Both Learner attendance answers are required' USING ERRCODE = 'TF001';
  ELSIF NOT questions_required AND (p_body ? 'tutorOnTime' OR p_body ? 'tutorTaughtFullDuration') THEN
    RAISE EXCEPTION 'Learner attendance answers do not apply' USING ERRCODE = 'TF001';
  END IF;

  INSERT INTO tnm_private.lesson_teaching_outcomes (lesson_id, outcome, recorded_at, learner_account_id,
    operation_id, window_revision, assessment, rating, tutor_on_time, tutor_taught_full_duration)
  VALUES (p_lesson, CASE decision WHEN 'approve' THEN 'completed' ELSE 'not_completed' END, now_at, p_actor,
    (p_body->>'operationId')::uuid, w.revision, btrim(p_body->>'assessment'), (p_body->>'rating')::integer,
    (p_body->>'tutorOnTime')::boolean, (p_body->>'tutorTaughtFullDuration')::boolean)
  RETURNING * INTO outcome_row;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (p_actor, 'lesson.teaching.confirmation', 'lessons', p_lesson,
    jsonb_build_object('outcome', outcome_row.outcome, 'windowRevision', w.revision, 'operationId', outcome_row.operation_id));
  RETURN jsonb_build_object('lessonId', p_lesson, 'status', outcome_row.outcome,
    'recordedAt', outcome_row.recorded_at, 'completionRevision', w.revision);
END $$;

REVOKE ALL ON FUNCTION tnm_private.lesson_completion_has_effective_check_in(uuid[]),
  tnm_private.lesson_teaching_confirmation_state(uuid, uuid), tnm_private.confirm_lesson_teaching(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.confirm_lesson_teaching(uuid, uuid, uuid, jsonb),
  tnm_private.lesson_teaching_confirmation_state(uuid, uuid) TO tnm_backend;

COMMIT;
