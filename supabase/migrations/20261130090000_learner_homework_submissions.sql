BEGIN;

ALTER TABLE public.homework_submissions ADD COLUMN assignment_id uuid REFERENCES public.lesson_materials(id) ON DELETE RESTRICT;
CREATE INDEX homework_submissions_assignment_idx ON public.homework_submissions(assignment_id,submitted_at DESC,id DESC);
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.homework_submissions FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE TABLE tnm_private.homework_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.lesson_materials(id) ON DELETE RESTRICT,
  learner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  original_name text NOT NULL CHECK (length(original_name) BETWEEN 1 AND 255),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 6291456),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  UNIQUE (learner_id,operation_id)
);
ALTER TABLE tnm_private.homework_upload_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.homework_upload_intents FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.homework_submission_command(
  p_actor uuid,p_session uuid,p_lesson uuid,p_assignment uuid,p_action text,p_body jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  lesson public.lessons;
  actor_role text;
  request_status text;
  intent tnm_private.homework_upload_intents;
  submission public.homework_submissions;
  object_key text;
BEGIN
  IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR p_actor IS NULL THEN
    RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002';
  END IF;
  SELECT l.* INTO lesson FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
  JOIN tnm_private.lesson_material_uploads a ON a.id=p_assignment AND a.lesson_id=l.id
    AND a.kind='homework' AND a.ready_at IS NOT NULL AND a.uploaded_by=t.user_id
  WHERE l.id=p_lesson AND p_actor IN (l.learner_id,t.user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework not found' USING ERRCODE='LM004'; END IF;
  IF p_action IN ('intent','complete') THEN
    IF p_actor IS DISTINCT FROM lesson.learner_id THEN
      RAISE EXCEPTION 'Learner required' USING ERRCODE='LM002';
    END IF;
    request_status:=(tnm_private.request_tuition_lock(lesson.request_id,false)).status;
    SELECT l.* INTO lesson FROM public.lessons l WHERE l.id=p_lesson AND l.learner_id=p_actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Homework not found' USING ERRCODE='LM004'; END IF;
  END IF;
  PERFORM 1 FROM public.users WHERE id=p_actor AND status='active' FOR SHARE;
  IF NOT FOUND OR tnm_private.auth_v5_session_access_scope(p_session) IS DISTINCT FROM 'business' THEN
    RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002';
  END IF;
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s
  WHERE s.account_id=p_actor AND s.expires_at>clock_timestamp()
    AND ((s.role='learner' AND p_actor=lesson.learner_id) OR
         (s.role='tutor' AND EXISTS(SELECT 1 FROM public.tutor_profiles t WHERE t.id=lesson.tutor_id AND t.user_id=p_actor)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002'; END IF;

  IF p_action='list' THEN
    RETURN jsonb_build_object('items',coalesce((
      SELECT jsonb_agg(x.data ORDER BY x.submitted_at DESC,x.id DESC) FROM (
        SELECT h.id,h.submitted_at,jsonb_build_object('id',h.id,'originalName',h.original_name,
          'sizeBytes',h.size_bytes,'submittedAt',h.submitted_at) AS data
        FROM public.homework_submissions h WHERE h.assignment_id=p_assignment AND h.lesson_id=p_lesson AND h.learner_id=lesson.learner_id
        ORDER BY h.submitted_at DESC,h.id DESC LIMIT (p_body->>'limit')::integer OFFSET (p_body->>'offset')::integer
      ) x
    ),'[]'::jsonb));
  END IF;
  IF p_action='download' THEN
    SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=(p_body->>'materialId')::uuid
      AND h.assignment_id=p_assignment AND h.lesson_id=p_lesson AND h.learner_id=lesson.learner_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Homework submission not found' USING ERRCODE='LM004'; END IF;
    RETURN jsonb_build_object('id',submission.id,'originalName',submission.original_name,'sizeBytes',submission.size_bytes,
      'sha256',submission.sha256,'objectKey',submission.storage_key);
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('intent','complete') THEN
    RAISE EXCEPTION 'Invalid homework operation' USING ERRCODE='LM001';
  END IF;
  IF actor_role<>'learner' THEN RAISE EXCEPTION 'Learner required' USING ERRCODE='LM002'; END IF;

  IF p_action='intent' AND request_status='accepted' AND lesson.status NOT IN ('cancelled','no_show') THEN
    INSERT INTO tnm_private.homework_upload_intents(assignment_id,learner_id,operation_id,original_name,size_bytes,sha256)
    VALUES(p_assignment,p_actor,(p_body->>'operationId')::uuid,p_body->>'originalName',(p_body->>'sizeBytes')::integer,p_body->>'sha256')
    ON CONFLICT (learner_id,operation_id) DO NOTHING;
  END IF;
  SELECT * INTO intent FROM tnm_private.homework_upload_intents i
  WHERE i.learner_id=p_actor AND i.operation_id=(p_body->>'operationId')::uuid FOR UPDATE;
  IF NOT FOUND OR intent.assignment_id<>p_assignment OR (p_action='intent' AND
    (intent.original_name,intent.size_bytes,intent.sha256) IS DISTINCT FROM
    (p_body->>'originalName',(p_body->>'sizeBytes')::integer,p_body->>'sha256')) THEN
    RAISE EXCEPTION 'Homework operation conflict' USING ERRCODE='LM009';
  END IF;
  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;
  IF submission.id IS NULL AND (request_status IS DISTINCT FROM 'accepted' OR lesson.status IN ('cancelled','no_show')) THEN
    RAISE EXCEPTION 'Lesson is closed to submission' USING ERRCODE='LM009';
  END IF;
  object_key:=p_lesson||'/homework-submissions/'||intent.id;
  IF p_action='intent' THEN
    RETURN jsonb_build_object('id',intent.id,'objectKey',object_key,'readyAt',submission.submitted_at);
  END IF;
  IF submission.id IS NULL THEN
    IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-materials-private' AND o.name=object_key
      AND o.metadata->>'size'=intent.size_bytes::text) THEN
      RAISE EXCEPTION 'Homework upload is not ready' USING ERRCODE='LM009';
    END IF;
    INSERT INTO public.homework_submissions(id,lesson_id,learner_id,assignment_id,storage_key,original_name,mime_type,size_bytes,sha256,submitted_at)
    VALUES(intent.id,p_lesson,p_actor,p_assignment,object_key,intent.original_name,'application/octet-stream',
      intent.size_bytes,intent.sha256,clock_timestamp()) RETURNING * INTO submission;
  END IF;
  RETURN jsonb_build_object('id',submission.id,'originalName',submission.original_name,
    'sizeBytes',submission.size_bytes,'submittedAt',submission.submitted_at);
END $$;

REVOKE ALL ON FUNCTION tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb) TO tnm_backend;
COMMIT;
