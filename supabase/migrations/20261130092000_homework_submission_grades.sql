BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.homework_submission_grades (
  submission_id uuid NOT NULL REFERENCES public.homework_submissions(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision>0),
  tutor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  score numeric(4,2) NOT NULL CHECK (score BETWEEN 0 AND 10),
  feedback text NOT NULL CHECK (char_length(feedback)<=2000 AND feedback ~ '[^[:space:]]'),
  graded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (submission_id,revision),
  UNIQUE (tutor_id,operation_id)
);
ALTER TABLE tnm_private.homework_submission_grades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.homework_submission_grades FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.homework_grade_metadata(g tnm_private.homework_submission_grades)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('score',g.score,'feedback',g.feedback,'gradedAt',g.graded_at,'revision',g.revision)
$$;

CREATE FUNCTION tnm_private.homework_current_grade(p_submission uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT tnm_private.homework_grade_metadata(g) FROM tnm_private.homework_submission_grades g
  WHERE g.submission_id=p_submission ORDER BY g.revision DESC LIMIT 1
$$;

CREATE FUNCTION tnm_private.homework_grade_save(
  p_actor uuid,p_session uuid,p_lesson uuid,p_assignment uuid,p_submission uuid,
  p_operation uuid,p_expected integer,p_score numeric,p_feedback text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  target_request uuid;
  target_status text;
  request_status text;
  latest integer;
  saved tnm_private.homework_submission_grades;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Homework grading access denied' USING ERRCODE='LM002';
  END IF;
  IF p_operation IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 2147483646
    OR p_score IS NULL OR p_score NOT BETWEEN 0 AND 10 OR round(p_score,2)<>p_score
    OR p_feedback IS NULL OR char_length(p_feedback)>2000 OR p_feedback !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'Invalid homework grade' USING ERRCODE='LM001';
  END IF;

  SELECT l.request_id INTO target_request FROM public.lessons l
  JOIN public.tutor_profiles t ON t.id=l.tutor_id AND t.user_id=p_actor
  WHERE l.id=p_lesson;
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework not found' USING ERRCODE='LM004'; END IF;
  request_status:=(tnm_private.request_tuition_lock(target_request,false)).status;
  IF tnm_private.auth_v5_session_access_scope(p_session) IS DISTINCT FROM 'business'
    OR NOT EXISTS(
      SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s
      JOIN public.users u ON u.id=s.account_id AND u.status='active' AND u.role='tutor'
      WHERE s.account_id=p_actor AND s.role='tutor' AND s.expires_at>clock_timestamp()
    ) THEN
    RAISE EXCEPTION 'Homework grading access denied' USING ERRCODE='LM002';
  END IF;
  SELECT l.status INTO target_status FROM public.homework_submissions h
  JOIN public.lessons l ON l.id=h.lesson_id AND l.learner_id=h.learner_id
  JOIN public.tutor_profiles t ON t.id=l.tutor_id AND t.user_id=p_actor
  JOIN tnm_private.lesson_material_uploads a ON a.id=h.assignment_id AND a.lesson_id=l.id AND a.kind='homework'
    AND a.ready_at IS NOT NULL AND a.uploaded_by=p_actor
  WHERE h.id=p_submission AND l.id=p_lesson AND l.request_id=target_request AND a.id=p_assignment
  FOR UPDATE OF l,h;
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework submission not found' USING ERRCODE='LM004'; END IF;

  SELECT * INTO saved FROM tnm_private.homework_submission_grades g WHERE g.tutor_id=p_actor AND g.operation_id=p_operation;
  IF FOUND THEN
    IF (saved.submission_id,saved.revision,saved.score,saved.feedback) IS DISTINCT FROM
      (p_submission,p_expected+1,p_score,p_feedback) THEN
      RAISE EXCEPTION 'Homework grading operation conflict' USING ERRCODE='LM012';
    END IF;
    RETURN tnm_private.homework_grade_metadata(saved);
  END IF;

  IF request_status IS DISTINCT FROM 'accepted' OR target_status IN ('cancelled','no_show') THEN
    RAISE EXCEPTION 'Lesson is closed to grading' USING ERRCODE='LM009';
  END IF;
  SELECT coalesce(max(g.revision),0) INTO latest FROM tnm_private.homework_submission_grades g WHERE g.submission_id=p_submission;
  IF latest<>p_expected THEN RAISE EXCEPTION 'Homework grade revision conflict' USING ERRCODE='LM012'; END IF;
  INSERT INTO tnm_private.homework_submission_grades(submission_id,revision,tutor_id,operation_id,score,feedback)
  VALUES(p_submission,latest+1,p_actor,p_operation,p_score,p_feedback) RETURNING * INTO saved;
  RETURN tnm_private.homework_grade_metadata(saved);
END $$;

DO $migration$
DECLARE definition text; anchor text;
BEGIN
  definition:=pg_get_functiondef('tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure);
  anchor:=$old$'sizeBytes',h.size_bytes,'submittedAt',h.submitted_at) AS data$old$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected homework submission list definition';
  END IF;
  definition:=replace(definition,anchor,
    $new$'sizeBytes',h.size_bytes,'submittedAt',h.submitted_at,'grade',tnm_private.homework_current_grade(h.id)) AS data$new$);
  anchor:=$old$BEGIN
  IF current_setting('tnm.actor_user_id',true)$old$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected homework submission command definition';
  END IF;
  EXECUTE replace(definition,anchor,$new$BEGIN
  IF p_action='grade' THEN
    RETURN tnm_private.homework_grade_save(p_actor,p_session,p_lesson,p_assignment,
      (p_body->>'submissionId')::uuid,(p_body->>'operationId')::uuid,(p_body->>'expectedRevision')::integer,
      CASE WHEN jsonb_typeof(p_body->'score')='number' THEN (p_body->>'score')::numeric END,
      CASE WHEN jsonb_typeof(p_body->'feedback')='string' THEN p_body->>'feedback' END);
  END IF;
  IF current_setting('tnm.actor_user_id',true)$new$);
END $migration$;

REVOKE ALL ON FUNCTION tnm_private.homework_grade_metadata(tnm_private.homework_submission_grades),
  tnm_private.homework_current_grade(uuid),tnm_private.homework_grade_save(uuid,uuid,uuid,uuid,uuid,uuid,integer,numeric,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
COMMIT;
