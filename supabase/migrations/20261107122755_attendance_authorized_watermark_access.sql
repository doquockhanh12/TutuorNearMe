BEGIN;
SET LOCAL lock_timeout='5s';
-- A participant may read through the authorized evidence RPC without a direct
-- table SELECT policy. Resolve the derivative inside that same boundary.
ALTER FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) RENAME TO lesson_evidence_access_before_watermark;
CREATE FUNCTION tnm_private.lesson_evidence_access(p_actor uuid,p_lesson uuid,p_evidence uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; derivative text;
BEGIN
 result:=tnm_private.lesson_evidence_access_before_watermark(p_actor,p_lesson,p_evidence);
 SELECT watermark_object_path INTO derivative FROM tnm_private.lesson_evidence
 WHERE id=p_evidence AND lesson_id=p_lesson AND status='ready' AND purpose='attendance';
 RETURN result||jsonb_build_object('watermark_object_path',derivative);
END $$;
REVOKE ALL ON FUNCTION tnm_private.lesson_evidence_access_before_watermark(uuid,uuid,uuid),tnm_private.lesson_evidence_access(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_evidence_access(uuid,uuid,uuid) TO tnm_backend;
COMMIT;
