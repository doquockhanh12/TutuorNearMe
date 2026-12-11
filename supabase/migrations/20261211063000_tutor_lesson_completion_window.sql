BEGIN;
SET LOCAL lock_timeout = '5s';

-- Insert the cutoff into the existing submission branch, after its participant,
-- lesson and completion locks. Older lessons without an established window
-- continue through the historical workflow. Replays are served by the API receipt.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('tnm_private.lesson_workflow_before_tuition(uuid,uuid,text,jsonb)'::regprocedure);
  write_report constant text := $old$  INSERT INTO tnm_private.lesson_completions(lesson_id,tutor_user_id,report,status) VALUES(p_lesson,p_actor,btrim(p_body->>'report'),'awaiting_learner_confirmation');$old$;
BEGIN
  IF length(definition) - length(replace(definition, write_report, '')) <> length(write_report) THEN
    RAISE EXCEPTION 'Unexpected tutor lesson completion submission definition';
  END IF;

  EXECUTE replace(definition, write_report, $new$  DECLARE
   completion_window tnm_private.lesson_completion_windows;
   submitted_at timestamptz;
  BEGIN
   SELECT * INTO completion_window FROM tnm_private.lesson_completion_windows WHERE lesson_id=p_lesson FOR UPDATE;
   IF FOUND THEN
    submitted_at := clock_timestamp();
    IF submitted_at < completion_window.opens_at OR submitted_at >= completion_window.deadline_at THEN
     RAISE EXCEPTION 'Tutor completion submission window is closed' USING ERRCODE='TF004';
    END IF;
   END IF;
  END;
$new$ || write_report);
END
$migration$;

COMMIT;
