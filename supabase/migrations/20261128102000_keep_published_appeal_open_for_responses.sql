BEGIN;
SET LOCAL lock_timeout = '5s';

-- A response supplements the same file. Only a qualified reconsideration
-- can reopen a case or prevent the existing finality rules from running.
DO $migration$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  original text:=$old$    IF p_action = 'respond' AND c.resolved_at IS NOT NULL THEN
      RAISE EXCEPTION 'Initial appeal already decided' USING ERRCODE = 'TF004';$old$;
  replacement text:=$new$    IF p_action = 'respond' AND c.resolved_at IS NOT NULL AND event_time >= c.original_reconsideration_deadline_at THEN
      RAISE EXCEPTION 'Appeal response window is closed' USING ERRCODE = 'TF004';$new$;
BEGIN
  IF length(definition)-length(replace(definition,original,''))<>length(original) THEN
    RAISE EXCEPTION 'Unexpected canonical appeal response contract';
  END IF;
  EXECUTE replace(definition,original,replacement);
END $migration$;

COMMIT;
