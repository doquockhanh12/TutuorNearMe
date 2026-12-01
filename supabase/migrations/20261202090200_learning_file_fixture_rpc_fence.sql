BEGIN;
SET LOCAL lock_timeout='5s';

-- Protect explicitly enrolled lessons even when an older Backend is still
-- running. The new server stamps its transaction after checking fixture scope.
-- The original RPC still performs its usual session, role and ownership checks.
CREATE FUNCTION tnm_private.learning_file_require_protocol(p_lesson uuid,p_actor uuid,p_action text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE
  scope smallint;
BEGIN
  IF p_action NOT IN ('intent','replace-intent','complete','discard','download','download-check') THEN RETURN; END IF;
  scope:=tnm_private.learning_file_fixture_scope(p_lesson,p_actor);
  IF scope=2 THEN RAISE EXCEPTION 'Lesson material access denied' USING ERRCODE='LM002'; END IF;
  IF scope=1 AND current_setting('tnm.learning_file_protocol_lesson',true) IS DISTINCT FROM p_lesson::text THEN
    RAISE EXCEPTION 'Fixture requires the verified private file protocol' USING ERRCODE='TF006';
  END IF;
END $$;
REVOKE ALL ON FUNCTION tnm_private.learning_file_require_protocol(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

DO $migration$
DECLARE
  target regprocedure;
  original text;
  start_at integer;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)'::regprocedure,
    'tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure
  ] LOOP
    original:=replace(pg_get_functiondef(target),chr(13),'');
    start_at:=strpos(original,E'\nBEGIN\n');
    IF start_at=0 OR strpos(original,'learning_file_require_protocol')>0 THEN
      RAISE EXCEPTION 'Unexpected learning file command definition';
    END IF;
    EXECUTE overlay(original placing E'\nBEGIN\n  PERFORM tnm_private.learning_file_require_protocol(p_lesson,p_actor,p_action);\n'
      from start_at for length(E'\nBEGIN\n'));
  END LOOP;
END
$migration$;
COMMIT;
