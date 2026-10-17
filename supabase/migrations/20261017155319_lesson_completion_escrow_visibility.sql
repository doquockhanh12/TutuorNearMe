BEGIN;
CREATE FUNCTION tnm_private.lesson_completion_escrow(p_actor uuid,p_lesson uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.wallet_sandbox_ready();
 IF NOT tnm_private.lesson_workflow_access(p_actor,p_lesson) THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='TF003'; END IF;
 RETURN (SELECT jsonb_build_object('id',id,'status',status,'amount_minor',amount_minor::text)
  FROM tnm_private.wallet_sandbox_operations WHERE lesson_id=p_lesson AND kind='escrow');
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_completion_escrow(uuid,uuid) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_completion_escrow(uuid,uuid) TO tnm_backend;
COMMIT;
