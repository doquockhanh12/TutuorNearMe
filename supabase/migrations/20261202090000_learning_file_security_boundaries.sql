BEGIN;
SET LOCAL lock_timeout = '5s';

-- A valid Tutor request commits its edit lock before any Storage catalog/I/O
-- failure. Delivery still requires the separate, read-only download-check RPC.
DO $migration$
DECLARE
  original text := replace(pg_get_functiondef(
    'tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure), chr(13), '');
  previous constant text := $old$    IF version_row.storage_object_id IS NULL OR version_row.sha256 IS NULL OR NOT EXISTS (
      SELECT 1 FROM tnm_private.homework_storage_object(version_row.storage_key) s
      WHERE s.object_id=version_row.storage_object_id AND s.object_version IS NOT DISTINCT FROM version_row.storage_version
        AND s.size_bytes=version_row.size_bytes::text) THEN$old$;
BEGIN
  IF strpos(original, previous) = 0 OR strpos(substr(original, strpos(original, previous) + length(previous)), previous) > 0 THEN
    RAISE EXCEPTION 'Unexpected homework download boundary';
  END IF;
  EXECUTE replace(original, previous,
    replace(replace(previous, 'IF version_row', 'IF (p_action<>''download'' OR actor_role<>''tutor'') AND (version_row'),
      '::text) THEN', '::text)) THEN'));
END
$migration$;

ALTER TABLE tnm_private.lesson_material_uploads ADD COLUMN security_rejected_at timestamptz,
  ADD CONSTRAINT lesson_material_rejection_before_ready CHECK (security_rejected_at IS NULL OR ready_at IS NULL);

-- The original RPC authorizes every operation in the same transaction. Only
-- its exact immutable lesson object can be inspected or completed here.
CREATE FUNCTION tnm_private.security_lesson_material_command(
  p_actor uuid,p_session uuid,p_lesson uuid,p_action text,p_body jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  result jsonb;
  object_key text;
  stored_id uuid;
  stored_version text;
  stored_size text;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('intent','complete','download','discard') THEN
    RAISE EXCEPTION 'Invalid material operation' USING ERRCODE='LM001';
  END IF;
  result := tnm_private.lesson_material_command(p_actor,p_session,p_lesson,
    CASE WHEN p_action='discard' THEN 'intent' ELSE p_action END,
    CASE WHEN p_action IN ('complete','discard') THEN p_body - 'storageObjectId' - 'storageVersion' ELSE p_body END);
  object_key := p_lesson::text || '/' || (result->>'id');
  SELECT o.id,o.version,o.metadata->>'size' INTO stored_id,stored_version,stored_size
    FROM storage.objects o JOIN storage.buckets b ON b.id=o.bucket_id
    WHERE o.bucket_id='lesson-materials-private' AND o.name=object_key AND NOT b.public
      AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED'
      AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false'
    FOR SHARE OF o,b;
  IF p_action='discard' THEN
    IF stored_id IS NULL OR stored_version IS NULL OR stored_id::text IS DISTINCT FROM (p_body->>'storageObjectId')
      OR stored_version IS DISTINCT FROM (p_body->>'storageVersion') THEN
      RAISE EXCEPTION 'Material cleanup identity changed' USING ERRCODE='TF006';
    END IF;
    UPDATE tnm_private.lesson_material_uploads SET security_rejected_at=coalesce(security_rejected_at,clock_timestamp())
      WHERE id=(result->>'id')::uuid AND ready_at IS NULL;
    IF FOUND AND NOT EXISTS (SELECT 1 FROM public.lesson_materials m WHERE m.storage_key=object_key) THEN
      PERFORM tnm_private.homework_queue_storage_cleanup(NULL,object_key,stored_id,stored_version);
    END IF;
    RETURN jsonb_build_object('id',result->>'id');
  END IF;
  IF EXISTS (SELECT 1 FROM tnm_private.lesson_material_uploads m WHERE m.id=(result->>'id')::uuid AND m.security_rejected_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Material operation was rejected' USING ERRCODE='LM009';
  END IF;
  IF p_action='complete' THEN
    IF stored_id IS NULL OR stored_version IS NULL OR stored_id::text IS DISTINCT FROM (p_body->>'storageObjectId')
      OR stored_version IS DISTINCT FROM (p_body->>'storageVersion') OR stored_size IS DISTINCT FROM (result->>'sizeBytes') THEN
      RAISE EXCEPTION 'Verified material Storage object unavailable' USING ERRCODE='TF006';
    END IF;
    RETURN result;
  END IF;
  IF p_action='download' AND (stored_id IS NULL OR stored_version IS NULL OR stored_size IS DISTINCT FROM (result->>'sizeBytes')) THEN
    RAISE EXCEPTION 'Verified material Storage object unavailable' USING ERRCODE='TF006';
  END IF;
  RETURN result || jsonb_build_object('storageObjectId',stored_id,'storageVersion',stored_version);
END $$;

REVOKE ALL ON FUNCTION tnm_private.security_lesson_material_command(uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION tnm_private.security_lesson_material_command(uuid,uuid,uuid,text,jsonb) TO tnm_backend;
COMMIT;
