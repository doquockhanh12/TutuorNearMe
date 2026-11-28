BEGIN;
SET LOCAL lock_timeout = '5s';

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('lesson-materials-private','lesson-materials-private',false,6291456,NULL);

CREATE POLICY lesson_materials_private_api_only ON storage.objects AS RESTRICTIVE
FOR ALL TO anon,authenticated
USING (bucket_id <> 'lesson-materials-private') WITH CHECK (bucket_id <> 'lesson-materials-private');

CREATE TABLE tnm_private.lesson_material_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_id uuid NOT NULL,
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE RESTRICT,
  uploaded_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('lesson_material','homework','reference')),
  original_name text NOT NULL CHECK (length(btrim(original_name)) BETWEEN 1 AND 255),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 6291456),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ready_at timestamptz,
  deadline_at timestamptz,
  UNIQUE (uploaded_by,operation_id),
  CHECK (ready_at IS NULL OR ready_at>=prepared_at),
  CHECK (ready_at IS NOT NULL OR deadline_at IS NULL)
);
CREATE INDEX lesson_material_uploads_on_lesson ON tnm_private.lesson_material_uploads(lesson_id,ready_at,id);
ALTER TABLE tnm_private.lesson_material_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.lesson_material_uploads FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.lesson_material_metadata(m tnm_private.lesson_material_uploads) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',m.id,'kind',m.kind,'originalName',m.original_name,
    'sizeBytes',m.size_bytes,'readyAt',m.ready_at,'deadlineAt',m.deadline_at,'onTime',m.ready_at<m.deadline_at);
$$;

CREATE FUNCTION tnm_private.lesson_material_command(
  p_actor uuid,p_session uuid,p_lesson uuid,p_action text,p_body jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  l public.lessons;
  tutor_account uuid;
  session_role text;
  m tnm_private.lesson_material_uploads;
  op uuid;
  object_key text;
  ready_time timestamptz;
  material_deadline timestamptz;
  parent_request public.tutoring_requests;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Lesson material access denied' USING ERRCODE='LM002';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('intent','complete','list','download') OR jsonb_typeof(p_body) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid lesson material operation' USING ERRCODE='LM001';
  END IF;
  SELECT x.* INTO l FROM public.lessons x JOIN public.tutor_profiles t ON t.id=x.tutor_id
  WHERE x.id=p_lesson AND p_actor IN (x.learner_id,t.user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson not found' USING ERRCODE='LM004'; END IF;
  SELECT user_id INTO tutor_account FROM public.tutor_profiles WHERE id=l.tutor_id;
  SELECT a.role INTO session_role FROM tnm_private.auth_v5_session_lookup(p_session) a JOIN public.users u ON u.id=a.account_id
  WHERE a.account_id=p_actor AND a.role=u.role AND u.status='active' AND a.expires_at>clock_timestamp()
    AND ((a.role='tutor' AND p_actor=tutor_account) OR (a.role='learner' AND p_actor=l.learner_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'Lesson material access denied' USING ERRCODE='LM002'; END IF;

  IF p_action='list' THEN
    RETURN jsonb_build_object('items',coalesce((
      SELECT jsonb_agg(tnm_private.lesson_material_metadata(u) ORDER BY u.ready_at,u.id)
      FROM tnm_private.lesson_material_uploads u WHERE u.lesson_id=p_lesson AND u.ready_at IS NOT NULL
    ),'[]'::jsonb));
  END IF;
  IF p_action='download' THEN
    IF jsonb_typeof(p_body->'materialId') IS DISTINCT FROM 'string' OR p_body->>'materialId'
      !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
      RAISE EXCEPTION 'Invalid material reference' USING ERRCODE='LM001';
    END IF;
    SELECT * INTO m FROM tnm_private.lesson_material_uploads u WHERE u.id=(p_body->>'materialId')::uuid
      AND u.lesson_id=p_lesson AND u.ready_at IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Material not found' USING ERRCODE='LM004'; END IF;
    RETURN jsonb_build_object('id',m.id,'originalName',m.original_name,'sizeBytes',m.size_bytes,'sha256',m.sha256,
      'objectKey',m.lesson_id||'/'||m.id);
  END IF;

  IF session_role<>'tutor' THEN RAISE EXCEPTION 'Tutor required' USING ERRCODE='LM002'; END IF;
  IF jsonb_typeof(p_body->'operationId') IS DISTINCT FROM 'string' OR p_body->>'operationId'
      !~* '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
    RAISE EXCEPTION 'Invalid material operation identifier' USING ERRCODE='LM001';
  END IF;
  op:=(p_body->>'operationId')::uuid;
  parent_request:=tnm_private.request_tuition_lock(l.request_id,false);
  SELECT x.* INTO l FROM public.lessons x WHERE x.id=p_lesson AND x.request_id=parent_request.id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.tutor_profiles t WHERE t.id=l.tutor_id AND t.user_id=p_actor)
    OR NOT EXISTS (SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) a
      JOIN public.users u ON u.id=a.account_id WHERE a.account_id=p_actor AND a.role='tutor'
        AND a.expires_at>clock_timestamp() AND u.status='active') THEN
    RAISE EXCEPTION 'Lesson material access denied' USING ERRCODE='LM002';
  END IF;

  SELECT * INTO m FROM tnm_private.lesson_material_uploads u WHERE u.uploaded_by=p_actor AND u.operation_id=op FOR UPDATE;
  IF FOUND AND m.lesson_id<>p_lesson THEN RAISE EXCEPTION 'Material operation conflict' USING ERRCODE='LM009'; END IF;
  IF p_action='intent' THEN
    IF (p_body - ARRAY['operationId','kind','originalName','sizeBytes','sha256']) <> '{}'::jsonb
      OR coalesce(p_body->>'kind','') NOT IN ('lesson_material','homework','reference')
      OR jsonb_typeof(p_body->'originalName') IS DISTINCT FROM 'string'
      OR length(btrim(p_body->>'originalName')) NOT BETWEEN 1 AND 255
      OR p_body->>'originalName' ~ '[[:cntrl:]]'
      OR jsonb_typeof(p_body->'sizeBytes') IS DISTINCT FROM 'number'
      OR p_body->>'sizeBytes' !~ '^[1-9][0-9]{0,6}$' OR (p_body->>'sizeBytes')::numeric >6291456
      OR jsonb_typeof(p_body->'sha256') IS DISTINCT FROM 'string'
      OR p_body->>'sha256' !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'Invalid lesson material' USING ERRCODE='LM001';
    END IF;
    IF m.id IS NOT NULL AND (m.kind,m.original_name,m.size_bytes,m.sha256) IS DISTINCT FROM (
      p_body->>'kind',btrim(p_body->>'originalName'),(p_body->>'sizeBytes')::integer,p_body->>'sha256'
    ) THEN RAISE EXCEPTION 'Material operation conflict' USING ERRCODE='LM009'; END IF;
  ELSIF (p_body - 'operationId') <> '{}'::jsonb THEN
    RAISE EXCEPTION 'Invalid material completion' USING ERRCODE='LM001';
  END IF;

  IF m.ready_at IS NULL AND (parent_request.status<>'accepted' OR l.status IN ('cancelled','no_show')) THEN
    RAISE EXCEPTION 'Lesson is closed to material submission' USING ERRCODE='LM009';
  END IF;
  IF p_action='intent' THEN
    IF m.id IS NULL THEN
      INSERT INTO tnm_private.lesson_material_uploads(operation_id,lesson_id,uploaded_by,kind,original_name,size_bytes,sha256)
      VALUES (op,p_lesson,p_actor,p_body->>'kind',btrim(p_body->>'originalName'),(p_body->>'sizeBytes')::integer,p_body->>'sha256')
      RETURNING * INTO m;
    END IF;
    RETURN jsonb_build_object('id',m.id,'objectKey',m.lesson_id||'/'||m.id,'readyAt',m.ready_at);
  END IF;

  IF m.id IS NULL THEN RAISE EXCEPTION 'Material intent not found' USING ERRCODE='LM004'; END IF;
  IF m.ready_at IS NOT NULL THEN RETURN tnm_private.lesson_material_metadata(m); END IF;
  object_key:=m.lesson_id||'/'||m.id;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-materials-private'
    AND o.name=object_key AND o.metadata->>'size'=m.size_bytes::text) THEN
    RAISE EXCEPTION 'Upload has not been confirmed in private storage' USING ERRCODE='LM009';
  END IF;
  SELECT CASE WHEN m.kind='lesson_material' THEN o.main_deadline_at ELSE o.supplements_deadline_at END INTO material_deadline
  FROM tnm_private.class_material_obligation_state(l.request_id,clock_timestamp()) o WHERE o.lesson_id=p_lesson;
  ready_time:=clock_timestamp();
  INSERT INTO public.lesson_materials(id,lesson_id,uploaded_by,kind,storage_key,original_name,mime_type,size_bytes,sha256,created_at)
  VALUES (m.id,p_lesson,p_actor,m.kind,object_key,m.original_name,'application/octet-stream',m.size_bytes,m.sha256,ready_time);
  UPDATE tnm_private.lesson_material_uploads u SET ready_at=ready_time,deadline_at=material_deadline WHERE u.id=m.id RETURNING * INTO m;
  RETURN tnm_private.lesson_material_metadata(m);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.class_material_obligation_state(p_request uuid,p_as_of timestamptz)
RETURNS TABLE(lesson_id uuid,original_ordinal integer,main_deadline_at timestamptz,
  supplements_deadline_at timestamptz,obligation_state text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH original_schedule AS (
    SELECT l.id,w.original_ordinal,l.starts_at,l.ends_at,l.status,l.tutor_id,
      lead(l.starts_at) OVER (ORDER BY w.original_ordinal) AS next_original_start
    FROM tnm_private.lesson_completion_windows w
    JOIN public.lessons l ON l.id=w.lesson_id AND l.request_id=w.request_id
    WHERE w.request_id=p_request
  )
  SELECT s.id,s.original_ordinal,s.starts_at,coalesce(s.next_original_start,s.ends_at+interval '24 hours'),
    CASE
      WHEN s.status='cancelled' AND EXISTS (SELECT 1 FROM public.lesson_cancellations c WHERE c.lesson_id=s.id
        AND c.absence_notice_id IS NOT NULL AND c.cancelled_at<s.starts_at) THEN 'cancelled_before_teaching'
      WHEN p_as_of IS NULL OR p_as_of<coalesce(s.next_original_start,s.ends_at+interval '24 hours') THEN 'window_open'
      WHEN EXISTS (
        SELECT 1 FROM public.lesson_materials m JOIN public.tutor_profiles t ON t.id=s.tutor_id AND t.user_id=m.uploaded_by
        LEFT JOIN tnm_private.lesson_material_uploads u ON u.id=m.id AND u.ready_at=m.created_at
          AND (u.lesson_id,u.uploaded_by,u.kind,u.size_bytes,u.sha256)=(m.lesson_id,m.uploaded_by,m.kind,m.size_bytes,m.sha256::text)
        WHERE m.lesson_id=s.id AND u.id IS NULL
      ) THEN 'unverified_file_readiness'
      ELSE 'deadline_elapsed_with_resolved_materials' END
  FROM original_schedule s
  ORDER BY s.original_ordinal;
$$;

CREATE OR REPLACE FUNCTION tnm_private.class_material_obligations_ready(p_request uuid,p_as_of timestamptz)
RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT coalesce((
    SELECT p_as_of IS NOT NULL AND reservation.session_count>0
      AND count(o.lesson_id)=reservation.session_count
      AND min(o.original_ordinal)=1 AND max(o.original_ordinal)=reservation.session_count
      AND bool_and(o.obligation_state IN ('cancelled_before_teaching','deadline_elapsed_with_resolved_materials'))
    FROM tnm_private.request_tuition_reservations reservation
    CROSS JOIN LATERAL tnm_private.class_material_obligation_state(p_request,p_as_of) o
    WHERE reservation.request_id=p_request AND reservation.status='bound'
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id=p_request AND k.effective_at IS NOT NULL)
    GROUP BY reservation.session_count
  ),false);
$$;

REVOKE ALL ON FUNCTION tnm_private.lesson_material_metadata(tnm_private.lesson_material_uploads),
  tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb) TO tnm_backend;

COMMIT;
