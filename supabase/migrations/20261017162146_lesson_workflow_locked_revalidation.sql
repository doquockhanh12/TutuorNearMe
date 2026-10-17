BEGIN;
SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE definition text;expected text:='PERFORM 1 FROM public.lessons WHERE id=p_lesson FOR UPDATE;';
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 definition:=pg_get_functiondef('tnm_private.lesson_workflow(uuid,uuid,text,jsonb)'::regprocedure);
 IF strpos(definition,expected)=0 THEN RAISE EXCEPTION 'Unexpected workflow definition; review drift before migration'; END IF;
 definition:=replace(definition,expected,'SELECT x.*,t.user_id AS tutor_user INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id WHERE x.id=p_lesson FOR UPDATE OF x;');
 definition:=replace(definition,'length(btrim(p_body->>''report''))','COALESCE(length(btrim(p_body->>''report'')),0)');
 definition:=replace(definition,'length(btrim(p_body->>''assessment''))','COALESCE(length(btrim(p_body->>''assessment'')),0)');
 definition:=replace(definition,'length(btrim(p_body->>''reason''))','COALESCE(length(btrim(p_body->>''reason'')),0)');
 EXECUTE definition;
END $migration$;
CREATE FUNCTION tnm_private.lesson_submission_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Completion history is immutable' USING ERRCODE='23514'; END IF;
 IF NEW.lesson_id IS DISTINCT FROM OLD.lesson_id OR NEW.tutor_user_id IS DISTINCT FROM OLD.tutor_user_id
  OR NEW.report IS DISTINCT FROM OLD.report OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
 THEN RAISE EXCEPTION 'Completion submission is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_submission_immutable() FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE TRIGGER completion_submission_frozen BEFORE UPDATE OR DELETE ON tnm_private.lesson_completions
 FOR EACH ROW EXECUTE FUNCTION tnm_private.lesson_submission_immutable();
COMMIT;
