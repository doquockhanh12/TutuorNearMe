BEGIN;
-- Keep the original category as non-authoritative history, without UPDATE of verified rows.
-- The only current category is certificate (display name: Chứng chỉ tutor).
ALTER TABLE public.tutor_verification_documents RENAME COLUMN document_type TO legacy_document_type;
ALTER TABLE public.tutor_verification_documents ALTER COLUMN legacy_document_type DROP NOT NULL;
ALTER TABLE public.tutor_verification_documents ADD COLUMN document_type varchar(40) NOT NULL DEFAULT 'certificate'
  CONSTRAINT tutor_certificate_single_category CHECK(document_type='certificate');
ALTER TABLE tnm_private.tutor_credential_uploads RENAME COLUMN document_type TO legacy_document_type;
ALTER TABLE tnm_private.tutor_credential_uploads ALTER COLUMN legacy_document_type DROP NOT NULL;
ALTER TABLE tnm_private.tutor_credential_uploads ADD COLUMN document_type text NOT NULL DEFAULT 'certificate'
  CONSTRAINT tutor_upload_single_category CHECK(document_type='certificate');
-- Preserve replay semantics after legacy transport values are normalized by the backend.
UPDATE tnm_private.tutor_credential_operations SET payload=jsonb_set(payload,'{documentType}','"certificate"'::jsonb,true)
  WHERE action='intent' AND payload->>'documentType' IN ('student_card','degree','certificate','other');
CREATE OR REPLACE FUNCTION tnm_private.tutor_credential_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_tutor uuid:=tnm_private.tutor_credential_owner(); v_upload tnm_private.tutor_credential_uploads;
  v_doc public.tutor_verification_documents; v_old public.tutor_verification_documents;
  v_operation tnm_private.tutor_credential_operations; v_id uuid:=p_id; v_public jsonb;
  v_request jsonb:=CASE WHEN p_action='confirm' THEN '{}'::jsonb ELSE p_payload END;
BEGIN
  IF p_action NOT IN ('intent','sign','inspect','confirm','access','remove') OR p_payload IS NULL THEN
    RAISE EXCEPTION 'Invalid credential command' USING ERRCODE='22023'; END IF;
  IF p_action='intent' THEN
    IF coalesce(p_payload->>'documentType','certificate') NOT IN ('student_card','degree','certificate','other') THEN
      RAISE EXCEPTION 'Invalid certificate category' USING ERRCODE='22023'; END IF;
    p_payload:=jsonb_set(p_payload,'{documentType}','"certificate"'::jsonb,true);
    v_request:=p_payload;
  END IF;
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


COMMIT;
