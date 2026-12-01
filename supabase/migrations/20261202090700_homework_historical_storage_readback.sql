BEGIN;
SET LOCAL lock_timeout='5s';

-- Resolve a historical identity only inside the authorized download RPC.
-- The Backend still reads the bytes, verifies the original hash and scans
-- before delivery. A candidate is never written into the historical row.
DO $migration$
DECLARE
  original text := replace(pg_get_functiondef(
    'tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  anchor constant text := $before$    IF p_action='download-check' AND (p_body->>'contentRevision')::integer IS DISTINCT FROM submission.content_revision THEN
      RAISE EXCEPTION 'Homework content revision changed' USING ERRCODE='LM012';
    END IF;$before$;
  reconcile constant text := $readback$
    IF version_row.revision=1
      AND (version_row.storage_object_id IS NULL OR version_row.storage_version IS NULL)
      AND version_row.sha256 ~ '^[a-f0-9]{64}$'
      AND version_row.size_bytes BETWEEN 1 AND 6291456
      AND version_row.storage_key=p_lesson::text||'/homework-submissions/'||submission.id::text
      AND version_row.storage_key=submission.storage_key
      AND version_row.sha256=submission.sha256
      AND version_row.size_bytes=submission.size_bytes
      AND current_setting('tnm.learning_file_protocol_lesson',true)=p_lesson::text
      AND current_setting('tnm.learning_file_protocol_revision',true)='lesson-attachment-v1'
    THEN
      SELECT s.* INTO stored FROM tnm_private.homework_storage_object(version_row.storage_key) s
      WHERE s.object_id IS NOT NULL AND length(s.object_version)>0
        AND s.saved_at<=least(version_row.ready_at,submission.ready_at)
        AND s.size_bytes=version_row.size_bytes::text
        AND (version_row.storage_object_id IS NULL OR version_row.storage_object_id=s.object_id)
        AND (version_row.storage_version IS NULL OR version_row.storage_version=s.object_version);
      IF FOUND THEN
        version_row.storage_object_id:=stored.object_id;
        version_row.storage_version:=stored.object_version;
      END IF;
    END IF;$readback$;
BEGIN
  IF strpos(original,anchor)=0 OR strpos(substr(original,strpos(original,anchor)+length(anchor)),anchor)>0 THEN
    RAISE EXCEPTION 'Unexpected homework download revision guard';
  END IF;
  EXECUTE replace(original,anchor,anchor||reconcile);
END
$migration$;

COMMIT;
