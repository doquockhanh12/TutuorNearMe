BEGIN;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('user-avatars-private','user-avatars-private',false,10485760,ARRAY['image/png','image/jpeg'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=10485760,allowed_mime_types=EXCLUDED.allowed_mime_types;
CREATE POLICY user_avatar_browser_isolation ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
  USING(bucket_id<>'user-avatars-private') WITH CHECK(bucket_id<>'user-avatars-private');

CREATE TABLE tnm_private.user_avatar_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  expected_generation bigint NOT NULL CHECK(expected_generation>=0),
  file_name varchar(200) NOT NULL CHECK(length(btrim(file_name))>0 AND file_name !~ '[[:cntrl:]/\\]'),
  mime_type text NOT NULL CHECK(mime_type IN ('image/png','image/jpeg')),
  size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 10485760),
  sha256 char(64),
  storage_key text NOT NULL UNIQUE CHECK(storage_key ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}$'),
  state text NOT NULL DEFAULT 'pending_upload' CHECK(state IN ('pending_upload','active','deletion_requested','purging')),
  upload_expires_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ready_after timestamptz,
  lease uuid,
  lease_until timestamptz,
  retry_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(user_id,operation_id), UNIQUE(id,user_id),
  CHECK(state<>'active' OR (sha256 IS NOT NULL AND sha256 ~ '^[a-f0-9]{64}$'))
);
CREATE UNIQUE INDEX user_avatar_one_active ON tnm_private.user_avatar_uploads(user_id) WHERE state='active';
CREATE INDEX user_avatar_cleanup_due ON tnm_private.user_avatar_uploads(state,ready_after,lease_until);
CREATE INDEX user_avatar_owner ON tnm_private.user_avatar_uploads(user_id,id);
CREATE TABLE tnm_private.user_avatar_slots (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  generation bigint NOT NULL DEFAULT 0 CHECK(generation>=0),
  current_avatar_id uuid,
  FOREIGN KEY(current_avatar_id,user_id) REFERENCES tnm_private.user_avatar_uploads(id,user_id) ON DELETE RESTRICT
);
CREATE TABLE tnm_private.user_avatar_operations (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('intent','confirm','remove')),
  document_id uuid,
  target_ids uuid[] NOT NULL DEFAULT '{}',
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(user_id,operation_id)
);
ALTER TABLE tnm_private.user_avatar_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.user_avatar_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.user_avatar_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.user_avatar_uploads FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.user_avatar_slots FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.user_avatar_operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.user_avatar_uploads,tnm_private.user_avatar_slots,tnm_private.user_avatar_operations
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.user_avatar_actor(p_write boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_user public.users;
BEGIN
  IF p_write THEN
    SELECT * INTO v_user FROM public.users WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid FOR UPDATE;
  ELSE
    SELECT * INTO v_user FROM public.users WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
  END IF;
  IF v_user.id IS NULL OR v_user.status<>'active' OR v_user.role NOT IN ('learner','tutor','admin') OR (p_write AND v_user.role NOT IN ('learner','tutor')) THEN
    RAISE EXCEPTION 'Avatar access denied' USING ERRCODE='TC002';
  END IF;
  RETURN v_user.id;
END $$;
CREATE FUNCTION tnm_private.user_avatar_public(p_id uuid,p_owner uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT jsonb_build_object('id',id,'status',state,'mimeType',mime_type,'sizeBytes',size_bytes,'createdAt',created_at)
  FROM tnm_private.user_avatar_uploads WHERE id=p_id AND user_id=p_owner
$$;
CREATE FUNCTION tnm_private.user_avatar_removal_status(p_owner uuid,p_operation uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  SELECT jsonb_build_object('id',o.document_id,'status',CASE WHEN count(u.id)=0 THEN 'deleted'
    WHEN bool_or(u.state='purging') THEN 'purging' ELSE 'deletion_requested' END,
    'retryRequired',coalesce(bool_or(u.retry_required),false)) || CASE WHEN count(u.id)>0 THEN
    jsonb_build_object('retryAfter',greatest(1,ceil(extract(epoch FROM max(greatest(u.ready_after,coalesce(u.lease_until,u.ready_after)))-clock_timestamp())))::integer) ELSE '{}'::jsonb END
  FROM tnm_private.user_avatar_operations o LEFT JOIN tnm_private.user_avatar_uploads u ON u.id=ANY(o.target_ids)
  WHERE o.user_id=p_owner AND o.operation_id=p_operation AND o.action='remove'
  GROUP BY o.document_id
$$;
CREATE FUNCTION tnm_private.user_avatar_read(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_result jsonb;
BEGIN
  PERFORM tnm_private.user_avatar_actor(false);
  SELECT jsonb_build_object('avatar',tnm_private.user_avatar_public(u.id,u.user_id),'storageKey',u.storage_key,'expiresAt',u.upload_expires_at)
    INTO v_result FROM tnm_private.user_avatar_slots s JOIN tnm_private.user_avatar_uploads u ON u.id=s.current_avatar_id AND u.user_id=s.user_id
    WHERE s.user_id=p_user AND u.state='active';
  RETURN v_result;
END $$;
CREATE FUNCTION tnm_private.user_avatar_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_user uuid:=tnm_private.user_avatar_actor(true); v_slot tnm_private.user_avatar_slots;
  v_upload tnm_private.user_avatar_uploads; v_op tnm_private.user_avatar_operations;
  v_id uuid:=p_id; v_request jsonb:=CASE WHEN p_action='confirm' THEN '{}'::jsonb ELSE p_payload END; v_targets uuid[];
BEGIN
  IF p_action NOT IN ('intent','inspect','confirm','remove') OR p_payload IS NULL THEN
    RAISE EXCEPTION 'Invalid avatar command' USING ERRCODE='22023'; END IF;
  INSERT INTO tnm_private.user_avatar_slots(user_id) VALUES(v_user) ON CONFLICT DO NOTHING;
  SELECT * INTO v_slot FROM tnm_private.user_avatar_slots WHERE user_id=v_user FOR UPDATE;
  IF p_action IN ('intent','confirm','remove') THEN
    IF p_operation IS NULL OR substring(p_operation::text,15,1)<>'4' THEN RAISE EXCEPTION 'Invalid operation' USING ERRCODE='22023'; END IF;
    SELECT * INTO v_op FROM tnm_private.user_avatar_operations WHERE user_id=v_user AND operation_id=p_operation;
    IF FOUND THEN
      IF v_op.action<>p_action OR v_op.payload<>v_request OR (p_id IS NOT NULL AND v_op.document_id IS DISTINCT FROM p_id) THEN
        RAISE EXCEPTION 'Operation already bound' USING ERRCODE='TC004'; END IF;
      v_id:=v_op.document_id;
      IF p_action='remove' THEN RETURN tnm_private.user_avatar_removal_status(v_user,p_operation); END IF;
      IF p_action='confirm' THEN
        IF NOT EXISTS(SELECT 1 FROM tnm_private.user_avatar_uploads WHERE id=v_id AND state='active') THEN
          RAISE EXCEPTION 'Avatar operation is closed' USING ERRCODE='TC004'; END IF;
        RETURN tnm_private.user_avatar_public(v_id,v_user);
      END IF;
    END IF;
  END IF;
  IF p_action='remove' THEN
    SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO v_targets FROM tnm_private.user_avatar_uploads
      WHERE user_id=v_user AND state IN ('active','pending_upload','deletion_requested','purging');
    UPDATE tnm_private.user_avatar_uploads SET state='deletion_requested',
      ready_after=greatest(clock_timestamp()+interval '61 seconds',upload_expires_at+interval '10 minutes')
      WHERE user_id=v_user AND state IN ('active','pending_upload');
    UPDATE tnm_private.user_avatar_slots SET current_avatar_id=NULL,generation=generation+1 WHERE user_id=v_user;
    INSERT INTO tnm_private.user_avatar_operations(user_id,operation_id,action,document_id,target_ids,payload)
      VALUES(v_user,p_operation,'remove',v_slot.current_avatar_id,v_targets,'{}');
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,correlation_id,metadata)
      VALUES(v_user,'user_avatar_remove','user_avatar',coalesce(v_slot.current_avatar_id,v_user),p_operation,'{}');
    RETURN tnm_private.user_avatar_removal_status(v_user,p_operation);
  END IF;
  IF p_action='intent' AND v_op.operation_id IS NULL THEN
    IF NOT coalesce(p_payload->>'mimeType' IN ('image/png','image/jpeg'),false)
      OR NOT coalesce((p_payload->>'sizeBytes')::integer BETWEEN 1 AND 10485760,false)
      OR NOT coalesce(length(btrim(p_payload->>'fileName')) BETWEEN 1 AND 200,false)
      OR p_payload->>'fileName' ~ '[[:cntrl:]/\\]' THEN RAISE EXCEPTION 'Invalid image metadata' USING ERRCODE='22023'; END IF;
    v_id:=gen_random_uuid();
    INSERT INTO tnm_private.user_avatar_uploads(id,user_id,operation_id,expected_generation,file_name,mime_type,size_bytes,storage_key)
      VALUES(v_id,v_user,p_operation,v_slot.generation,p_payload->>'fileName',p_payload->>'mimeType',(p_payload->>'sizeBytes')::integer,
        gen_random_uuid()::text||'/'||gen_random_uuid()::text);
    INSERT INTO tnm_private.user_avatar_operations(user_id,operation_id,action,document_id,payload)
      VALUES(v_user,p_operation,'intent',v_id,v_request);
  END IF;
  SELECT * INTO v_upload FROM tnm_private.user_avatar_uploads WHERE id=v_id AND user_id=v_user FOR UPDATE;
  IF v_upload.id IS NULL THEN RAISE EXCEPTION 'Avatar not found' USING ERRCODE='TC003'; END IF;
  IF p_action='intent' THEN
    IF v_upload.state<>'pending_upload' OR v_upload.expected_generation<>v_slot.generation
      OR v_upload.created_at<clock_timestamp()-interval '2 hours' THEN RAISE EXCEPTION 'Avatar upload closed' USING ERRCODE='TC004'; END IF;
    UPDATE tnm_private.user_avatar_uploads SET upload_expires_at=clock_timestamp()+interval '2 hours 1 minute' WHERE id=v_id RETURNING * INTO v_upload;
  ELSIF p_action='confirm' THEN
    IF v_upload.state='active' AND v_slot.current_avatar_id=v_id THEN
      INSERT INTO tnm_private.user_avatar_operations(user_id,operation_id,action,document_id,payload)
        VALUES(v_user,p_operation,'confirm',v_id,'{}');
      RETURN tnm_private.user_avatar_public(v_id,v_user);
    END IF;
    IF v_upload.state<>'pending_upload' OR v_upload.expected_generation<>v_slot.generation OR v_upload.upload_expires_at<clock_timestamp() THEN
      RAISE EXCEPTION 'Avatar upload closed' USING ERRCODE='TC004'; END IF;
    IF p_payload->>'mimeType' IS DISTINCT FROM v_upload.mime_type OR (p_payload->>'sizeBytes')::integer IS DISTINCT FROM v_upload.size_bytes
      OR NOT coalesce(p_payload->>'sha256' ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'Invalid image evidence' USING ERRCODE='22023'; END IF;
    UPDATE tnm_private.user_avatar_uploads SET state='deletion_requested',
      ready_after=greatest(clock_timestamp()+interval '61 seconds',upload_expires_at+interval '10 minutes')
      WHERE id=v_slot.current_avatar_id AND user_id=v_user AND state='active';
    UPDATE tnm_private.user_avatar_uploads SET state='active',sha256=p_payload->>'sha256' WHERE id=v_id;
    UPDATE tnm_private.user_avatar_slots SET current_avatar_id=v_id,generation=generation+1 WHERE user_id=v_user;
    INSERT INTO tnm_private.user_avatar_operations(user_id,operation_id,action,document_id,payload)
      VALUES(v_user,p_operation,'confirm',v_id,'{}');
  END IF;
  IF p_action IN ('intent','confirm') THEN
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,correlation_id,metadata)
      VALUES(v_user,'user_avatar_'||p_action,'user_avatar',v_id,p_operation,'{}');
  END IF;
  IF p_action IN ('intent','inspect') THEN
    RETURN jsonb_build_object('avatar',tnm_private.user_avatar_public(v_id,v_user),'storageKey',v_upload.storage_key,'expiresAt',v_upload.upload_expires_at);
  END IF;
  RETURN tnm_private.user_avatar_public(v_id,v_user);
END $$;

CREATE FUNCTION tnm_private.user_avatar_cleanup_claim(p_user uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_rows jsonb;
BEGIN
  WITH expired AS (
    SELECT id FROM tnm_private.user_avatar_uploads WHERE state='pending_upload'
      AND upload_expires_at<clock_timestamp()-interval '10 minutes' AND (p_user IS NULL OR user_id=p_user)
      ORDER BY upload_expires_at LIMIT 10 FOR UPDATE SKIP LOCKED
  ) UPDATE tnm_private.user_avatar_uploads u SET state='deletion_requested',ready_after=u.upload_expires_at+interval '10 minutes'
      FROM expired e WHERE u.id=e.id;
  WITH due AS (
    SELECT u.id FROM tnm_private.user_avatar_uploads u WHERE u.state IN ('deletion_requested','purging')
      AND u.ready_after<=clock_timestamp() AND (u.lease_until IS NULL OR u.lease_until<clock_timestamp())
      AND (p_user IS NULL OR u.user_id=p_user)
      AND NOT EXISTS(SELECT 1 FROM tnm_private.user_avatar_slots s WHERE s.current_avatar_id=u.id)
      ORDER BY u.ready_after LIMIT 10 FOR UPDATE OF u SKIP LOCKED
  ), claimed AS (
    UPDATE tnm_private.user_avatar_uploads u SET state='purging',lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes',retry_required=false
      FROM due WHERE u.id=due.id RETURNING u.id,u.storage_key,u.lease
  ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'storageKey',storage_key,'lease',lease)),'[]') INTO v_rows FROM claimed;
  RETURN v_rows;
END $$;
CREATE FUNCTION tnm_private.user_avatar_cleanup_complete(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_owner uuid; v_upload tnm_private.user_avatar_uploads;
BEGIN
  SELECT user_id INTO v_owner FROM tnm_private.user_avatar_uploads WHERE id=p_id;
  PERFORM 1 FROM public.users WHERE id=v_owner FOR UPDATE;
  SELECT * INTO v_upload FROM tnm_private.user_avatar_uploads WHERE id=p_id FOR UPDATE;
  IF v_upload.id IS NULL OR v_upload.state<>'purging' OR v_upload.lease IS DISTINCT FROM p_lease
    OR v_upload.lease_until<=clock_timestamp() OR v_upload.ready_after>clock_timestamp()
    OR EXISTS(SELECT 1 FROM tnm_private.user_avatar_slots WHERE current_avatar_id=p_id) THEN
    RAISE EXCEPTION 'Avatar deletion lease invalid' USING ERRCODE='TC004'; END IF;
  UPDATE tnm_private.user_avatar_operations SET payload='{}' WHERE document_id=p_id;
  DELETE FROM tnm_private.user_avatar_uploads WHERE id=p_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(NULL,'user_avatar_deleted','user_avatar',p_id,'{}');
END $$;
CREATE FUNCTION tnm_private.user_avatar_cleanup_failed(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
  UPDATE tnm_private.user_avatar_uploads SET state='deletion_requested',retry_required=true,lease=NULL,lease_until=clock_timestamp()+interval '1 minute'
    WHERE id=p_id AND lease=p_lease
$$;
REVOKE ALL ON FUNCTION tnm_private.user_avatar_actor(boolean),tnm_private.user_avatar_public(uuid,uuid),
  tnm_private.user_avatar_removal_status(uuid,uuid),tnm_private.user_avatar_read(uuid),
  tnm_private.user_avatar_command(text,uuid,uuid,jsonb),tnm_private.user_avatar_cleanup_claim(uuid),
  tnm_private.user_avatar_cleanup_complete(uuid,uuid),tnm_private.user_avatar_cleanup_failed(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.user_avatar_read(uuid),tnm_private.user_avatar_command(text,uuid,uuid,jsonb),
  tnm_private.user_avatar_cleanup_claim(uuid),tnm_private.user_avatar_cleanup_complete(uuid,uuid),tnm_private.user_avatar_cleanup_failed(uuid,uuid) TO tnm_backend;
COMMIT;
