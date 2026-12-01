BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.learning_material_cleanup_claim(p_material uuid)
RETURNS TABLE(id uuid,object_key text) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH eligible AS (
    SELECT q.id
    FROM tnm_private.lesson_material_uploads m
    JOIN tnm_private.homework_storage_cleanup q ON q.storage_key=m.lesson_id::text||'/'||m.id::text
    WHERE m.id=p_material AND m.security_rejected_at IS NOT NULL AND m.ready_at IS NULL
      AND q.intent_id IS NULL AND q.completed_at IS NULL AND q.retry_at<=clock_timestamp()
      AND NOT EXISTS (SELECT 1 FROM public.lesson_materials current WHERE current.storage_key=q.storage_key)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_storage_object(q.storage_key) stored
        WHERE (stored.object_id,stored.object_version) IS DISTINCT FROM (q.storage_object_id,q.storage_version))
      AND EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id='lesson-materials-private' AND NOT b.public
        AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED')
    ORDER BY q.queued_at,q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE tnm_private.homework_storage_cleanup q SET retry_at=clock_timestamp()+interval '2 minutes'
  FROM eligible e WHERE q.id=e.id RETURNING q.id,q.storage_key
$$;

REVOKE ALL ON FUNCTION tnm_private.learning_material_cleanup_claim(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.learning_material_cleanup_claim(uuid) TO tnm_backend;
COMMIT;
