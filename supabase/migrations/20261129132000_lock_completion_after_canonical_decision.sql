BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  definition text := replace(pg_get_functiondef('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)'::regprocedure), chr(13), '');
  outcome_guard constant text := $guard$  IF EXISTS (SELECT 1 FROM tnm_private.lesson_teaching_outcomes o WHERE o.lesson_id = p_lesson)$guard$;
BEGIN
  IF length(definition) - length(replace(definition, outcome_guard, '')) <> length(outcome_guard) THEN
    RAISE EXCEPTION 'Unexpected teaching confirmation outcome guard';
  END IF;

  -- The command already holds the request and Lesson locks used by appeal mutations.
  -- The participant projection only considers a canonical verdict once it is final.
  EXECUTE replace(definition, outcome_guard, outcome_guard || $guard$
    OR EXISTS (SELECT 1 FROM tnm_private.lesson_participant_status(p_actor,p_lesson) fact
      WHERE fact.outcome IN ('completed','not_completed'))$guard$);
END $migration$;

COMMIT;
