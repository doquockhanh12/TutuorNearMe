BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  check_in text:=replace(pg_get_functiondef('tnm_private.require_tutor_prior_checkout(uuid,timestamptz,uuid[])'::regprocedure),chr(13),'');
  meeting text:=replace(pg_get_functiondef('tnm_private.set_online_lesson_meeting_url(uuid,uuid,text)'::regprocedure),chr(13),'');
  check_in_marker constant text:=$source$BEGIN
  IF EXISTS ($source$;
  meeting_marker constant text:=$source$    OR clock_timestamp() > lesson.ends_at$source$;
BEGIN
  IF length(check_in)-length(replace(check_in,check_in_marker,''))<>length(check_in_marker)
    OR length(meeting)-length(replace(meeting,meeting_marker,''))<>length(meeting_marker) THEN
    RAISE EXCEPTION 'Unexpected class teaching action guard';
  END IF;
  EXECUTE replace(check_in,check_in_marker,$source$BEGIN
  IF EXISTS (
    SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    JOIN tnm_private.class_terminations k ON k.request_id=l.request_id
    WHERE l.id=ANY(p_group) AND t.user_id=p_tutor_account AND k.legal_decision_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Class ended under a verified legal decision' USING ERRCODE='AT015';
  END IF;
  IF EXISTS ($source$);
  EXECUTE replace(meeting,meeting_marker,meeting_marker || $source$
    OR EXISTS (SELECT 1 FROM tnm_private.class_terminations k
      WHERE k.request_id=lesson.request_id AND k.legal_decision_id IS NOT NULL)$source$);
END $migration$;

COMMIT;
