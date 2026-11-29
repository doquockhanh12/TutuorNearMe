BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE tnm_private.lesson_material_uploads ADD COLUMN submission_deadline_at timestamptz;
ALTER TABLE tnm_private.lesson_material_uploads ADD CONSTRAINT lesson_material_submission_deadline_kind
  CHECK (submission_deadline_at IS NULL OR (kind='homework' AND isfinite(submission_deadline_at)));

CREATE OR REPLACE FUNCTION tnm_private.lesson_material_metadata(m tnm_private.lesson_material_uploads) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',m.id,'kind',m.kind,'originalName',m.original_name,'sizeBytes',m.size_bytes,
    'readyAt',m.ready_at,'deadlineAt',m.deadline_at,'onTime',m.ready_at<m.deadline_at,
    'submissionDeadlineAt',m.submission_deadline_at);
$$;

DO $migration$
DECLARE definition text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  IF strpos(definition,'  material_deadline timestamptz;')=0
    OR strpos(definition,$old$ARRAY['operationId','kind','originalName','sizeBytes','sha256']$old$)=0
    OR strpos(definition,'    IF m.id IS NULL THEN')=0
    OR strpos(definition,$old$  object_key:=m.lesson_id||'/'||m.id;$old$)=0 THEN
    RAISE EXCEPTION 'Unexpected lesson material command definition';
  END IF;
  definition:=replace(definition,'  material_deadline timestamptz;',E'  material_deadline timestamptz;\n  submission_deadline timestamptz;');
  definition:=replace(definition,$old$ARRAY['operationId','kind','originalName','sizeBytes','sha256']$old$,
    $new$ARRAY['operationId','kind','originalName','sizeBytes','sha256','submissionDeadlineAt']$new$);
  definition:=replace(definition,$old$    IF m.id IS NOT NULL AND (m.kind,m.original_name,m.size_bytes,m.sha256) IS DISTINCT FROM ($old$,
    $new$    IF p_body ? 'submissionDeadlineAt' THEN
      IF p_body->>'kind'<>'homework' OR jsonb_typeof(p_body->'submissionDeadlineAt') IS DISTINCT FROM 'string'
        OR p_body->>'submissionDeadlineAt' !~ '^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:\d{2})$' THEN
        RAISE EXCEPTION 'Invalid homework submission deadline' USING ERRCODE='LM001';
      END IF;
      submission_deadline:=(p_body->>'submissionDeadlineAt')::timestamptz;
    END IF;
    IF m.id IS NOT NULL AND (m.kind,m.original_name,m.size_bytes,m.sha256,m.submission_deadline_at) IS DISTINCT FROM ($new$);
  definition:=replace(definition,$old$(p_body->>'sizeBytes')::integer,p_body->>'sha256'
    ) THEN$old$,$new$(p_body->>'sizeBytes')::integer,p_body->>'sha256',submission_deadline
    ) THEN$new$);
  definition:=replace(definition,$old$    IF m.id IS NULL THEN
      INSERT INTO tnm_private.lesson_material_uploads(operation_id,lesson_id,uploaded_by,kind,original_name,size_bytes,sha256)
      VALUES (op,p_lesson,p_actor,p_body->>'kind',btrim(p_body->>'originalName'),(p_body->>'sizeBytes')::integer,p_body->>'sha256')
      RETURNING * INTO m;$old$,$new$    IF m.id IS NULL THEN
      IF p_body->>'kind'='homework' AND (submission_deadline IS NULL OR NOT isfinite(submission_deadline)
        OR submission_deadline<=clock_timestamp()) THEN
        RAISE EXCEPTION 'Homework requires a future submission deadline' USING ERRCODE='LM011';
      END IF;
      INSERT INTO tnm_private.lesson_material_uploads(operation_id,lesson_id,uploaded_by,kind,original_name,size_bytes,sha256,submission_deadline_at)
      VALUES (op,p_lesson,p_actor,p_body->>'kind',btrim(p_body->>'originalName'),(p_body->>'sizeBytes')::integer,p_body->>'sha256',submission_deadline)
      RETURNING * INTO m;$new$);
  definition:=replace(definition,$old$  object_key:=m.lesson_id||'/'||m.id;$old$,$new$  IF m.submission_deadline_at IS NOT NULL AND clock_timestamp()>=m.submission_deadline_at THEN
    RAISE EXCEPTION 'Homework requires a future submission deadline' USING ERRCODE='LM011';
  END IF;
  object_key:=m.lesson_id||'/'||m.id;$new$);
  EXECUTE definition;

  definition:=replace(pg_get_functiondef('tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb)'::regprocedure),chr(13),'');
  IF strpos(definition,'  object_key text;')=0
    OR strpos(definition,'  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;')=0 THEN
    RAISE EXCEPTION 'Unexpected homework submission command definition';
  END IF;
  definition:=replace(definition,'  object_key text;',E'  object_key text;\n  cutoff timestamptz;\n  submitted_time timestamptz;');
  definition:=replace(definition,$old$  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;$old$,
    $new$  SELECT * INTO submission FROM public.homework_submissions h WHERE h.id=intent.id;
  SELECT a.submission_deadline_at INTO cutoff FROM tnm_private.lesson_material_uploads a WHERE a.id=p_assignment;
  IF submission.id IS NULL AND cutoff IS NOT NULL AND clock_timestamp()>=cutoff THEN
    RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
  END IF;$new$);
  definition:=replace(definition,$old$    INSERT INTO public.homework_submissions(id,lesson_id$old$,
    $new$    submitted_time:=clock_timestamp();
    IF cutoff IS NOT NULL AND submitted_time>=cutoff THEN
      RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
    END IF;
    INSERT INTO public.homework_submissions(id,lesson_id$new$);
  definition:=replace(definition,'intent.sha256,clock_timestamp()) RETURNING',
    'intent.sha256,submitted_time) RETURNING');
  EXECUTE definition;
END $migration$;
COMMIT;
