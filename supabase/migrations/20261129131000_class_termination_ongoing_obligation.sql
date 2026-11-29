BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  definition text := replace(pg_get_functiondef(
    'tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)'::regprocedure), chr(13), '');
  previous text := $src$      OR NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id = p_request AND l.status IN ('scheduled','in_progress')
        AND l.starts_at > server_now) THEN$src$;
  -- A decision under reconsideration does not close the underlying obligation.
  revised text := $src$      OR NOT EXISTS (
        SELECT 1 FROM public.lessons l
        JOIN LATERAL tnm_private.lesson_participant_status(p_actor,l.id) fact ON fact.outcome IS NULL
        WHERE l.request_id = p_request AND l.status IN ('scheduled','in_progress') AND l.ends_at > server_now
      ) THEN$src$;
BEGIN
  IF length(definition) - length(replace(definition, previous, '')) <> length(previous) THEN
    RAISE EXCEPTION 'Unexpected voluntary termination teaching obligation guard';
  END IF;
  EXECUTE replace(definition, previous, revised);
END $migration$;

COMMIT;
