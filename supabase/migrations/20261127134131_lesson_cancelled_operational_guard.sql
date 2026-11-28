BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the deployed notice history read and function privileges.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.lesson_absence_notice_command(uuid,uuid,text,uuid,jsonb)'::regprocedure);
  deadline constant text := $old$    IF p_action = 'report' AND event_time > lesson.ends_at THEN$old$;
BEGIN
  IF length(definition) - length(replace(definition, deadline, '')) <> length(deadline) THEN
    RAISE EXCEPTION 'Unexpected absence notice command definition';
  END IF;
  EXECUTE replace(definition, deadline, $new$    IF lesson.status = 'cancelled' THEN
      RAISE EXCEPTION 'Cancelled lesson does not accept absence operations' USING ERRCODE = 'DA009';
    END IF;

$new$ || deadline);
END
$migration$;

-- A competing cancellation may have committed while the participant locks were pending.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure);
  old_lock constant text := $old$ PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;$old$;
BEGIN
  IF length(definition) - length(replace(definition, old_lock, '')) <> length(old_lock) THEN
    RAISE EXCEPTION 'Unexpected attendance capture command lesson lock';
  END IF;
  EXECUTE replace(definition, old_lock, $new$ DECLARE
  locked_learner uuid := l.learner_id;
 BEGIN
  SELECT x.*,t.user_id AS tutor_user_id INTO l
  FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;
  IF NOT FOUND OR l.tutor_user_id IS DISTINCT FROM p_actor OR l.learner_id IS DISTINCT FROM locked_learner
  THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='AT005'; END IF;
 END;$new$);
END
$migration$;

ALTER POLICY tnm_backend_private_note_insert ON public.lesson_learning_records WITH CHECK (
  updated_by=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND note_revision=1
  AND progress_summary IS NULL AND homework_instructions IS NULL AND char_length(tutor_notes)<=5000
  AND EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=t.user_id
    WHERE l.id=lesson_id AND l.status<>'cancelled' AND u.id=updated_by AND u.role='tutor'
      AND u.status='active' AND u.identity_verification_status='verified')
);

ALTER POLICY tnm_backend_private_note_update ON public.lesson_learning_records WITH CHECK (
  updated_by=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND char_length(tutor_notes)<=5000
  AND EXISTS(SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.users u ON u.id=t.user_id
    WHERE l.id=lesson_id AND l.status<>'cancelled' AND u.id=updated_by AND u.role='tutor'
      AND u.status='active' AND u.identity_verification_status='verified')
);

COMMIT;
