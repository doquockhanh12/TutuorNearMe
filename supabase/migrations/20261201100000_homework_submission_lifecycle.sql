BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.homework_submissions
  ADD COLUMN attempt_kind text,
  ADD COLUMN attempt_number integer,
  ADD COLUMN content_revision integer NOT NULL DEFAULT 1 CHECK (content_revision > 0),
  ADD COLUMN tutor_download_requested_at timestamptz,
  ADD COLUMN tutor_download_revision integer,
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT homework_download_revision_check CHECK (
    (tutor_download_requested_at IS NULL AND tutor_download_revision IS NULL)
    OR (tutor_download_requested_at IS NOT NULL AND tutor_download_revision IS NOT NULL
      AND tutor_download_revision = content_revision AND deleted_at IS NULL));

WITH ordered AS (
  SELECT id,row_number() OVER (PARTITION BY assignment_id,lesson_id,learner_id ORDER BY submitted_at,id)::integer AS ordinal
  FROM public.homework_submissions WHERE assignment_id IS NOT NULL
)
UPDATE public.homework_submissions h SET attempt_kind=CASE ordered.ordinal WHEN 1 THEN 'initial' ELSE 'resubmission' END,
  attempt_number=ordered.ordinal FROM ordered WHERE ordered.id=h.id;

ALTER TABLE public.homework_submissions ADD CONSTRAINT homework_attempt_kind_check CHECK (
  (assignment_id IS NULL AND attempt_kind IS NULL AND attempt_number IS NULL)
  OR (assignment_id IS NOT NULL AND attempt_kind IS NOT NULL AND attempt_kind IN ('initial','resubmission')
    AND attempt_number IS NOT NULL AND attempt_number>0));
CREATE UNIQUE INDEX homework_submission_attempt_key ON public.homework_submissions(assignment_id,lesson_id,learner_id,attempt_number);

CREATE TABLE tnm_private.homework_submission_versions (
  submission_id uuid NOT NULL REFERENCES public.homework_submissions(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  storage_key text NOT NULL,
  storage_object_id uuid,
  storage_version text,
  original_name text NOT NULL,
  size_bytes bigint NOT NULL,
  sha256 text,
  submitted_at timestamptz NOT NULL,
  ready_at timestamptz NOT NULL,
  retired_at timestamptz,
  PRIMARY KEY (submission_id,revision)
);
CREATE INDEX homework_submission_version_key_idx ON tnm_private.homework_submission_versions(storage_key);

-- Historical dates and grades are kept verbatim. Storage identity is bound only when an object still exists.
INSERT INTO tnm_private.homework_submission_versions(
  submission_id,revision,storage_key,storage_object_id,storage_version,original_name,size_bytes,sha256,submitted_at,ready_at
)
SELECT h.id,1,h.storage_key,o.id,o.version,h.original_name,h.size_bytes,h.sha256,h.submitted_at,h.ready_at
  FROM public.homework_submissions h LEFT JOIN storage.objects o ON o.bucket_id='lesson-materials-private'
    AND o.name=h.storage_key AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false';

ALTER TABLE tnm_private.homework_submission_grades ADD COLUMN content_revision integer NOT NULL DEFAULT 1;
ALTER TABLE tnm_private.homework_submission_grades ADD FOREIGN KEY (submission_id,content_revision)
  REFERENCES tnm_private.homework_submission_versions(submission_id,revision) ON DELETE RESTRICT;

ALTER TABLE tnm_private.homework_upload_intents
  ADD COLUMN flow_action text CHECK (flow_action IN ('intent','replace-intent')),
  ADD COLUMN attempt_kind text CHECK (attempt_kind IN ('initial','resubmission')),
  ADD COLUMN cycle integer CHECK (cycle >= 0),
  ADD COLUMN predecessor_id uuid REFERENCES public.homework_submissions(id) ON DELETE RESTRICT,
  ADD COLUMN target_submission_id uuid REFERENCES public.homework_submissions(id) ON DELETE RESTRICT,
  ADD COLUMN expected_revision integer CHECK (expected_revision>0),
  ADD COLUMN deadline_at timestamptz,
  ADD COLUMN upload_lease_until timestamptz,
  ADD COLUMN result jsonb,
  ADD COLUMN rejection_reason text CHECK (rejection_reason IN ('deadline','conflict','verification'));

CREATE TABLE tnm_private.homework_delete_receipts (
  learner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  submission_id uuid NOT NULL REFERENCES public.homework_submissions(id) ON DELETE RESTRICT,
  expected_revision integer NOT NULL CHECK (expected_revision>0),
  deleted_at timestamptz NOT NULL,
  PRIMARY KEY (learner_id,operation_id)
);

CREATE TABLE tnm_private.homework_storage_cleanup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id uuid REFERENCES tnm_private.homework_upload_intents(id) ON DELETE RESTRICT,
  storage_key text NOT NULL,
  storage_object_id uuid NOT NULL,
  storage_version text,
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retry_at timestamptz NOT NULL DEFAULT '-infinity',
  completed_at timestamptz,
  UNIQUE (storage_key,storage_object_id)
);
CREATE INDEX homework_storage_cleanup_pending ON tnm_private.homework_storage_cleanup(retry_at,id) WHERE completed_at IS NULL;

ALTER TABLE tnm_private.homework_submission_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.homework_delete_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.homework_storage_cleanup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.homework_submission_versions,tnm_private.homework_delete_receipts,tnm_private.homework_storage_cleanup
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.homework_protect_ready_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_TABLE_SCHEMA='tnm_private' THEN
    IF OLD.kind='homework' AND OLD.ready_at IS NOT NULL THEN
      RAISE EXCEPTION 'A ready homework assignment is immutable' USING ERRCODE='LM009';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM tnm_private.lesson_material_uploads a WHERE a.id=OLD.id
    AND a.kind='homework' AND a.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'A ready homework assignment is immutable' USING ERRCODE='LM009';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER homework_lock_ready_upload BEFORE UPDATE OR DELETE ON tnm_private.lesson_material_uploads
FOR EACH ROW EXECUTE FUNCTION tnm_private.homework_protect_ready_assignment();
CREATE TRIGGER homework_lock_ready_material BEFORE UPDATE OR DELETE ON public.lesson_materials
FOR EACH ROW EXECUTE FUNCTION tnm_private.homework_protect_ready_assignment();

CREATE FUNCTION tnm_private.homework_submission_metadata(h public.homework_submissions,p_role text,p_open boolean,p_cutoff timestamptz)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',h.id,'originalName',h.original_name,'sizeBytes',h.size_bytes,
    'submittedAt',h.submitted_at,'readyAt',h.ready_at,'attemptKind',h.attempt_kind,'attemptNumber',h.attempt_number,
    'contentRevision',h.content_revision,'tutorDownloadRequestedAt',h.tutor_download_requested_at,'grade',g.grade,
    'canEdit',p_role='learner' AND c.mutable,'canDelete',p_role='learner' AND c.mutable,
    'canGrade',p_role='tutor' AND p_open AND h.deleted_at IS NULL AND h.tutor_download_revision IS NOT DISTINCT FROM h.content_revision)
  FROM (SELECT tnm_private.homework_current_grade(h.id) AS grade) g
  CROSS JOIN LATERAL (SELECT p_open AND h.deleted_at IS NULL AND h.tutor_download_requested_at IS NULL AND g.grade IS NULL
    AND (h.attempt_kind<>'initial' OR p_cutoff IS NULL OR clock_timestamp()<p_cutoff) AS mutable) c
$$;

CREATE FUNCTION tnm_private.homework_storage_object(p_key text)
RETURNS TABLE (object_id uuid,object_version text,saved_at timestamptz,size_bytes text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT o.id,o.version,o.created_at,o.metadata->>'size'
  FROM storage.objects o JOIN storage.buckets b ON b.id=o.bucket_id AND NOT b.public
    AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED'
  WHERE o.bucket_id='lesson-materials-private' AND o.name=p_key
    AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false'
$$;

CREATE FUNCTION tnm_private.homework_queue_storage_cleanup(p_intent uuid,p_key text,p_id uuid,p_version text)
RETURNS void LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
  INSERT INTO tnm_private.homework_storage_cleanup(intent_id,storage_key,storage_object_id,storage_version)
  SELECT p_intent,p_key,p_id,p_version WHERE p_id IS NOT NULL
  ON CONFLICT (storage_key,storage_object_id) DO NOTHING
$$;

-- Preserve idempotent replies for uploads already committed under the previous protocol.
UPDATE tnm_private.homework_upload_intents i
SET flow_action='intent',attempt_kind=h.attempt_kind,cycle=h.attempt_number-1,
  result=tnm_private.homework_submission_metadata(h,'learner',false,NULL)
FROM public.homework_submissions h WHERE h.id=i.id AND h.assignment_id=i.assignment_id;

CREATE OR REPLACE FUNCTION tnm_private.homework_submission_command(
  p_actor uuid,p_session uuid,p_lesson uuid,p_assignment uuid,p_action text,p_body jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  lesson public.lessons;
  assignment tnm_private.lesson_material_uploads;
  submission public.homework_submissions;
  version_row tnm_private.homework_submission_versions;
  intent tnm_private.homework_upload_intents;
  receipt tnm_private.homework_delete_receipts;
  grade tnm_private.homework_submission_grades;
  target_request uuid;
  request_status text;
  actor_role text;
  is_open boolean;
  target uuid;
  operation uuid;
  expected integer;
  cutoff timestamptz;
  latest_id uuid;
  sequence_no integer;
  has_ungraded boolean;
  attempt text;
  object_key text;
  stored record;
  allow_upload boolean := false;
  rejection text;
  now_at timestamptz;
  response jsonb;
  score numeric;
  feedback text;
  current_grade integer;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    OR tnm_private.auth_v5_session_access_scope(p_session) IS DISTINCT FROM 'business' THEN
    RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('list','intent','replace-intent','complete','discard','download','download-check','grade','delete') THEN
    RAISE EXCEPTION 'Invalid homework command' USING ERRCODE='LM001';
  END IF;
  SELECT l.request_id INTO target_request FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.id=p_lesson AND p_actor IN (l.learner_id,t.user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework not found' USING ERRCODE='LM004'; END IF;

  -- All mutations and delivery admissions serialize on the same request, then lesson, assignment and submission.
  IF p_action='list' THEN
    SELECT r.status INTO request_status FROM public.tutoring_requests r WHERE r.id=target_request;
    SELECT l.* INTO STRICT lesson FROM public.lessons l WHERE l.id=p_lesson AND l.request_id=target_request;
    SELECT a.* INTO assignment FROM tnm_private.lesson_material_uploads a WHERE a.id=p_assignment AND a.lesson_id=p_lesson;
  ELSE
    request_status := (tnm_private.request_tuition_lock(target_request,false)).status;
    SELECT l.* INTO STRICT lesson FROM public.lessons l WHERE l.id=p_lesson AND l.request_id=target_request FOR UPDATE;
    SELECT a.* INTO assignment FROM tnm_private.lesson_material_uploads a WHERE a.id=p_assignment AND a.lesson_id=p_lesson FOR UPDATE;
  END IF;
  IF assignment.id IS NULL OR assignment.kind<>'homework' OR assignment.ready_at IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.tutor_profiles t WHERE t.id=lesson.tutor_id AND t.user_id=assignment.uploaded_by
  ) THEN RAISE EXCEPTION 'Homework not found' USING ERRCODE='LM004'; END IF;

  PERFORM 1 FROM public.users u WHERE u.id=p_actor AND u.status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002'; END IF;
  SELECT s.role INTO actor_role FROM tnm_private.auth_v5_session_lookup(p_session) s
    WHERE s.account_id=p_actor AND s.expires_at>clock_timestamp()
      AND ((s.role='learner' AND lesson.learner_id=p_actor) OR (s.role='tutor' AND assignment.uploaded_by=p_actor));
  IF NOT FOUND THEN RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002'; END IF;
  IF (p_action IN ('intent','replace-intent','complete','discard','delete') AND actor_role<>'learner')
    OR (p_action='grade' AND actor_role<>'tutor') THEN RAISE EXCEPTION 'Homework access denied' USING ERRCODE='LM002'; END IF;
  is_open := request_status IS NOT DISTINCT FROM 'accepted' AND lesson.status NOT IN ('cancelled','no_show');
  cutoff := assignment.submission_deadline_at;
  now_at := clock_timestamp();

  IF p_action IN ('list','intent','complete','discard') THEN
    SELECT coalesce(max(h.attempt_number),0),
      coalesce(bool_or(h.deleted_at IS NULL AND tnm_private.homework_current_grade(h.id) IS NULL),false)
    INTO sequence_no,has_ungraded FROM public.homework_submissions h
      WHERE h.lesson_id=p_lesson AND h.assignment_id=p_assignment AND h.learner_id=lesson.learner_id;
    SELECT h.id INTO latest_id FROM public.homework_submissions h
      WHERE h.lesson_id=p_lesson AND h.assignment_id=p_assignment AND h.learner_id=lesson.learner_id AND h.deleted_at IS NULL
      ORDER BY h.attempt_number DESC LIMIT 1;
    attempt := CASE WHEN latest_id IS NULL THEN 'initial' ELSE 'resubmission' END;
  END IF;

  IF p_action='list' THEN
    IF (p_body->>'limit')::integer IS NULL OR (p_body->>'limit')::integer NOT BETWEEN 1 AND 51
      OR (p_body->>'offset')::integer IS NULL OR (p_body->>'offset')::integer NOT BETWEEN 0 AND 500000 THEN
      RAISE EXCEPTION 'Invalid homework page' USING ERRCODE='LM001';
    END IF;
    SELECT coalesce(jsonb_agg(tnm_private.homework_submission_metadata(h.submission,actor_role,is_open,cutoff) ORDER BY h.attempt_number DESC),'[]'::jsonb)
      INTO response FROM (SELECT h0 AS submission,h0.attempt_number FROM public.homework_submissions h0
        WHERE h0.assignment_id=p_assignment AND h0.lesson_id=p_lesson AND h0.learner_id=lesson.learner_id AND h0.deleted_at IS NULL
        ORDER BY h0.attempt_number DESC LIMIT (p_body->>'limit')::integer OFFSET (p_body->>'offset')::integer) h;
    allow_upload := actor_role='learner' AND is_open AND NOT has_ungraded
      AND (attempt<>'initial' OR cutoff IS NULL OR now_at<cutoff);
    RETURN jsonb_build_object('items',response,'submissionState',jsonb_build_object('canSubmit',allow_upload,
      'kind',CASE WHEN allow_upload THEN attempt END,'awaitingGrade',has_ungraded));
  END IF;

  target := coalesce(p_body->>'submissionId',p_body->>'materialId')::uuid;
  operation := (p_body->>'operationId')::uuid;
  expected := (p_body->>'expectedRevision')::integer;

  IF p_action IN ('download','download-check','grade','delete','replace-intent') THEN
    SELECT h.* INTO submission FROM public.homework_submissions h WHERE h.id=target AND h.assignment_id=p_assignment
      AND h.lesson_id=p_lesson AND h.learner_id=lesson.learner_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Homework submission not found' USING ERRCODE='LM004'; END IF;
    SELECT v.* INTO version_row FROM tnm_private.homework_submission_versions v
      WHERE v.submission_id=submission.id AND v.revision=submission.content_revision;
  END IF;

  IF p_action IN ('download','download-check') THEN
    IF submission.deleted_at IS NOT NULL OR version_row.retired_at IS NOT NULL THEN
      RAISE EXCEPTION 'Homework submission not found' USING ERRCODE='LM004';
    END IF;
    IF p_action='download-check' AND (p_body->>'contentRevision')::integer IS DISTINCT FROM submission.content_revision THEN
      RAISE EXCEPTION 'Homework content revision changed' USING ERRCODE='LM012';
    END IF;
    IF version_row.storage_object_id IS NULL OR version_row.sha256 IS NULL OR NOT EXISTS (
      SELECT 1 FROM tnm_private.homework_storage_object(version_row.storage_key) s
      WHERE s.object_id=version_row.storage_object_id AND s.object_version IS NOT DISTINCT FROM version_row.storage_version
        AND s.size_bytes=version_row.size_bytes::text) THEN
      RAISE EXCEPTION 'Homework Storage evidence unavailable' USING ERRCODE='TF006';
    END IF;
    IF p_action='download' AND actor_role='tutor' AND submission.tutor_download_requested_at IS NULL THEN
      UPDATE public.homework_submissions SET tutor_download_requested_at=now_at,tutor_download_revision=content_revision WHERE id=target;
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES(p_actor,'homework.tutor_download_requested','homework_submissions',target,jsonb_build_object('contentRevision',submission.content_revision));
    END IF;
    RETURN jsonb_build_object('id',submission.id,'objectKey',version_row.storage_key,'originalName',version_row.original_name,
      'sizeBytes',version_row.size_bytes,'sha256',version_row.sha256,'contentRevision',version_row.revision,
      'storageObjectId',version_row.storage_object_id,'storageVersion',version_row.storage_version);
  END IF;

  IF operation IS NULL THEN RAISE EXCEPTION 'Homework operation ID required' USING ERRCODE='LM001'; END IF;

  IF p_action='grade' THEN
    score := (p_body->>'score')::numeric;
    feedback := btrim(p_body->>'feedback');
    IF expected IS NULL OR expected NOT BETWEEN 0 AND 2147483646 OR score IS NULL OR score NOT BETWEEN 0 AND 10
      OR round(score,2)<>score OR feedback IS NULL OR char_length(feedback)>2000 OR feedback !~ '[^[:space:]]' THEN
      RAISE EXCEPTION 'Invalid homework grade' USING ERRCODE='LM001';
    END IF;
    SELECT g.* INTO grade FROM tnm_private.homework_submission_grades g WHERE g.tutor_id=p_actor AND g.operation_id=operation;
    IF FOUND THEN
      IF (grade.submission_id,grade.revision,grade.score,grade.feedback) IS DISTINCT FROM (target,expected+1,score,feedback) THEN
        RAISE EXCEPTION 'Homework grading operation conflict' USING ERRCODE='LM012';
      END IF;
      RETURN tnm_private.homework_grade_metadata(grade);
    END IF;
    IF submission.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Homework submission not found' USING ERRCODE='LM004'; END IF;
    IF NOT is_open THEN RAISE EXCEPTION 'Lesson is closed to grading' USING ERRCODE='LM009'; END IF;
    IF submission.tutor_download_revision IS DISTINCT FROM submission.content_revision THEN
      RAISE EXCEPTION 'Current version must be requested by Tutor' USING ERRCODE='LM013';
    END IF;
    SELECT coalesce(max(g.revision),0) INTO current_grade FROM tnm_private.homework_submission_grades g WHERE g.submission_id=target;
    IF current_grade<>expected THEN RAISE EXCEPTION 'Stale homework grade revision' USING ERRCODE='LM012'; END IF;
    INSERT INTO tnm_private.homework_submission_grades(submission_id,revision,tutor_id,operation_id,score,feedback,content_revision)
      VALUES(target,current_grade+1,p_actor,operation,score,feedback,submission.content_revision) RETURNING * INTO grade;
    RETURN tnm_private.homework_grade_metadata(grade);
  END IF;

  IF p_action IN ('delete','replace-intent') AND (expected IS NULL OR expected NOT BETWEEN 1 AND 2147483646) THEN
    RAISE EXCEPTION 'Invalid homework content revision' USING ERRCODE='LM001';
  END IF;
  -- Protect reuse of the same operation ID across requests and mutation types, alongside request-row locking.
  PERFORM pg_advisory_xact_lock(hashtextextended('homework:'||p_actor::text||':'||operation::text,0));
  SELECT d.* INTO receipt FROM tnm_private.homework_delete_receipts d WHERE d.learner_id=p_actor AND d.operation_id=operation;
  IF FOUND THEN
    IF p_action<>'delete' OR receipt.submission_id IS DISTINCT FROM target OR receipt.expected_revision IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'Homework operation conflict' USING ERRCODE='LM012';
    END IF;
    RETURN jsonb_build_object('id',receipt.submission_id,'deletedAt',receipt.deleted_at);
  END IF;
  SELECT i.* INTO intent FROM tnm_private.homework_upload_intents i WHERE i.learner_id=p_actor AND i.operation_id=operation FOR UPDATE;

  IF p_action='delete' THEN
    IF intent.id IS NOT NULL OR NOT is_open OR submission.deleted_at IS NOT NULL OR submission.tutor_download_requested_at IS NOT NULL
      OR tnm_private.homework_current_grade(target) IS NOT NULL OR submission.content_revision<>expected THEN
      RAISE EXCEPTION 'Homework is no longer editable' USING ERRCODE='LM012';
    END IF;
    IF submission.attempt_kind='initial' AND cutoff IS NOT NULL AND now_at>=cutoff THEN
      RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
    END IF;
    UPDATE public.homework_submissions SET deleted_at=now_at WHERE id=target;
    UPDATE tnm_private.homework_submission_versions SET retired_at=now_at WHERE submission_id=target AND revision=expected;
    PERFORM tnm_private.homework_queue_storage_cleanup(NULL,version_row.storage_key,version_row.storage_object_id,version_row.storage_version);
    INSERT INTO tnm_private.homework_delete_receipts(learner_id,operation_id,submission_id,expected_revision,deleted_at)
      VALUES(p_actor,operation,target,expected,now_at);
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(p_actor,'homework.submission_deleted','homework_submissions',target,jsonb_build_object('contentRevision',expected,'operationId',operation));
    RETURN jsonb_build_object('id',target,'deletedAt',now_at);
  END IF;

  IF intent.id IS NULL THEN
    IF p_action NOT IN ('intent','replace-intent') THEN RAISE EXCEPTION 'Homework upload intent not found' USING ERRCODE='LM004'; END IF;
    IF NOT is_open OR (p_action='intent' AND has_ungraded) OR (p_action='replace-intent' AND
      (submission.deleted_at IS NOT NULL OR submission.tutor_download_requested_at IS NOT NULL
        OR tnm_private.homework_current_grade(target) IS NOT NULL OR submission.content_revision<>expected)) THEN
      RAISE EXCEPTION 'Homework state changed' USING ERRCODE='LM012';
    END IF;
    IF p_action='replace-intent' THEN attempt:=submission.attempt_kind; END IF;
    IF attempt='initial' AND cutoff IS NOT NULL AND now_at>=cutoff THEN
      RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
    END IF;
    IF p_body->>'originalName' IS NULL OR char_length(p_body->>'originalName') NOT BETWEEN 1 AND 255
      OR (p_body->>'sizeBytes')::integer IS NULL OR (p_body->>'sizeBytes')::integer NOT BETWEEN 1 AND 6291456
      OR p_body->>'sha256' IS NULL OR p_body->>'sha256' !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'Invalid homework upload' USING ERRCODE='LM001';
    END IF;
    INSERT INTO tnm_private.homework_upload_intents(assignment_id,learner_id,operation_id,original_name,size_bytes,sha256,
      flow_action,attempt_kind,cycle,predecessor_id,target_submission_id,expected_revision,deadline_at)
    VALUES(p_assignment,p_actor,operation,p_body->>'originalName',(p_body->>'sizeBytes')::integer,p_body->>'sha256',
      p_action,attempt,sequence_no,latest_id,target,expected,CASE WHEN attempt='initial' THEN cutoff END) RETURNING * INTO intent;
  END IF;
  IF intent.flow_action IS NULL AND intent.result IS NULL AND intent.rejected_at IS NULL THEN
    RAISE EXCEPTION 'Legacy homework intent requires reconciliation' USING ERRCODE='TF006';
  END IF;
  IF intent.assignment_id<>p_assignment OR (p_action IN ('intent','replace-intent') AND
    (intent.flow_action,intent.original_name,intent.size_bytes,intent.sha256,intent.target_submission_id,intent.expected_revision)
      IS DISTINCT FROM (p_action,p_body->>'originalName',(p_body->>'sizeBytes')::integer,p_body->>'sha256',target,expected)) THEN
    RAISE EXCEPTION 'Homework operation conflict' USING ERRCODE='LM012';
  END IF;
  object_key := p_lesson::text||'/homework-submissions/'||intent.id::text;
  IF intent.result IS NOT NULL THEN
    IF p_action IN ('intent','replace-intent') THEN
      RETURN jsonb_build_object('id',intent.id,'readyAt',intent.result->'readyAt','allowUpload',false);
    END IF;
    RETURN intent.result;
  END IF;
  IF intent.rejected_at IS NOT NULL THEN
    RETURN jsonb_build_object('rejected',true,'reason',coalesce(intent.rejection_reason,'deadline'),'intentId',intent.id);
  END IF;
  SELECT s.* INTO stored FROM tnm_private.homework_storage_object(object_key) s;

  IF intent.target_submission_id IS NOT NULL THEN
    SELECT h.* INTO STRICT submission FROM public.homework_submissions h WHERE h.id=intent.target_submission_id FOR UPDATE;
    SELECT v.* INTO STRICT version_row FROM tnm_private.homework_submission_versions v
      WHERE v.submission_id=submission.id AND v.revision=submission.content_revision;
  END IF;
  IF intent.deadline_at IS NOT NULL AND stored.saved_at>=intent.deadline_at THEN rejection:='deadline';
  ELSIF NOT is_open OR (intent.flow_action='intent' AND
    (sequence_no<>intent.cycle OR latest_id IS DISTINCT FROM intent.predecessor_id OR has_ungraded)) OR
    (intent.flow_action='replace-intent' AND (submission.deleted_at IS NOT NULL OR submission.tutor_download_requested_at IS NOT NULL
      OR tnm_private.homework_current_grade(submission.id) IS NOT NULL OR submission.content_revision<>intent.expected_revision)) THEN
    rejection:='conflict';
  ELSIF stored.object_id IS NOT NULL AND stored.size_bytes IS DISTINCT FROM intent.size_bytes::text THEN rejection:='verification';
  ELSIF p_action='discard' AND stored.object_id::text IS NOT DISTINCT FROM p_body->>'storageObjectId'
    AND stored.object_version IS NOT DISTINCT FROM p_body->>'storageVersion' AND stored.object_id IS NOT NULL THEN rejection:='verification';
  END IF;
  IF rejection IS NOT NULL THEN
    UPDATE tnm_private.homework_upload_intents SET rejected_at=now_at,rejection_reason=rejection WHERE id=intent.id;
    PERFORM tnm_private.homework_queue_storage_cleanup(intent.id,object_key,stored.object_id,stored.object_version);
    RETURN jsonb_build_object('rejected',true,'reason',rejection,'intentId',intent.id);
  END IF;

  IF p_action IN ('intent','replace-intent') THEN
    IF stored.object_id IS NULL AND NOT (p_body ? 'uploadOutcomeUnknown') THEN
      IF intent.deadline_at IS NOT NULL AND now_at>=intent.deadline_at THEN
        RAISE EXCEPTION 'Homework submission deadline passed' USING ERRCODE='LM010';
      END IF;
      IF intent.upload_lease_until IS NULL OR intent.upload_lease_until<=now_at THEN
        UPDATE tnm_private.homework_upload_intents SET upload_lease_until=now_at+interval '2 minutes' WHERE id=intent.id;
        allow_upload:=true;
      END IF;
    END IF;
    RETURN jsonb_build_object('id',intent.id,'objectKey',object_key,'readyAt',NULL,'storageObjectId',stored.object_id,
      'storageVersion',stored.object_version,'allowUpload',allow_upload);
  END IF;
  IF p_action<>'complete' OR stored.object_id IS NULL OR stored.saved_at IS NULL OR stored.object_version IS NULL
    OR stored.object_id::text IS DISTINCT FROM p_body->>'storageObjectId' OR stored.object_version IS DISTINCT FROM p_body->>'storageVersion' THEN
    RAISE EXCEPTION 'Verified homework Storage object unavailable' USING ERRCODE='TF006';
  END IF;

  IF intent.flow_action='intent' THEN
    INSERT INTO public.homework_submissions(id,lesson_id,learner_id,assignment_id,storage_key,original_name,mime_type,
      size_bytes,sha256,submitted_at,ready_at,attempt_kind,attempt_number)
    VALUES(intent.id,p_lesson,p_actor,p_assignment,object_key,intent.original_name,'application/octet-stream',
      intent.size_bytes,intent.sha256,stored.saved_at,now_at,intent.attempt_kind,intent.cycle+1) RETURNING * INTO submission;
  ELSE
    UPDATE tnm_private.homework_submission_versions SET retired_at=now_at WHERE submission_id=submission.id AND revision=version_row.revision;
    PERFORM tnm_private.homework_queue_storage_cleanup(NULL,version_row.storage_key,version_row.storage_object_id,version_row.storage_version);
    UPDATE public.homework_submissions SET storage_key=object_key,original_name=intent.original_name,size_bytes=intent.size_bytes,
      sha256=intent.sha256,submitted_at=stored.saved_at,ready_at=now_at,content_revision=content_revision+1
      WHERE id=submission.id RETURNING * INTO submission;
  END IF;
  INSERT INTO tnm_private.homework_submission_versions(submission_id,revision,storage_key,storage_object_id,storage_version,
      original_name,size_bytes,sha256,submitted_at,ready_at)
    VALUES(submission.id,submission.content_revision,object_key,stored.object_id,stored.object_version,
      intent.original_name,intent.size_bytes,intent.sha256,stored.saved_at,now_at);
  response:=tnm_private.homework_submission_metadata(submission,'learner',is_open,cutoff);
  UPDATE tnm_private.homework_upload_intents SET result=response WHERE id=intent.id;
  RETURN response;
END $$;

CREATE FUNCTION tnm_private.homework_storage_cleanup_claim(p_intent uuid)
RETURNS TABLE(id uuid,object_key text) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- Recover jobs after a failed response or a writer that finished after its intent was rejected.
  WITH candidates AS (
    SELECT i.id,a.lesson_id,s.object_id,s.object_version,
      a.lesson_id::text||'/homework-submissions/'||i.id::text AS storage_key,
      coalesce(i.rejection_reason,'deadline') AS reason
    FROM tnm_private.homework_upload_intents i
    JOIN tnm_private.lesson_material_uploads a ON a.id=i.assignment_id
    CROSS JOIN LATERAL tnm_private.homework_storage_object(a.lesson_id::text||'/homework-submissions/'||i.id::text) s
    WHERE (p_intent IS NULL OR i.id=p_intent) AND i.result IS NULL AND i.cleanup_retry_at<=clock_timestamp()
      AND (i.upload_lease_until IS NULL OR i.upload_lease_until<=clock_timestamp())
      AND (i.rejected_at IS NOT NULL OR (
        (i.attempt_kind='initial' OR i.flow_action IS NULL)
        AND s.saved_at>=coalesce(i.deadline_at,CASE WHEN i.flow_action IS NULL THEN a.submission_deadline_at END)))
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_submission_versions v WHERE v.storage_key=a.lesson_id::text||'/homework-submissions/'||i.id::text)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_storage_cleanup q WHERE q.storage_key=a.lesson_id::text||'/homework-submissions/'||i.id::text
        AND q.storage_object_id=s.object_id)
    ORDER BY i.cleanup_retry_at,i.id LIMIT 4 FOR UPDATE OF i SKIP LOCKED
  ), terminal AS (
    UPDATE tnm_private.homework_upload_intents i SET rejected_at=coalesce(i.rejected_at,clock_timestamp()),rejection_reason=c.reason
    FROM candidates c WHERE i.id=c.id RETURNING i.id,c.storage_key,c.object_id,c.object_version
  )
  INSERT INTO tnm_private.homework_storage_cleanup(intent_id,storage_key,storage_object_id,storage_version)
  SELECT t.id,t.storage_key,t.object_id,t.object_version FROM terminal t
  ON CONFLICT (storage_key,storage_object_id) DO NOTHING;

  RETURN QUERY WITH eligible AS (
    SELECT q.id FROM tnm_private.homework_storage_cleanup q
    WHERE q.completed_at IS NULL AND q.retry_at<=clock_timestamp() AND (p_intent IS NULL OR q.intent_id=p_intent)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_upload_intents i WHERE i.id=q.intent_id AND
        (i.result IS NOT NULL OR i.rejected_at IS NULL OR i.upload_lease_until>clock_timestamp()))
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_submission_versions v WHERE v.storage_key=q.storage_key
        AND (v.retired_at IS NULL OR EXISTS (SELECT 1 FROM public.homework_submissions h WHERE h.id=v.submission_id
          AND h.tutor_download_revision=v.revision)))
      AND NOT EXISTS (SELECT 1 FROM tnm_private.homework_storage_object(q.storage_key) s
        WHERE (s.object_id,s.object_version) IS DISTINCT FROM (q.storage_object_id,q.storage_version))
      AND EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id='lesson-materials-private' AND NOT b.public
        AND coalesce(to_jsonb(b)->>'versioning_status','DISABLED')='DISABLED')
    ORDER BY q.retry_at,q.id LIMIT 4 FOR UPDATE OF q SKIP LOCKED
  ) UPDATE tnm_private.homework_storage_cleanup q SET retry_at=clock_timestamp()+interval '2 minutes'
    FROM eligible e WHERE q.id=e.id RETURNING q.id,q.storage_key;
END $$;

CREATE FUNCTION tnm_private.homework_storage_cleanup_ack(p_cleanup uuid,p_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE tnm_private.homework_storage_cleanup q SET completed_at=coalesce(q.completed_at,clock_timestamp())
    WHERE q.id=p_cleanup AND q.storage_key=p_key AND NOT EXISTS (
      SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-materials-private' AND o.name=p_key
        AND to_jsonb(o)->>'archived_at' IS NULL AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false'
    );
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION tnm_private.homework_grade_save(uuid,uuid,uuid,uuid,uuid,uuid,integer,numeric,text),
  tnm_private.homework_late_upload_cleanup_claim(uuid),tnm_private.homework_protect_ready_assignment(),
  tnm_private.homework_storage_object(text),tnm_private.homework_queue_storage_cleanup(uuid,text,uuid,text),
  tnm_private.homework_submission_metadata(public.homework_submissions,text,boolean,timestamptz),
  tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb),
  tnm_private.homework_storage_cleanup_claim(uuid),tnm_private.homework_storage_cleanup_ack(uuid,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.homework_submission_command(uuid,uuid,uuid,uuid,text,jsonb),
  tnm_private.homework_storage_cleanup_claim(uuid),tnm_private.homework_storage_cleanup_ack(uuid,text) TO tnm_backend;

COMMIT;
