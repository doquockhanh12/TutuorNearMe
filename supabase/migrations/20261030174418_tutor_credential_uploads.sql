BEGIN;

-- Browser roles have no object policies. Only server-minted, non-upsert capabilities can upload.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('tutor-credentials-private','tutor-credentials-private',false,10485760,
  ARRAY['application/pdf','image/png','image/jpeg'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=10485760,
  allowed_mime_types=EXCLUDED.allowed_mime_types;
-- Restrictive policy also blocks future broad permissive browser policies on other buckets.
-- Signed upload/download routes validate their capability then use Storage's server principal.
CREATE POLICY tutor_credential_browser_isolation ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
  USING(bucket_id<>'tutor-credentials-private') WITH CHECK(bucket_id<>'tutor-credentials-private');

CREATE TABLE tnm_private.tutor_credential_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  document_type text NOT NULL CHECK(document_type IN ('student_card','degree','certificate','other')),
  file_name varchar(200) NOT NULL CHECK(length(btrim(file_name))>0 AND file_name !~ '[[:cntrl:]/\\]'),
  issuer varchar(200),
  claimed_mime text NOT NULL CHECK(claimed_mime IN ('application/pdf','image/png','image/jpeg')),
  claimed_size integer NOT NULL CHECK(claimed_size BETWEEN 1 AND 10485760),
  storage_key text NOT NULL UNIQUE,
  replaces_document_id uuid REFERENCES public.tutor_verification_documents(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'pending_upload' CHECK(state IN ('pending_upload','confirmed','removed','purging','purged')),
  upload_expires_at timestamptz NOT NULL DEFAULT now(),
  cleanup_after timestamptz,
  cleanup_lease uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tutor_id,operation_id),
  CHECK(storage_key ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}$')
);
CREATE INDEX tutor_credential_cleanup_due_idx ON tnm_private.tutor_credential_uploads(upload_expires_at)
  WHERE state IN ('pending_upload','removed','purging');
CREATE TABLE tnm_private.tutor_credential_removals (
  document_id uuid PRIMARY KEY REFERENCES public.tutor_verification_documents(id) ON DELETE RESTRICT,
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tnm_private.tutor_credential_operations (
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('intent','confirm','remove')),
  document_id uuid NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tutor_id,operation_id)
);
ALTER TABLE tnm_private.tutor_credential_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_removals ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_uploads FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_removals FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_credential_uploads,tnm_private.tutor_credential_removals,
  tnm_private.tutor_credential_operations FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.tutor_credential_owner() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_user public.users; v_tutor uuid;
BEGIN
  SELECT * INTO v_user FROM public.users
    WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid FOR UPDATE;
  IF v_user.id IS NULL OR v_user.role<>'tutor' OR v_user.status<>'active' THEN
    RAISE EXCEPTION 'Credential access denied' USING ERRCODE='TC002';
  END IF;
  SELECT id INTO v_tutor FROM public.tutor_profiles WHERE user_id=v_user.id FOR UPDATE;
  IF v_tutor IS NULL THEN RAISE EXCEPTION 'Credential not found' USING ERRCODE='TC003'; END IF;
  RETURN v_tutor;
END $$;

-- Internal shape deliberately excludes storage keys, hashes, reviewer IDs and rejection notes.
CREATE FUNCTION tnm_private.tutor_credential_public(p_id uuid,p_tutor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT jsonb_build_object('id',coalesce(d.id,u.id),'documentType',coalesce(d.document_type,u.document_type),
    'fileName',coalesce(u.file_name,'Tài liệu chuyên môn'),'issuer',coalesce(d.issuer,u.issuer),
    'status',CASE WHEN r.document_id IS NOT NULL OR u.state IN ('removed','purging','purged') THEN 'removed'
      WHEN d.status='pending' THEN 'pending_review' WHEN d.status IS NOT NULL THEN d.status ELSE 'pending_upload' END,
    'reviewStatus',d.status,'sizeBytes',coalesce(d.size_bytes,u.claimed_size),
    'mimeType',coalesce(d.mime_type,u.claimed_mime),'createdAt',coalesce(d.created_at,u.created_at),
    'canRemove',coalesce(d.status<>'verified',true) AND r.document_id IS NULL AND coalesce(u.state,'confirmed') NOT IN ('removed','purging','purged'))
  FROM public.tutor_verification_documents d FULL JOIN tnm_private.tutor_credential_uploads u ON u.id=d.id
  LEFT JOIN tnm_private.tutor_credential_removals r ON r.document_id=d.id
  WHERE coalesce(d.id,u.id)=p_id AND coalesce(d.tutor_id,u.tutor_id)=p_tutor
$$;

CREATE FUNCTION tnm_private.tutor_credential_list(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_tutor uuid:=tnm_private.tutor_credential_owner(); v_rows jsonb; v_limit integer:=(p_query->>'limit')::integer;
BEGIN
  IF v_limit IS NULL OR v_limit NOT BETWEEN 1 AND 50 OR p_query->>'page' IS NULL
    OR (p_query->>'page')::integer NOT BETWEEN 1 AND 10000 OR p_query->>'order' IS NULL
    OR p_query->>'order' NOT IN ('asc','desc') THEN RAISE EXCEPTION 'Invalid query' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(x.data ORDER BY x.position),'[]') INTO v_rows FROM (
    SELECT tnm_private.tutor_credential_public(q.id,v_tutor) AS data,
      row_number() OVER(ORDER BY CASE WHEN p_query->>'order'='asc' THEN q.created_at END ASC,
        CASE WHEN p_query->>'order'='desc' THEN q.created_at END DESC,q.id) AS position
    FROM (
      SELECT id,created_at FROM public.tutor_verification_documents WHERE tutor_id=v_tutor
      UNION ALL SELECT id,created_at FROM tnm_private.tutor_credential_uploads u WHERE tutor_id=v_tutor
        AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.id=u.id)
    ) q WHERE (p_query->>'from' IS NULL OR q.created_at>=(p_query->>'from')::timestamptz)
      AND (p_query->>'to' IS NULL OR q.created_at<=(p_query->>'to')::timestamptz)
    ORDER BY position OFFSET (((p_query->>'page')::integer-1)*v_limit) LIMIT v_limit+1
  ) x;
  RETURN v_rows;
END $$;

CREATE FUNCTION tnm_private.tutor_credential_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_tutor uuid:=tnm_private.tutor_credential_owner(); v_upload tnm_private.tutor_credential_uploads;
  v_doc public.tutor_verification_documents; v_old public.tutor_verification_documents;
  v_operation tnm_private.tutor_credential_operations; v_id uuid:=p_id; v_public jsonb;
  v_request jsonb:=CASE WHEN p_action='confirm' THEN '{}'::jsonb ELSE p_payload END;
BEGIN
  IF p_action NOT IN ('intent','sign','inspect','confirm','access','remove') OR p_payload IS NULL THEN
    RAISE EXCEPTION 'Invalid credential command' USING ERRCODE='22023'; END IF;
  IF p_action IN ('intent','confirm','remove') THEN
    IF p_operation IS NULL OR substring(p_operation::text,15,1)<>'4' THEN
      RAISE EXCEPTION 'Invalid operation' USING ERRCODE='22023'; END IF;
    SELECT * INTO v_operation FROM tnm_private.tutor_credential_operations
      WHERE tutor_id=v_tutor AND operation_id=p_operation;
    IF FOUND THEN
      IF v_operation.action<>p_action OR v_operation.payload<>v_request
        OR (p_id IS NOT NULL AND v_operation.document_id<>p_id) THEN
        RAISE EXCEPTION 'Operation already bound' USING ERRCODE='TC004'; END IF;
      v_id:=v_operation.document_id;
      IF p_action<>'intent' THEN RETURN tnm_private.tutor_credential_public(v_id,v_tutor); END IF;
    END IF;
  END IF;
  IF p_action='intent' AND v_operation.operation_id IS NULL THEN
    IF NOT coalesce(p_payload->>'documentType' IN ('student_card','degree','certificate','other'),false)
      OR NOT coalesce(p_payload->>'mimeType' IN ('application/pdf','image/png','image/jpeg'),false)
      OR NOT coalesce((p_payload->>'sizeBytes')::integer BETWEEN 1 AND 10485760,false)
      OR NOT coalesce(length(btrim(p_payload->>'fileName')) BETWEEN 1 AND 200,false)
      OR p_payload->>'fileName' ~ '[[:cntrl:]/\\]' OR length(p_payload->>'issuer')>200 THEN
      RAISE EXCEPTION 'Invalid upload metadata' USING ERRCODE='22023'; END IF;
    IF p_payload->>'replacesDocumentId' IS NOT NULL THEN
      SELECT * INTO v_old FROM public.tutor_verification_documents
        WHERE id=(p_payload->>'replacesDocumentId')::uuid AND tutor_id=v_tutor FOR UPDATE;
      IF v_old.id IS NULL THEN RAISE EXCEPTION 'Credential not found' USING ERRCODE='TC003'; END IF;
      IF v_old.status='verified' OR EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=v_old.id) THEN
        RAISE EXCEPTION 'Credential cannot be replaced' USING ERRCODE='TC004'; END IF;
    END IF;
    -- Bound outstanding grants even if a client never confirms or cancels.
    IF (SELECT count(*) FROM tnm_private.tutor_credential_uploads WHERE tutor_id=v_tutor AND state='pending_upload')>=20 THEN
      RAISE EXCEPTION 'Too many pending uploads' USING ERRCODE='TC004'; END IF;
    v_id:=gen_random_uuid();
    INSERT INTO tnm_private.tutor_credential_uploads(id,tutor_id,operation_id,document_type,file_name,issuer,
      claimed_mime,claimed_size,storage_key,replaces_document_id)
    VALUES(v_id,v_tutor,p_operation,p_payload->>'documentType',p_payload->>'fileName',p_payload->>'issuer',
      p_payload->>'mimeType',(p_payload->>'sizeBytes')::integer,gen_random_uuid()::text||'/'||gen_random_uuid()::text,
      (p_payload->>'replacesDocumentId')::uuid);
  END IF;
  SELECT * INTO v_upload FROM tnm_private.tutor_credential_uploads WHERE id=v_id AND tutor_id=v_tutor FOR UPDATE;
  SELECT * INTO v_doc FROM public.tutor_verification_documents WHERE id=v_id AND tutor_id=v_tutor FOR UPDATE;
  IF v_upload.id IS NULL AND v_doc.id IS NULL THEN RAISE EXCEPTION 'Credential not found' USING ERRCODE='TC003'; END IF;
  IF p_action IN ('intent','sign') THEN
    IF v_upload.state IS DISTINCT FROM 'pending_upload' THEN RAISE EXCEPTION 'Upload is closed' USING ERRCODE='TC004'; END IF;
    IF v_upload.created_at<clock_timestamp()-interval '2 hours' THEN RAISE EXCEPTION 'Upload intent expired' USING ERRCODE='TC004'; END IF;
    -- Persist an upper bound BEFORE minting. Storage signed upload grants last two hours.
    UPDATE tnm_private.tutor_credential_uploads SET upload_expires_at=clock_timestamp()+interval '2 hours 1 minute'
      WHERE id=v_id RETURNING * INTO v_upload;
  ELSIF p_action='confirm' THEN
    IF EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=v_id)
      OR v_upload.state IN ('removed','purging','purged') THEN RAISE EXCEPTION 'Upload is closed' USING ERRCODE='TC004'; END IF;
    IF v_doc.id IS NULL THEN
      IF v_upload.state IS DISTINCT FROM 'pending_upload' THEN RAISE EXCEPTION 'Upload is closed' USING ERRCODE='TC004'; END IF;
      IF p_payload->>'mimeType' IS DISTINCT FROM v_upload.claimed_mime
        OR (p_payload->>'sizeBytes')::integer IS DISTINCT FROM v_upload.claimed_size
        OR NOT coalesce(p_payload->>'sha256' ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'Invalid content metadata' USING ERRCODE='22023'; END IF;
      IF v_upload.replaces_document_id IS NOT NULL THEN
        SELECT * INTO v_old FROM public.tutor_verification_documents WHERE id=v_upload.replaces_document_id AND tutor_id=v_tutor FOR UPDATE;
        IF v_old.id IS NULL OR v_old.status='verified' OR EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=v_old.id) THEN
          RAISE EXCEPTION 'Replacement target changed' USING ERRCODE='TC004'; END IF;
      END IF;
      INSERT INTO public.tutor_verification_documents(id,tutor_id,document_type,storage_key,issuer,mime_type,size_bytes,sha256)
      VALUES(v_id,v_tutor,v_upload.document_type,v_upload.storage_key,v_upload.issuer,p_payload->>'mimeType',
        (p_payload->>'sizeBytes')::integer,p_payload->>'sha256');
      UPDATE tnm_private.tutor_credential_uploads SET state='confirmed' WHERE id=v_id;
      IF v_upload.replaces_document_id IS NOT NULL THEN
        INSERT INTO tnm_private.tutor_credential_removals(document_id,tutor_id) VALUES(v_upload.replaces_document_id,v_tutor);
      END IF;
    END IF;
  ELSIF p_action='remove' THEN
    IF v_doc.status='verified' THEN RAISE EXCEPTION 'Verified credential is immutable' USING ERRCODE='TC004'; END IF;
    IF v_doc.id IS NOT NULL THEN
      INSERT INTO tnm_private.tutor_credential_removals(document_id,tutor_id) VALUES(v_id,v_tutor) ON CONFLICT DO NOTHING;
    ELSIF v_upload.state='pending_upload' THEN
      UPDATE tnm_private.tutor_credential_uploads SET state='removed' WHERE id=v_id;
    END IF;
  END IF;
  IF p_action IN ('intent','confirm','remove') THEN
    INSERT INTO tnm_private.tutor_credential_operations(tutor_id,operation_id,action,document_id,payload)
      VALUES(v_tutor,p_operation,p_action,v_id,v_request) ON CONFLICT DO NOTHING;
  END IF;
  v_public:=tnm_private.tutor_credential_public(v_id,v_tutor);
  IF p_action IN ('intent','confirm','remove','access') THEN
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,correlation_id,metadata)
    VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,'tutor_credential_'||p_action,
      'tutor_credential',v_id,p_operation,jsonb_build_object('action',p_action));
  END IF;
  IF p_action IN ('intent','sign','inspect','access') THEN
    IF p_action='access' AND (v_upload.state IS DISTINCT FROM 'confirmed' OR v_doc.id IS NULL OR v_public->>'status'='removed'
      OR v_doc.storage_key IS DISTINCT FROM v_upload.storage_key) THEN
      RAISE EXCEPTION 'Credential file unavailable' USING ERRCODE='TC003'; END IF;
    RETURN jsonb_build_object('document',v_public,'storageKey',v_upload.storage_key,
      'state',v_upload.state,'expiresAt',v_upload.upload_expires_at);
  END IF;
  RETURN v_public;
END $$;

CREATE FUNCTION tnm_private.tutor_credential_cleanup_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_rows jsonb;
BEGIN
  WITH due AS (
    SELECT u.id FROM tnm_private.tutor_credential_uploads u
    WHERE u.state IN ('pending_upload','removed','purging') AND u.upload_expires_at<clock_timestamp()-interval '10 minutes'
      AND (u.cleanup_after IS NULL OR u.cleanup_after<clock_timestamp())
      AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.id=u.id OR d.storage_key=u.storage_key)
    ORDER BY u.upload_expires_at LIMIT 10 FOR UPDATE OF u SKIP LOCKED
  ), claimed AS (
    UPDATE tnm_private.tutor_credential_uploads u SET state='purging',cleanup_lease=gen_random_uuid(),
      cleanup_after=clock_timestamp()+interval '5 minutes' FROM due WHERE u.id=due.id
      RETURNING u.id,u.storage_key,u.cleanup_lease
  ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'storageKey',storage_key,'lease',cleanup_lease)),'[]') INTO v_rows FROM claimed;
  RETURN v_rows;
END $$;
CREATE FUNCTION tnm_private.tutor_credential_cleanup_complete(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  UPDATE tnm_private.tutor_credential_uploads u SET state='purged',cleanup_lease=NULL,cleanup_after=NULL
  WHERE u.id=p_id AND u.cleanup_lease=p_lease AND u.state='purging'
    AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.id=u.id OR d.storage_key=u.storage_key)
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_credential_owner(),tnm_private.tutor_credential_public(uuid,uuid),
  tnm_private.tutor_credential_list(jsonb),tnm_private.tutor_credential_command(text,uuid,uuid,jsonb),
  tnm_private.tutor_credential_cleanup_claim(),tnm_private.tutor_credential_cleanup_complete(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_credential_list(jsonb),tnm_private.tutor_credential_command(text,uuid,uuid,jsonb),
  tnm_private.tutor_credential_cleanup_claim(),tnm_private.tutor_credential_cleanup_complete(uuid,uuid) TO tnm_backend;
COMMIT;
