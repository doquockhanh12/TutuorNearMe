BEGIN;
SET LOCAL lock_timeout = '5s';

-- Canonical-window Lessons can only use the session-bound teaching confirmation command.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.lesson_workflow(uuid,uuid,text,jsonb)'::regprocedure);
  old_command constant text := $old$ RETURN tnm_private.lesson_workflow_before_camera_capture(p_actor,p_lesson,p_action,p_body);$old$;
BEGIN
  IF length(definition) - length(replace(definition, old_command, '')) <> length(old_command) THEN
    RAISE EXCEPTION 'Unexpected legacy lesson workflow definition';
  END IF;
  EXECUTE replace(definition, old_command, $new$ IF p_action='review' AND p_body->>'decision' IN ('approve','decline')
   AND tnm_private.lesson_workflow_access(p_actor,p_lesson)
   AND EXISTS (SELECT 1 FROM tnm_private.lesson_completion_windows w WHERE w.lesson_id=p_lesson)
 THEN RAISE EXCEPTION 'Established teaching confirmation window required' USING ERRCODE='TF004'; END IF;
$new$ || old_command);
END
$migration$;

COMMIT;
