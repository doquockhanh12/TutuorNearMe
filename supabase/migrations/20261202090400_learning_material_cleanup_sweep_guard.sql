BEGIN;
SET LOCAL lock_timeout = '5s';

-- Apply the same material eligibility to retries in the periodic worker.
-- The existing submission-specific eligibility remains in place.
DO $migration$
DECLARE
  original text := replace(pg_get_functiondef('tnm_private.homework_storage_cleanup_claim(uuid)'::regprocedure),chr(13),'');
  anchor constant text := '    WHERE q.completed_at IS NULL AND q.retry_at<=clock_timestamp() AND (p_intent IS NULL OR q.intent_id=p_intent)';
  guard constant text := $guard$
      AND NOT EXISTS (SELECT 1 FROM public.lesson_materials m WHERE m.storage_key=q.storage_key)
      AND (q.intent_id IS NOT NULL OR split_part(q.storage_key,'/',2)='homework-submissions'
        OR EXISTS (SELECT 1 FROM tnm_private.lesson_material_uploads m
          WHERE m.id=CASE WHEN split_part(q.storage_key,'/',2) ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
            THEN split_part(q.storage_key,'/',2)::uuid END
            AND q.storage_key=m.lesson_id::text||'/'||m.id::text
            AND m.security_rejected_at IS NOT NULL AND m.ready_at IS NULL))$guard$;
BEGIN
  IF strpos(original,anchor)=0 OR strpos(substr(original,strpos(original,anchor)+length(anchor)),anchor)>0 THEN
    RAISE EXCEPTION 'Unexpected Storage cleanup claim predicate';
  END IF;
  EXECUTE replace(original,anchor,anchor||guard);
END
$migration$;

COMMIT;
