BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE tnm_private.lesson_teaching_outcomes
  ADD COLUMN source text NOT NULL DEFAULT 'learner',
  ALTER COLUMN learner_account_id DROP NOT NULL,
  ALTER COLUMN operation_id DROP NOT NULL,
  ALTER COLUMN assessment DROP NOT NULL,
  ADD CONSTRAINT lesson_teaching_outcome_source CHECK (
    (source = 'learner' AND learner_account_id IS NOT NULL AND operation_id IS NOT NULL AND assessment IS NOT NULL)
    OR (source = 'deadline' AND outcome = 'not_completed' AND learner_account_id IS NULL AND operation_id IS NULL
      AND assessment IS NULL AND rating IS NULL AND tutor_on_time IS NULL AND tutor_taught_full_duration IS NULL)
  );

CREATE INDEX lesson_completion_timeout_queue ON tnm_private.lesson_completion_windows (deadline_at, request_id, lesson_id);

CREATE FUNCTION tnm_private.finalize_due_teaching_outcomes(p_limit integer DEFAULT 20)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  due record;
  r public.tutoring_requests;
  l public.lessons;
  w tnm_private.lesson_completion_windows;
  now_at timestamptz;
  written integer := 0;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'Invalid teaching outcome job batch size' USING ERRCODE = 'TF001';
  END IF;
  FOR due IN
    WITH eligible AS (
      SELECT cw.lesson_id, cw.request_id, cw.revision, cw.deadline_at
      FROM tnm_private.lesson_completion_windows cw
      JOIN public.lessons cl ON cl.id = cw.lesson_id
      JOIN public.tutoring_requests cr ON cr.id = cw.request_id
      WHERE cw.deadline_at <= clock_timestamp() AND cl.status IN ('scheduled', 'in_progress') AND cr.status = 'accepted'
        AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_teaching_outcomes o WHERE o.lesson_id = cw.lesson_id)
        AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = cw.lesson_id
          AND c.status IN ('completion_confirmed', 'resolved_release', 'resolved_refund'))
        AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases a WHERE a.request_id = cw.request_id
          AND a.lesson_id = cw.lesson_id AND a.issue_kind = 'teaching_outcome' AND a.resolved_at IS NOT NULL)
    )
    SELECT e.lesson_id, e.request_id, e.revision FROM eligible e
    WHERE e.request_id = (SELECT request_id FROM eligible ORDER BY deadline_at, request_id LIMIT 1)
    ORDER BY e.deadline_at, e.lesson_id LIMIT p_limit
  LOOP
    r := tnm_private.request_tuition_lock(due.request_id, false);
    IF r.status <> 'accepted' THEN CONTINUE; END IF;
    SELECT * INTO l FROM public.lessons WHERE id = due.lesson_id AND request_id = due.request_id FOR UPDATE;
    IF NOT FOUND OR l.status NOT IN ('scheduled', 'in_progress') THEN CONTINUE; END IF;
    SELECT * INTO w FROM tnm_private.lesson_completion_windows WHERE lesson_id = l.id FOR UPDATE;
    now_at := clock_timestamp();
    IF NOT FOUND OR w.revision <> due.revision OR w.deadline_at > now_at
      OR EXISTS (SELECT 1 FROM tnm_private.lesson_completions c WHERE c.lesson_id = l.id
        AND c.status IN ('completion_confirmed', 'resolved_release', 'resolved_refund'))
      OR EXISTS (SELECT 1 FROM tnm_private.class_appeal_cases a WHERE a.request_id = due.request_id
        AND a.lesson_id = l.id AND a.issue_kind = 'teaching_outcome' AND a.resolved_at IS NOT NULL) THEN CONTINUE;
    END IF;
    INSERT INTO tnm_private.lesson_teaching_outcomes (lesson_id, outcome, recorded_at, window_revision, source)
    VALUES (l.id, 'not_completed', now_at, w.revision, 'deadline') ON CONFLICT (lesson_id) DO NOTHING;
    IF FOUND THEN
      written := written + 1;
      INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
      VALUES (NULL, 'lesson.teaching.deadline', 'lessons', l.id,
        jsonb_build_object('outcome', 'not_completed', 'windowRevision', w.revision, 'deadlineAt', w.deadline_at));
    END IF;
  END LOOP;
  RETURN written;
END $$;

REVOKE ALL ON FUNCTION tnm_private.finalize_due_teaching_outcomes(integer)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.finalize_due_teaching_outcomes(integer) TO tnm_backend;

COMMIT;
