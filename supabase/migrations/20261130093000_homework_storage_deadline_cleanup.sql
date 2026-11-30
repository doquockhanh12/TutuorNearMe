BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.homework_submissions ADD COLUMN ready_at timestamptz;
UPDATE public.homework_submissions SET ready_at=submitted_at;
ALTER TABLE public.homework_submissions ALTER COLUMN ready_at SET NOT NULL,
  ALTER COLUMN ready_at SET DEFAULT clock_timestamp();
ALTER TABLE tnm_private.homework_upload_intents
  ADD COLUMN rejected_at timestamptz,
  ADD COLUMN late_object_id uuid,
  ADD COLUMN late_object_version text,
  ADD COLUMN cleanup_retry_at timestamptz NOT NULL DEFAULT '-infinity';

-- Standard, immutable uploads get a Storage object row after their bytes are saved.
-- Keep the existing authorization, operation receipts and grade/list/download paths.
DO $migration$
DECLARE definition text; first_index integer; last_index integer; declarations text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  declarations:=$old$  cutoff timestamptz;
  submitted_time timestamptz;$old$;
  IF length(definition)-length(replace(definition,declarations,''))<>length(declarations) THEN
    RAISE EXCEPTION 'Unexpected homework submission deadline declarations';
  END IF;
  definition:=replace(definition,declarations,$new$  cutoff timestamptz;
  storage_saved_at timestamptz;
  storage_size text;
  storage_id uuid;
  storage_version text;$new$);
  definition:=replace(definition,$old$'submittedAt',h.submitted_at,'grade'$old$,
    $new$'submittedAt',h.submitted_at,'readyAt',h.ready_at,'grade'$new$);
  first_index:=strpos(definition,'  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;');
  last_index:=strpos(definition,$old$  RETURN jsonb_build_object('id',submission.id,'originalName',submission.original_name,
    'sizeBytes',submission.size_bytes,'submittedAt',submission.submitted_at);$old$);
  IF first_index=0 OR last_index<=first_index THEN
    RAISE EXCEPTION 'Unexpected homework submission finalization definition';
  END IF;
  EXECUTE left(definition,first_index-1)||$new$
  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;
  object_key:=p_lesson||'/homework-submissions/'||intent.id;
  IF submission.id IS NULL THEN
    SELECT a.submission_deadline_at INTO cutoff FROM tnm_private.lesson_material_uploads a WHERE a.id=p_assignment;
    SELECT o.created_at,o.metadata->>'size',o.id,o.version INTO storage_saved_at,storage_size,storage_id,storage_version
    FROM storage.objects o WHERE o.bucket_id='lesson-materials-private' AND o.name=object_key
      AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false';

    IF cutoff IS NOT NULL AND storage_saved_at>=cutoff THEN
      UPDATE tnm_private.homework_upload_intents SET rejected_at=coalesce(rejected_at,clock_timestamp()),
        late_object_id=storage_id,late_object_version=storage_version WHERE id=intent.id;
      -- For the current backend protocol, return an internal result so rejection survives the transaction.
      IF p_body->>'storageProtocol'='2' THEN
        RETURN jsonb_build_object('rejected','deadline','intentId',intent.id);
      END IF;
      RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
    END IF;
    IF intent.rejected_at IS NOT NULL OR
      (cutoff IS NOT NULL AND storage_saved_at IS NULL AND clock_timestamp()>=cutoff
        AND p_body->>'uploadOutcomeUnknown' IS DISTINCT FROM 'true') THEN
      RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
    END IF;
    IF request_status IS DISTINCT FROM 'accepted' OR lesson.status IN ('cancelled','no_show') THEN
      RAISE EXCEPTION 'Lesson is closed to submission' USING ERRCODE='LM009';
    END IF;
  END IF;
  IF p_action='intent' THEN
    RETURN jsonb_build_object('id',intent.id,'objectKey',object_key,'readyAt',submission.ready_at,
      'storageObjectId',storage_id,'storageVersion',storage_version);
  END IF;
  IF submission.id IS NULL THEN
    IF storage_saved_at IS NULL OR storage_size IS DISTINCT FROM intent.size_bytes::text THEN
      RAISE EXCEPTION 'Homework upload is not ready' USING ERRCODE='LM009';
    END IF;
    IF storage_id::text IS DISTINCT FROM p_body->>'storageObjectId'
      OR storage_version IS DISTINCT FROM p_body->>'storageVersion' THEN
      RAISE EXCEPTION 'Verified Storage object no longer matches submission' USING ERRCODE='LM009';
    END IF;
    INSERT INTO public.homework_submissions(id,lesson_id,learner_id,assignment_id,storage_key,original_name,mime_type,size_bytes,sha256,submitted_at)
    VALUES(intent.id,p_lesson,p_actor,p_assignment,object_key,intent.original_name,'application/octet-stream',
      intent.size_bytes,intent.sha256,storage_saved_at) RETURNING * INTO submission;
  END IF;
  RETURN jsonb_build_object('id',submission.id,'originalName',submission.original_name,
    'sizeBytes',submission.size_bytes,'submittedAt',submission.submitted_at,'readyAt',submission.ready_at);
$new$||substr(definition,last_index+length($old$  RETURN jsonb_build_object('id',submission.id,'originalName',submission.original_name,
    'sizeBytes',submission.size_bytes,'submittedAt',submission.submitted_at);$old$));
END $migration$;

-- Claim only late objects under their exact intent key. Successful deletions disappear
-- from discovery. A failed or interrupted removal becomes eligible after the lease.
CREATE FUNCTION tnm_private.homework_late_upload_cleanup_claim(p_intent uuid)
RETURNS TABLE(object_key text) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH eligible AS (
    SELECT i.id AS intent_id,o.name,o.id AS storage_id,o.version FROM tnm_private.homework_upload_intents i
    JOIN tnm_private.lesson_material_uploads a ON a.id=i.assignment_id AND a.kind='homework'
      AND a.ready_at IS NOT NULL AND a.submission_deadline_at IS NOT NULL
    JOIN storage.objects o ON o.bucket_id='lesson-materials-private'
      AND o.name=a.lesson_id||'/homework-submissions/'||i.id AND o.created_at>=a.submission_deadline_at
      AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false'
    JOIN storage.buckets b ON b.id=o.bucket_id AND NOT b.public
      AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED'
    WHERE (p_intent IS NULL OR i.id=p_intent)
      AND i.cleanup_retry_at<=clock_timestamp()
      AND NOT EXISTS (SELECT 1 FROM public.homework_submissions s WHERE s.id=i.id)
      AND NOT EXISTS (SELECT 1 FROM public.homework_submissions s WHERE s.storage_key=o.name AND s.lesson_id=a.lesson_id)
    ORDER BY i.cleanup_retry_at,i.id LIMIT 4 FOR UPDATE OF i SKIP LOCKED
  )
  UPDATE tnm_private.homework_upload_intents i SET cleanup_retry_at=clock_timestamp()+interval '2 minutes',
    rejected_at=coalesce(i.rejected_at,clock_timestamp()),late_object_id=e.storage_id,late_object_version=e.version
  FROM eligible e WHERE i.id=e.intent_id RETURNING e.name
$$;
REVOKE ALL ON FUNCTION tnm_private.homework_late_upload_cleanup_claim(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.homework_late_upload_cleanup_claim(uuid) TO tnm_backend;
COMMIT;
