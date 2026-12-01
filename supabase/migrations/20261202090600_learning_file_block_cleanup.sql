BEGIN;
SET LOCAL lock_timeout = '5s';

-- The existing backend-only RPC now commits the block and its exact pending cleanup together.
-- Downloads of committed objects keep the durable block without retiring the user's file.
CREATE OR REPLACE FUNCTION tnm_private.learning_file_block(
  p_file_id uuid, p_storage_key text, p_object_version text, p_sha256 text, p_size_bytes bigint
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  stored record;
  material uuid;
  intent uuid;
  claimed uuid;
  key_parts text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_object_version,971431));
  INSERT INTO tnm_private.learning_file_security_blocks(file_id,storage_key,object_version,sha256,size_bytes)
    VALUES(p_file_id,p_storage_key,p_object_version,p_sha256,p_size_bytes)
    ON CONFLICT DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM tnm_private.learning_file_security_blocks b
    WHERE (b.file_id,b.storage_key,b.object_version,b.sha256,b.size_bytes)
      =(p_file_id,p_storage_key,p_object_version,p_sha256,p_size_bytes)
  ) THEN
    RETURN tnm_private.learning_file_is_blocked(p_file_id,p_storage_key,p_object_version);
  END IF;

  SELECT * INTO stored FROM tnm_private.homework_storage_object(p_storage_key);
  -- The application serializes this two-string array with JSON.stringify (no separating space).
  -- Compare canonical strings without interpreting arbitrary old block metadata as a snapshot.
  IF stored.object_id IS NULL OR stored.object_version IS NULL OR stored.size_bytes IS DISTINCT FROM p_size_bytes::text
    OR p_object_version IS DISTINCT FROM
      ('['||pg_catalog.to_json(stored.object_id::text)::text||','||pg_catalog.to_json(stored.object_version)::text||']')
  THEN RETURN true; END IF;

  IF EXISTS (SELECT 1 FROM public.lesson_materials m WHERE m.storage_key=p_storage_key)
    OR EXISTS (SELECT 1 FROM tnm_private.homework_submission_versions v WHERE v.storage_key=p_storage_key)
    OR EXISTS (SELECT 1 FROM public.homework_submissions h WHERE h.storage_key=p_storage_key)
  THEN RETURN true; END IF;

  key_parts:=pg_catalog.string_to_array(p_storage_key,'/');
  IF pg_catalog.cardinality(key_parts)=2 THEN
    UPDATE tnm_private.lesson_material_uploads m
      SET security_rejected_at=coalesce(m.security_rejected_at,pg_catalog.clock_timestamp())
      WHERE m.id=p_file_id AND m.ready_at IS NULL AND m.size_bytes=p_size_bytes AND m.sha256=p_sha256
        AND m.lesson_id::text||'/'||m.id::text=p_storage_key
      RETURNING m.id INTO material;
    IF material IS NOT NULL THEN
      PERFORM tnm_private.homework_queue_storage_cleanup(NULL,p_storage_key,stored.object_id,stored.object_version);
    END IF;
  ELSIF pg_catalog.cardinality(key_parts)=3 AND key_parts[2]='homework-submissions'
    AND key_parts[3] ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN
    intent:=key_parts[3]::uuid;
    UPDATE tnm_private.homework_upload_intents i
      SET rejected_at=coalesce(i.rejected_at,pg_catalog.clock_timestamp()),
          rejection_reason=coalesce(i.rejection_reason,
            CASE WHEN i.deadline_at IS NOT NULL AND stored.saved_at>=i.deadline_at THEN 'deadline' ELSE 'verification' END)
      FROM tnm_private.lesson_material_uploads a
      WHERE i.id=intent AND a.id=i.assignment_id AND i.result IS NULL AND i.size_bytes=p_size_bytes AND i.sha256=p_sha256
        AND a.lesson_id::text||'/homework-submissions/'||i.id::text=p_storage_key
        AND ((i.flow_action='intent' AND i.target_submission_id IS NULL AND i.id=p_file_id)
          OR (i.flow_action='replace-intent' AND i.target_submission_id=p_file_id))
      RETURNING i.id INTO claimed;
    IF claimed IS NOT NULL THEN
      -- Claim checks the live Storage identity, references and upload lease again; do not shorten this lease.
      PERFORM tnm_private.homework_queue_storage_cleanup(claimed,p_storage_key,stored.object_id,stored.object_version);
    END IF;
  END IF;
  RETURN true;
END;
$function$;

-- CREATE OR REPLACE preserves the grants on the original backend-only function.
COMMIT;
