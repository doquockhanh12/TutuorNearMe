BEGIN;

-- No backfill: historical soft removals require a new, explicit owner request.
CREATE TABLE tnm_private.tutor_credential_deletions (
  document_id uuid PRIMARY KEY,
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  storage_key text NOT NULL,
  ready_after timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'deletion_requested' CHECK(state IN ('deletion_requested','purging')),
  lease uuid,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  retry_required boolean NOT NULL DEFAULT false,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.tutor_credential_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_credential_deletions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_credential_deletions FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
CREATE INDEX tutor_credential_deletion_due_idx ON tnm_private.tutor_credential_deletions(ready_after,lease_until);
CREATE INDEX tutor_credential_document_list_idx ON public.tutor_verification_documents(tutor_id,created_at,id);
CREATE INDEX tutor_credential_upload_list_idx ON tnm_private.tutor_credential_uploads(tutor_id,created_at,id);

-- This role cannot log in or be assumed by runtime roles. Its sole mutating grant is DELETE.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='tnm_credential_finalizer') THEN
    RAISE EXCEPTION 'tnm_credential_finalizer already exists; inspect before adoption';
  END IF;
  CREATE ROLE tnm_credential_finalizer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
END $$;
GRANT USAGE ON SCHEMA public,tnm_private TO tnm_credential_finalizer;
GRANT SELECT(document_id,state,ready_after,lease,lease_until) ON tnm_private.tutor_credential_deletions TO tnm_credential_finalizer;
GRANT SELECT(id),DELETE ON public.tutor_verification_documents TO tnm_credential_finalizer;
CREATE POLICY credential_finalizer_job_read ON tnm_private.tutor_credential_deletions FOR SELECT TO tnm_credential_finalizer USING(true);
CREATE POLICY credential_finalizer_document_read ON public.tutor_verification_documents FOR SELECT TO tnm_credential_finalizer
  USING(EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=id AND j.state='purging' AND j.ready_after<=clock_timestamp()));
CREATE POLICY credential_finalizer_document_delete ON public.tutor_verification_documents FOR DELETE TO tnm_credential_finalizer
  USING(EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=id AND j.state='purging' AND j.ready_after<=clock_timestamp()));

CREATE OR REPLACE FUNCTION public.guard_tutor_credential_mutation_v3() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,tnm_private AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF current_user<>'tnm_credential_finalizer' OR NOT EXISTS(
      SELECT 1 FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=OLD.id
        AND j.state='purging' AND j.ready_after<=clock_timestamp() AND j.lease IS NOT NULL AND j.lease_until>clock_timestamp()) THEN
      RAISE EXCEPTION 'Credential DELETE requires the controlled Storage finalizer';
    END IF;
    RETURN OLD;
  END IF;
  IF EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=OLD.id) THEN
    RAISE EXCEPTION 'Credential deletion is in progress' USING ERRCODE='TC004';
  END IF;
  IF OLD.status='verified' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Verified tutor credential is immutable; submit a new credential for re-verification';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.tutor_credential_delete_row(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  DELETE FROM public.tutor_verification_documents WHERE id=p_id
$$;
DO $$ BEGIN EXECUTE format('GRANT tnm_credential_finalizer TO %I',current_user); END $$;
GRANT CREATE ON SCHEMA tnm_private TO tnm_credential_finalizer;
ALTER FUNCTION tnm_private.tutor_credential_delete_row(uuid) OWNER TO tnm_credential_finalizer;
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION tnm_private.tutor_credential_delete_row(uuid) TO %I',current_user);
  EXECUTE format('REVOKE tnm_credential_finalizer FROM %I',current_user);
END $$;
REVOKE CREATE ON SCHEMA tnm_private FROM tnm_credential_finalizer;
REVOKE ALL ON FUNCTION tnm_private.tutor_credential_delete_row(uuid) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.tutor_credential_deletion_status(p_id uuid,p_tutor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT jsonb_build_object('id',p_id,'status',j.state,'canRemove',false,
    'retryAfter',greatest(1,ceil(extract(epoch FROM greatest(j.ready_after,coalesce(j.lease_until,j.ready_after))-clock_timestamp())))::integer,
    'retryRequired',j.retry_required)
  FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=p_id AND j.tutor_id=p_tutor
  UNION ALL
  SELECT jsonb_build_object('id',p_id,'status','deleted','canRemove',false)
  WHERE NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id)
    AND EXISTS(SELECT 1 FROM tnm_private.tutor_credential_operations WHERE document_id=p_id AND tutor_id=p_tutor AND action='remove')
$$;

CREATE FUNCTION tnm_private.tutor_credential_request_delete(p_id uuid,p_tutor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_doc public.tutor_verification_documents; v_upload tnm_private.tutor_credential_uploads;
BEGIN
  SELECT * INTO v_upload FROM tnm_private.tutor_credential_uploads WHERE id=p_id AND tutor_id=p_tutor FOR UPDATE;
  SELECT * INTO v_doc FROM public.tutor_verification_documents WHERE id=p_id AND tutor_id=p_tutor FOR UPDATE;
  IF v_upload.id IS NULL AND v_doc.id IS NULL THEN RAISE EXCEPTION 'Credential not found' USING ERRCODE='TC003'; END IF;
  IF v_doc.id IS NOT NULL AND v_upload.id IS NOT NULL AND v_doc.storage_key<>v_upload.storage_key THEN
    RAISE EXCEPTION 'Credential storage references disagree' USING ERRCODE='TC004';
  END IF;
  INSERT INTO tnm_private.tutor_credential_deletions(document_id,tutor_id,storage_key,ready_after)
  VALUES(p_id,p_tutor,coalesce(v_doc.storage_key,v_upload.storage_key),
    greatest(clock_timestamp()+interval '61 seconds',coalesce(v_upload.upload_expires_at,clock_timestamp()+interval '2 hours')+interval '10 minutes'))
  ON CONFLICT(document_id) DO NOTHING;
  IF v_doc.id IS NOT NULL THEN
    INSERT INTO tnm_private.tutor_credential_removals(document_id,tutor_id) VALUES(p_id,p_tutor) ON CONFLICT DO NOTHING;
  END IF;
  -- Unconfirmed replacements of a disappearing target cannot later become unrelated credentials.
  INSERT INTO tnm_private.tutor_credential_deletions(document_id,tutor_id,storage_key,ready_after)
  SELECT id,tutor_id,storage_key,greatest(clock_timestamp()+interval '61 seconds',upload_expires_at+interval '10 minutes')
    FROM tnm_private.tutor_credential_uploads WHERE replaces_document_id=p_id AND state='pending_upload'
  ON CONFLICT(document_id) DO NOTHING;
  INSERT INTO tnm_private.tutor_credential_operations(tutor_id,operation_id,action,document_id,payload)
    VALUES(p_tutor,gen_random_uuid(),'remove',p_id,'{}');
END $$;

CREATE OR REPLACE FUNCTION tnm_private.tutor_credential_public(p_id uuid,p_tutor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT jsonb_build_object('id',coalesce(d.id,u.id),'documentType',coalesce(d.document_type,u.document_type),
    'fileName',coalesce(u.file_name,'Tài liệu chuyên môn'),'issuer',coalesce(d.issuer,u.issuer),
    'status',CASE WHEN j.document_id IS NOT NULL THEN j.state WHEN r.document_id IS NOT NULL OR u.state IN ('removed','purging','purged') THEN 'removed'
      WHEN d.status='pending' THEN 'pending_review' WHEN d.status IS NOT NULL THEN d.status ELSE 'pending_upload' END,
    'reviewStatus',CASE WHEN j.document_id IS NULL THEN d.status END,'sizeBytes',coalesce(d.size_bytes,u.claimed_size),
    'mimeType',coalesce(d.mime_type,u.claimed_mime),'createdAt',coalesce(d.created_at,u.created_at),
    'canRemove',j.document_id IS NULL AND r.document_id IS NULL AND coalesce(u.state,'confirmed') NOT IN ('removed','purging','purged'))
    || CASE WHEN j.document_id IS NOT NULL THEN tnm_private.tutor_credential_deletion_status(p_id,p_tutor)-'id'-'status'-'canRemove' ELSE '{}'::jsonb END
  FROM public.tutor_verification_documents d FULL JOIN tnm_private.tutor_credential_uploads u ON u.id=d.id
  LEFT JOIN tnm_private.tutor_credential_removals r ON r.document_id=d.id
  LEFT JOIN tnm_private.tutor_credential_deletions j ON j.document_id=coalesce(d.id,u.id)
  WHERE coalesce(d.id,u.id)=p_id AND coalesce(d.tutor_id,u.tutor_id)=p_tutor
$$;


CREATE OR REPLACE FUNCTION tnm_private.tutor_credential_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb)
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
      IF p_action='remove' THEN RETURN tnm_private.tutor_credential_deletion_status(v_id,v_tutor); END IF;
      IF tnm_private.tutor_credential_deletion_status(v_id,v_tutor)->>'status'='deleted' THEN
        RAISE EXCEPTION 'Credential operation is closed' USING ERRCODE='TC004';
      END IF;
      IF p_action<>'intent' THEN RETURN tnm_private.tutor_credential_public(v_id,v_tutor); END IF;
    END IF;
  END IF;
  IF p_action='remove' AND tnm_private.tutor_credential_deletion_status(v_id,v_tutor) IS NOT NULL THEN
    INSERT INTO tnm_private.tutor_credential_operations(tutor_id,operation_id,action,document_id,payload)
      VALUES(v_tutor,p_operation,'remove',v_id,'{}') ON CONFLICT DO NOTHING;
    RETURN tnm_private.tutor_credential_deletion_status(v_id,v_tutor);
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
    IF EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=v_id) THEN RAISE EXCEPTION 'Upload is closed' USING ERRCODE='TC004'; END IF;
    IF v_upload.state IS DISTINCT FROM 'pending_upload' THEN RAISE EXCEPTION 'Upload is closed' USING ERRCODE='TC004'; END IF;
    IF v_upload.created_at<clock_timestamp()-interval '2 hours' THEN RAISE EXCEPTION 'Upload intent expired' USING ERRCODE='TC004'; END IF;
    -- Persist an upper bound BEFORE minting. Storage signed upload grants last two hours.
    UPDATE tnm_private.tutor_credential_uploads SET upload_expires_at=clock_timestamp()+interval '2 hours 1 minute'
      WHERE id=v_id RETURNING * INTO v_upload;
  ELSIF p_action='confirm' THEN
    IF EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=v_id)
      OR EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=v_id)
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
        PERFORM tnm_private.tutor_credential_request_delete(v_upload.replaces_document_id,v_tutor);
      END IF;
    END IF;
  ELSIF p_action='remove' THEN
    PERFORM tnm_private.tutor_credential_request_delete(v_id,v_tutor);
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
    IF p_action='access' AND (EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=v_id) OR v_upload.state IS DISTINCT FROM 'confirmed' OR v_doc.id IS NULL OR v_public->>'status'='removed'
      OR v_doc.storage_key IS DISTINCT FROM v_upload.storage_key) THEN
      RAISE EXCEPTION 'Credential file unavailable' USING ERRCODE='TC003'; END IF;
    RETURN jsonb_build_object('document',v_public,'storageKey',v_upload.storage_key,
      'state',v_upload.state,'expiresAt',v_upload.upload_expires_at);
  END IF;
  IF p_action='remove' THEN RETURN tnm_private.tutor_credential_deletion_status(v_id,v_tutor); END IF;
  RETURN v_public;
END $$;

CREATE FUNCTION tnm_private.tutor_credential_cleanup_claim(p_id uuid,p_include_orphans boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_rows jsonb;
BEGIN
  IF p_include_orphans THEN
    -- Only unconfirmed expired intents; historical removed/purged rows are deliberately excluded.
    INSERT INTO tnm_private.tutor_credential_deletions(document_id,tutor_id,storage_key,ready_after)
    SELECT u.id,u.tutor_id,u.storage_key,u.upload_expires_at+interval '10 minutes'
      FROM tnm_private.tutor_credential_uploads u
      WHERE u.state='pending_upload' AND u.upload_expires_at<clock_timestamp()-interval '10 minutes'
        AND (p_id IS NULL OR u.id=p_id)
        AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.id=u.id OR d.storage_key=u.storage_key)
      ORDER BY u.upload_expires_at LIMIT 10 FOR UPDATE OF u SKIP LOCKED
    ON CONFLICT(document_id) DO NOTHING;
  END IF;
  WITH due AS (
    SELECT j.document_id FROM tnm_private.tutor_credential_deletions j
      WHERE j.ready_after<=clock_timestamp() AND (j.lease_until IS NULL OR j.lease_until<clock_timestamp())
        AND (p_id IS NULL OR j.document_id=p_id)
        AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.storage_key=j.storage_key AND d.id<>j.document_id)
      ORDER BY j.ready_after LIMIT 10 FOR UPDATE OF j SKIP LOCKED
  ), claimed AS (
    UPDATE tnm_private.tutor_credential_deletions j SET state='purging',lease=gen_random_uuid(),
      lease_until=clock_timestamp()+interval '5 minutes',attempts=attempts+1,retry_required=false
      FROM due WHERE j.document_id=due.document_id RETURNING j.document_id,j.storage_key,j.lease
  ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',document_id,'storageKey',storage_key,'lease',lease)),'[]') INTO v_rows FROM claimed;
  RETURN v_rows;
END $$;
CREATE OR REPLACE FUNCTION tnm_private.tutor_credential_cleanup_claim() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT tnm_private.tutor_credential_cleanup_claim(NULL,false)
$$;

CREATE FUNCTION tnm_private.tutor_credential_cleanup_failed(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  UPDATE tnm_private.tutor_credential_deletions SET state='deletion_requested',retry_required=true,
    lease=NULL,lease_until=clock_timestamp()+interval '1 minute'
  WHERE document_id=p_id AND lease=p_lease
$$;

CREATE OR REPLACE FUNCTION tnm_private.tutor_credential_cleanup_complete(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_tutor uuid; v_job tnm_private.tutor_credential_deletions;
BEGIN
  SELECT tutor_id INTO v_tutor FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id;
  -- Match owner command lock order before locking coordination/document rows.
  PERFORM 1 FROM public.tutor_profiles WHERE id=v_tutor FOR UPDATE;
  SELECT * INTO v_job FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id FOR UPDATE;
  IF v_job.document_id IS NULL OR v_job.state<>'purging' OR v_job.lease IS DISTINCT FROM p_lease
    OR v_job.lease_until<=clock_timestamp() OR v_job.ready_after>clock_timestamp() THEN
    RAISE EXCEPTION 'Deletion lease expired' USING ERRCODE='TC004';
  END IF;
  IF EXISTS(SELECT 1 FROM public.tutor_verification_documents WHERE storage_key=v_job.storage_key AND id<>p_id)
    OR EXISTS(SELECT 1 FROM public.tutor_verification_documents WHERE id=p_id AND storage_key<>v_job.storage_key) THEN
    RAISE EXCEPTION 'Credential storage reference changed' USING ERRCODE='TC004';
  END IF;
  UPDATE tnm_private.tutor_credential_uploads SET replaces_document_id=NULL WHERE replaces_document_id=p_id;
  UPDATE tnm_private.tutor_credential_operations SET payload=payload-'replacesDocumentId'
    WHERE payload->>'replacesDocumentId'=p_id::text;
  DELETE FROM tnm_private.tutor_credential_removals WHERE document_id=p_id;
  PERFORM tnm_private.tutor_credential_delete_row(p_id);
  IF EXISTS(SELECT 1 FROM public.tutor_verification_documents WHERE id=p_id) THEN
    RAISE EXCEPTION 'Credential business row was not deleted' USING ERRCODE='TC004';
  END IF;
  DELETE FROM tnm_private.tutor_credential_uploads WHERE id=p_id;
  -- Keep only operation bindings, so a timed-out old intent can never mint a new document.
  UPDATE tnm_private.tutor_credential_operations SET payload='{}' WHERE document_id=p_id;
  INSERT INTO tnm_private.tutor_credential_operations(tutor_id,operation_id,action,document_id,payload)
    SELECT v_tutor,gen_random_uuid(),'remove',p_id,'{}'
    WHERE NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_operations WHERE document_id=p_id AND tutor_id=v_tutor AND action='remove');
  DELETE FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(NULL,'tutor_credential_deleted','tutor_credential',p_id,'{}');
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_credential_deletion_status(uuid,uuid),
  tnm_private.tutor_credential_request_delete(uuid,uuid),tnm_private.tutor_credential_cleanup_claim(uuid,boolean),
  tnm_private.tutor_credential_cleanup_failed(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_credential_cleanup_claim(uuid,boolean),
  tnm_private.tutor_credential_cleanup_failed(uuid,uuid) TO tnm_backend;
REVOKE ALL ON FUNCTION public.guard_tutor_credential_mutation_v3() FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

COMMIT;

