BEGIN;

-- Separate media data; no identity case, identity evidence or KYC decision is changed.
CREATE TABLE tnm_private.tutor_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  file_name varchar(200) NOT NULL,
  title varchar(200),
  mime_type text NOT NULL CHECK(mime_type IN ('video/mp4','video/webm')),
  size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 50000000),
  sha256 text CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  duration_seconds numeric CHECK(duration_seconds>0 AND duration_seconds<=300),
  storage_key text UNIQUE,
  replaces_video_id uuid REFERENCES tnm_private.tutor_videos(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'pending_upload' CHECK(state IN
    ('pending_upload','processing','pending_review','approved','rejected','deletion_requested','deleted')),
  upload_expires_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  cleanup_after timestamptz,
  cleanup_lease uuid,
  cleanup_lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX tutor_video_owner_idx ON tnm_private.tutor_videos(tutor_id,created_at,id);
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('tutor-videos-private','tutor-videos-private',false,50000000,ARRAY['video/mp4','video/webm'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=50000000,allowed_mime_types=EXCLUDED.allowed_mime_types;
CREATE POLICY tutor_video_browser_isolation ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING(bucket_id<>'tutor-videos-private') WITH CHECK(bucket_id<>'tutor-videos-private');

CREATE TABLE tnm_private.tutor_media_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('credential','video')),
  asset_id uuid NOT NULL,
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE RESTRICT,
  -- Only format/size/hash (and video duration) are checked. No content or truth claim.
  automatic_status text NOT NULL DEFAULT 'pending' CHECK(automatic_status IN ('pending','passed')),
  checks jsonb NOT NULL DEFAULT '{}',
  content_status text NOT NULL DEFAULT 'awaiting_checks' CHECK(content_status IN ('awaiting_checks','pending_review','approved','rejected','removed')),
  authenticity_status text NOT NULL DEFAULT 'unverified' CHECK(authenticity_status IN ('unverified','authenticated')),
  authenticity_evidence text,
  published boolean NOT NULL DEFAULT false,
  rejection_reason text,
  assigned_admin_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  lease_token uuid,
  lease_until timestamptz,
  evidence_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(kind,asset_id),
  CHECK(NOT published OR (automatic_status='passed' AND content_status='approved'))
);
CREATE UNIQUE INDEX tutor_media_one_active_admin_idx ON tnm_private.tutor_media_reviews(assigned_admin_id)
 WHERE assigned_admin_id IS NOT NULL AND content_status='pending_review';
CREATE INDEX tutor_media_next_idx ON tnm_private.tutor_media_reviews(kind,created_at,id)
 WHERE content_status='pending_review';
-- Previously confirmed bytes already passed the existing server decoder. Preserve private defaults.
INSERT INTO tnm_private.tutor_media_reviews(kind,asset_id,tutor_id,automatic_status,content_status,checks,created_at)
 SELECT 'credential',d.id,d.tutor_id,'passed','pending_review',
  jsonb_build_object('sha256',d.sha256,'formatValid',true,'sizeValid',true),d.created_at
 FROM public.tutor_verification_documents d JOIN tnm_private.tutor_credential_uploads u ON u.id=d.id AND u.state='confirmed' AND u.storage_key=d.storage_key
 WHERE d.status IN ('pending','verified') AND d.mime_type IN ('application/pdf','image/png','image/jpeg') AND d.size_bytes BETWEEN 1 AND 10485760
  AND d.sha256 ~ '^[a-f0-9]{64}$' AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=d.id)
  AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=d.id);
CREATE TABLE tnm_private.tutor_media_operations (
  actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  kind text NOT NULL,
  action text NOT NULL,
  asset_id uuid,
  payload jsonb NOT NULL,
  response jsonb,
  PRIMARY KEY(actor_id,operation_id)
);
CREATE TABLE tnm_private.tutor_media_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  asset_id uuid NOT NULL,
  task_id uuid,
  actor_id uuid,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION tnm_private.tutor_media_immutable_audit() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Media audit is append only' USING ERRCODE='42501'; END $$;
CREATE TRIGGER tutor_media_audit_immutable BEFORE UPDATE OR DELETE ON tnm_private.tutor_media_audit
 FOR EACH ROW EXECUTE FUNCTION tnm_private.tutor_media_immutable_audit();

DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['tutor_videos','tutor_media_reviews','tutor_media_operations','tutor_media_audit'] LOOP
  EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',n);
  EXECUTE format('ALTER TABLE tnm_private.%I FORCE ROW LEVEL SECURITY',n);
  EXECUTE format('REVOKE ALL ON tnm_private.%I FROM PUBLIC,anon,authenticated,service_role,tnm_backend',n);
 END LOOP;
END $$;

CREATE FUNCTION tnm_private.tutor_media_audit_event(p_kind text,p_asset uuid,p_task uuid,p_action text,p_metadata jsonb DEFAULT '{}') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO tnm_private.tutor_media_audit(kind,asset_id,task_id,actor_id,action,metadata)
 VALUES(p_kind,p_asset,p_task,nullif(current_setting('tnm.actor_user_id',true),'')::uuid,p_action,p_metadata)
$$;

-- Existing owner serializer is also the quota lock, including upload reservations and processing.
CREATE FUNCTION tnm_private.tutor_video_public(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',v.id,'fileName',v.file_name,'title',v.title,'mimeType',v.mime_type,
  'sizeBytes',v.size_bytes,'durationSeconds',v.duration_seconds,'status',v.state,'createdAt',v.created_at,'replacesVideoId',v.replaces_video_id,
  'technicalValidationStatus',coalesce(r.automatic_status,'pending'),'contentModerationStatus',coalesce(r.content_status,'awaiting_checks'),
  'published',coalesce(r.published,false),'canPublish',r.content_status='approved' AND r.automatic_status='passed' AND v.state='approved',
  'canRemove',v.state NOT IN ('deleted','deletion_requested','rejected'))
 FROM tnm_private.tutor_videos v LEFT JOIN tnm_private.tutor_media_reviews r ON r.kind='video' AND r.asset_id=v.id WHERE v.id=p_id
$$;

ALTER FUNCTION tnm_private.tutor_credential_public(uuid,uuid) RENAME TO tutor_credential_public_before_media;
CREATE FUNCTION tnm_private.tutor_credential_public(p_id uuid,p_tutor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT tnm_private.tutor_credential_public_before_media(p_id,p_tutor) || jsonb_build_object(
  'technicalValidationStatus',coalesce(r.automatic_status,'pending'),
  'contentModerationStatus',coalesce(r.content_status,'awaiting_checks'),
  'authenticityStatus',coalesce(r.authenticity_status,'unverified'),'published',coalesce(r.published,false),
  'canPublish',coalesce(r.automatic_status='passed' AND r.content_status='approved'
    AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=p_id),false))
 FROM (SELECT 1) x LEFT JOIN tnm_private.tutor_media_reviews r ON r.kind='credential' AND r.asset_id=p_id AND r.tutor_id=p_tutor
$$;

ALTER FUNCTION tnm_private.tutor_credential_command(text,uuid,uuid,jsonb) RENAME TO tutor_credential_command_before_media;
CREATE FUNCTION tnm_private.tutor_credential_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; t uuid; BEGIN
 result:=tnm_private.tutor_credential_command_before_media(p_action,p_id,p_operation,p_payload);
 IF p_action='confirm' THEN
  t:=tnm_private.tutor_credential_owner();
  INSERT INTO tnm_private.tutor_media_reviews(kind,asset_id,tutor_id,automatic_status,content_status,checks)
   SELECT 'credential',d.id,t,'passed','pending_review',jsonb_build_object('sha256',d.sha256,'formatValid',true,'sizeValid',true)
   FROM public.tutor_verification_documents d WHERE d.id=p_id AND d.tutor_id=t
   ON CONFLICT(kind,asset_id) DO NOTHING;
  result:=tnm_private.tutor_credential_public(p_id,t);
 ELSIF p_action='remove' THEN
  UPDATE tnm_private.tutor_media_reviews SET published=false,content_status='removed',assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL
   WHERE kind='credential' AND asset_id=p_id;
 END IF;
 IF p_action IN ('inspect','access') THEN
  result:=result||jsonb_build_object('sha256',(SELECT d.sha256 FROM public.tutor_verification_documents d WHERE d.id=p_id));
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION tnm_private.tutor_credential_command_before_media(text,uuid,uuid,jsonb),
 tnm_private.tutor_credential_public_before_media(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.tutor_video_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid; v tnm_private.tutor_videos; o tnm_private.tutor_media_operations; result jsonb; request jsonb;
BEGIN
 IF p_action='learner_access' THEN
  IF p_payload->>'tutorId' IS NULL THEN RAISE EXCEPTION 'Tutor required' USING ERRCODE='22023'; END IF;
  RETURN tnm_private.tutor_video_published((p_payload->>'tutorId')::uuid,p_id,'{}');
 END IF;
 t:=tnm_private.tutor_credential_owner();
 IF p_action IS NULL OR p_action NOT IN ('intent','sign','inspect','confirm','access','remove') OR p_payload IS NULL THEN
  RAISE EXCEPTION 'Invalid video command' USING ERRCODE='22023'; END IF;
 request:=CASE WHEN p_action='confirm' THEN '{}'::jsonb ELSE p_payload END;
 IF p_action IN ('intent','confirm','remove') THEN
  IF p_operation IS NULL OR substring(p_operation::text,15,1)<>'4' THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='22023'; END IF;
  SELECT * INTO o FROM tnm_private.tutor_media_operations WHERE actor_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND operation_id=p_operation;
  IF FOUND THEN
   IF o.kind<>'video' OR o.action<>p_action OR o.payload<>request OR (p_id IS NOT NULL AND o.asset_id IS DISTINCT FROM p_id)
    THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
   p_id:=o.asset_id;
   IF p_action<>'intent' THEN RETURN tnm_private.tutor_video_public(p_id); END IF;
  END IF;
 END IF;
 IF p_action='intent' AND o.operation_id IS NULL THEN
  IF NOT coalesce(p_payload->>'mimeType' IN ('video/mp4','video/webm'),false)
   OR NOT coalesce((p_payload->>'sizeBytes')::bigint BETWEEN 1 AND 50000000,false)
   OR NOT coalesce(length(btrim(p_payload->>'fileName')) BETWEEN 1 AND 200,false)
   OR p_payload->>'fileName' ~ '[[:cntrl:]/\\]' OR length(p_payload->>'title')>200
   THEN RAISE EXCEPTION 'Invalid video metadata' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM tnm_private.tutor_videos WHERE tutor_id=t AND state NOT IN ('deleted','deletion_requested','rejected'))>=10
   THEN RAISE EXCEPTION 'Maximum ten tutor videos' USING ERRCODE='TC004'; END IF;
  IF p_payload->>'replacesVideoId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_videos
   WHERE id=(p_payload->>'replacesVideoId')::uuid AND tutor_id=t AND state NOT IN ('deleted','deletion_requested','rejected','pending_upload'))
   THEN RAISE EXCEPTION 'Replacement target unavailable' USING ERRCODE='TC003'; END IF;
  INSERT INTO tnm_private.tutor_videos(tutor_id,file_name,title,mime_type,size_bytes,storage_key,replaces_video_id)
   VALUES(t,p_payload->>'fileName',p_payload->>'title',p_payload->>'mimeType',(p_payload->>'sizeBytes')::bigint,
    gen_random_uuid()::text||'/'||gen_random_uuid()::text,(p_payload->>'replacesVideoId')::uuid) RETURNING * INTO v;
  p_id:=v.id;
 END IF;
 SELECT * INTO v FROM tnm_private.tutor_videos WHERE id=p_id AND tutor_id=t FOR UPDATE;
 IF v.id IS NULL THEN RAISE EXCEPTION 'Video not found' USING ERRCODE='TC003'; END IF;
 IF p_action IN ('intent','sign') THEN
  IF v.state<>'pending_upload' OR v.created_at<clock_timestamp()-interval '2 hours' THEN RAISE EXCEPTION 'Video upload closed' USING ERRCODE='TC004'; END IF;
  UPDATE tnm_private.tutor_videos SET upload_expires_at=clock_timestamp()+interval '2 hours 1 minute' WHERE id=v.id RETURNING * INTO v;
 ELSIF p_action='confirm' THEN
  IF v.state NOT IN ('pending_upload','processing','pending_review','approved') THEN RAISE EXCEPTION 'Video upload closed' USING ERRCODE='TC004'; END IF;
  IF p_payload->>'mimeType' IS DISTINCT FROM v.mime_type OR (p_payload->>'sizeBytes')::bigint IS DISTINCT FROM v.size_bytes
   OR NOT coalesce(p_payload->>'sha256' ~ '^[a-f0-9]{64}$',false)
   OR NOT coalesce((p_payload->>'durationSeconds')::numeric>0 AND (p_payload->>'durationSeconds')::numeric<=300,false)
   THEN RAISE EXCEPTION 'Invalid server video metadata' USING ERRCODE='22023'; END IF;
  IF v.state='pending_upload' THEN
   IF v.replaces_video_id IS NOT NULL THEN
    PERFORM 1 FROM tnm_private.tutor_videos WHERE id=v.replaces_video_id AND tutor_id=t AND state NOT IN ('deleted','deletion_requested','rejected','pending_upload') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Replacement target changed' USING ERRCODE='TC004'; END IF;
    UPDATE tnm_private.tutor_videos SET state='deletion_requested',cleanup_after=clock_timestamp() WHERE id=v.replaces_video_id;
    UPDATE tnm_private.tutor_media_reviews SET published=false,content_status='removed',assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL WHERE kind='video' AND asset_id=v.replaces_video_id;
   END IF;
   UPDATE tnm_private.tutor_videos SET sha256=p_payload->>'sha256',duration_seconds=(p_payload->>'durationSeconds')::numeric,state='pending_review' WHERE id=v.id RETURNING * INTO v;
   INSERT INTO tnm_private.tutor_media_reviews(kind,asset_id,tutor_id,automatic_status,content_status,checks)
    VALUES('video',v.id,t,'passed','pending_review',jsonb_build_object('sha256',v.sha256,'formatValid',true,'sizeValid',true,'durationValid',true));
  ELSIF v.sha256 IS DISTINCT FROM p_payload->>'sha256' THEN RAISE EXCEPTION 'Video hash changed' USING ERRCODE='TC004'; END IF;
 ELSIF p_action='remove' THEN
  UPDATE tnm_private.tutor_videos SET state=CASE WHEN state='deleted' THEN 'deleted' ELSE 'deletion_requested' END,cleanup_after=clock_timestamp() WHERE id=v.id RETURNING * INTO v;
  UPDATE tnm_private.tutor_media_reviews SET published=false,content_status='removed',assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL WHERE kind='video' AND asset_id=v.id;
 END IF;
 IF p_action IN ('access','inspect') AND v.state IN ('rejected','deletion_requested','deleted') THEN
  RAISE EXCEPTION 'Video file unavailable' USING ERRCODE='TC003'; END IF;
 IF p_action='access' AND v.state='pending_upload' THEN RAISE EXCEPTION 'Video file unavailable' USING ERRCODE='TC003'; END IF;
 IF p_action IN ('intent','confirm','remove') THEN
  INSERT INTO tnm_private.tutor_media_operations(actor_id,operation_id,kind,action,asset_id,payload)
  VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,p_operation,'video',p_action,v.id,request) ON CONFLICT DO NOTHING;
 END IF;
 result:=tnm_private.tutor_video_public(v.id);
 IF p_action IN ('intent','sign','inspect','access') THEN
  RETURN jsonb_build_object('video',result,'storageKey',v.storage_key,'sha256',v.sha256,'state',v.state,'expiresAt',v.upload_expires_at);
 END IF;
 PERFORM tnm_private.tutor_media_audit_event('video',v.id,NULL,p_action);
 RETURN result;
END $$;

CREATE FUNCTION tnm_private.tutor_video_list(p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid:=tnm_private.tutor_credential_owner(); result jsonb; l integer:=(p_query->>'limit')::integer; page integer:=(p_query->>'page')::integer;
BEGIN
 IF l IS NULL OR l NOT BETWEEN 1 AND 50 OR page IS NULL OR page NOT BETWEEN 1 AND 10000
  OR p_query->>'order' IS NULL OR p_query->>'order' NOT IN ('asc','desc') THEN RAISE EXCEPTION 'Invalid query' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(x.data ORDER BY x.n),'[]') INTO result FROM (
  SELECT tnm_private.tutor_video_public(id) data,row_number() OVER(ORDER BY
   CASE WHEN p_query->>'order'='asc' THEN created_at END ASC,CASE WHEN p_query->>'order'='desc' THEN created_at END DESC,id) n
  FROM tnm_private.tutor_videos WHERE tutor_id=t AND (p_query->>'from' IS NULL OR created_at>=(p_query->>'from')::timestamptz)
   AND (p_query->>'to' IS NULL OR created_at<=(p_query->>'to')::timestamptz)
  ORDER BY n OFFSET (page-1)*l LIMIT l+1) x;
 RETURN result;
END $$;

-- Rejection revokes capabilities immediately; physical deletion is performed by the existing retry worker.
CREATE FUNCTION tnm_private.tutor_media_reject(p_kind text,p_id uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r tnm_private.tutor_media_reviews; recipient uuid;
BEGIN
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Rejection reason required' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE kind=p_kind AND asset_id=p_id FOR UPDATE;
 IF r.id IS NULL OR r.content_status='rejected' THEN RETURN; END IF;
 UPDATE tnm_private.tutor_media_reviews SET content_status='rejected',published=false,rejection_reason=btrim(p_reason),
  authenticity_status='unverified',authenticity_evidence=NULL,assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL WHERE id=r.id;
 IF p_kind='credential' THEN
  PERFORM tnm_private.tutor_credential_request_delete(p_id,r.tutor_id);
 ELSE
  UPDATE tnm_private.tutor_videos SET state='rejected',cleanup_after=clock_timestamp() WHERE id=p_id;
 END IF;
 SELECT user_id INTO recipient FROM public.tutor_profiles WHERE id=r.tutor_id;
 INSERT INTO public.notifications(recipient_id,type,title,body)
 VALUES(recipient,'tutor_media_rejected','Tài liệu giới thiệu bị từ chối',btrim(p_reason));
 PERFORM tnm_private.tutor_media_audit_event(p_kind,p_id,r.id,'rejected',jsonb_build_object('reason',btrim(p_reason)));
END $$;

CREATE FUNCTION tnm_private.tutor_media_task_json(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('taskId',r.id,'leaseToken',r.lease_token,'expiresAt',r.lease_until,'kind',r.kind,'checks',r.checks,
  'contentModerationStatus',r.content_status,'evidenceViewed',r.evidence_seen_at IS NOT NULL)
  || CASE WHEN r.kind='video' THEN jsonb_build_object('video',tnm_private.tutor_video_public(r.asset_id)-'fileName'-'title')
   ELSE jsonb_build_object('document',jsonb_build_object('id',r.asset_id,'mimeType',d.mime_type,'sizeBytes',d.size_bytes,'documentType','certificate')) END
 FROM tnm_private.tutor_media_reviews r LEFT JOIN public.tutor_verification_documents d ON r.kind='credential' AND d.id=r.asset_id WHERE r.id=p_id
$$;

CREATE FUNCTION tnm_private.tutor_media_moderation_command(p_kind text,p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid; r tnm_private.tutor_media_reviews; expired tnm_private.tutor_media_reviews;
 o tnm_private.tutor_media_operations; result jsonb; k text; hash text; mime text; bytes bigint; decision text; request jsonb;
BEGIN
 PERFORM 1 FROM public.users WHERE id=actor AND role='admin' AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('credential','video') OR p_action IS NULL OR p_action NOT IN ('claim','current','access','viewed','decide') OR p_payload IS NULL
  THEN RAISE EXCEPTION 'Invalid moderation command' USING ERRCODE='22023'; END IF;
 -- Same lease-expiry/reassignment/evidence-seen pattern as eKYC; no identity table dependency.
 FOR expired IN SELECT * FROM tnm_private.tutor_media_reviews WHERE p_action IN ('claim','current') AND content_status='pending_review' AND assigned_admin_id IS NOT NULL AND lease_until<=clock_timestamp() FOR UPDATE SKIP LOCKED LOOP
  UPDATE tnm_private.tutor_media_reviews SET assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL WHERE id=expired.id;
  PERFORM tnm_private.tutor_media_audit_event(expired.kind,expired.asset_id,expired.id,'lease_expired',jsonb_build_object('previousAdminId',expired.assigned_admin_id));
 END LOOP;
 IF p_action IN ('claim','decide') THEN
  IF p_operation IS NULL THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='22023'; END IF;
  request:=jsonb_build_object('taskId',p_id,'payload',p_payload);
  SELECT * INTO o FROM tnm_private.tutor_media_operations WHERE actor_id=actor AND operation_id=p_operation;
  IF FOUND THEN
   IF o.kind<>p_kind OR o.action<>p_action OR o.payload<>request THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
   IF p_action='decide' THEN RETURN o.response; END IF;
   IF o.asset_id IS NULL THEN RETURN NULL; END IF;
   SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE id=o.asset_id AND assigned_admin_id=actor AND lease_until>clock_timestamp() AND content_status='pending_review';
   IF r.id IS NULL THEN RAISE EXCEPTION 'Claim operation closed' USING ERRCODE='TC004'; END IF;
   RETURN tnm_private.tutor_media_task_json(r.id);
  END IF;
 END IF;
 IF p_action IN ('claim','current') THEN
  SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE assigned_admin_id=actor AND content_status='pending_review' AND lease_until>clock_timestamp() FOR UPDATE;
  IF r.id IS NOT NULL AND r.kind<>p_kind THEN RAISE EXCEPTION 'Finish current media task first' USING ERRCODE='TC004'; END IF;
  IF r.id IS NULL AND p_action='claim' THEN
   SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE kind=p_kind AND content_status='pending_review' AND automatic_status='passed' AND assigned_admin_id IS NULL
    ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
   IF r.id IS NOT NULL THEN
    UPDATE tnm_private.tutor_media_reviews SET assigned_admin_id=actor,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '15 minutes',evidence_seen_at=NULL WHERE id=r.id RETURNING * INTO r;
    PERFORM tnm_private.tutor_media_audit_event(p_kind,r.asset_id,r.id,
     CASE WHEN EXISTS(SELECT 1 FROM tnm_private.tutor_media_audit WHERE task_id=r.id AND action IN ('claimed','reassigned')) THEN 'reassigned' ELSE 'claimed' END,
     jsonb_build_object('assignedAdminId',actor,'leaseUntil',r.lease_until));
   END IF;
  END IF;
  result:=tnm_private.tutor_media_task_json(r.id);
  IF p_action='claim' THEN INSERT INTO tnm_private.tutor_media_operations(actor_id,operation_id,kind,action,asset_id,payload,response) VALUES(actor,p_operation,p_kind,p_action,r.id,request,result); END IF;
  RETURN result;
 END IF;
 -- Lock the owner serializer before the review row, matching owner removal/screening.
 SELECT tutor_id INTO r.tutor_id FROM tnm_private.tutor_media_reviews WHERE id=p_id AND kind=p_kind;
 PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE;
 SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE id=p_id AND kind=p_kind AND assigned_admin_id=actor AND content_status='pending_review'
  AND automatic_status='passed' AND lease_until>clock_timestamp() AND lease_token=(p_payload->>'leaseToken')::uuid FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'Assigned media unavailable' USING ERRCODE='TC003'; END IF;
 IF p_kind='credential' THEN
  SELECT d.storage_key,d.sha256,d.mime_type,d.size_bytes INTO k,hash,mime,bytes FROM public.tutor_verification_documents d
   JOIN tnm_private.tutor_credential_uploads u ON u.id=d.id AND u.state='confirmed' AND u.storage_key=d.storage_key
   WHERE d.id=r.asset_id AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions j WHERE j.document_id=d.id);
 ELSE SELECT storage_key,sha256,mime_type,size_bytes INTO k,hash,mime,bytes FROM tnm_private.tutor_videos WHERE id=r.asset_id AND state='pending_review'; END IF;
 IF k IS NULL THEN RAISE EXCEPTION 'Assigned media unavailable' USING ERRCODE='TC003'; END IF;
 IF p_action='access' THEN
  PERFORM tnm_private.tutor_media_audit_event(p_kind,r.asset_id,r.id,'evidence_accessed');
  RETURN tnm_private.tutor_media_task_json(r.id)||jsonb_build_object('storageKey',k,'sha256',hash,'mimeType',mime,'sizeBytes',bytes,'state','pending_review');
 ELSIF p_action='viewed' THEN
  UPDATE tnm_private.tutor_media_reviews SET evidence_seen_at=clock_timestamp() WHERE id=r.id;
  PERFORM tnm_private.tutor_media_audit_event(p_kind,r.asset_id,r.id,'evidence_viewed');
  RETURN tnm_private.tutor_media_task_json(r.id);
 END IF;
 decision:=p_payload->>'decision';
 IF decision IS NULL OR decision NOT IN ('approved','rejected') OR r.evidence_seen_at IS NULL
  OR NOT coalesce(length(btrim(p_payload->>'reason')) BETWEEN 10 AND 1000,false) THEN RAISE EXCEPTION 'Viewed evidence and decision reason required' USING ERRCODE='22023'; END IF;
 IF decision='rejected' THEN PERFORM tnm_private.tutor_media_reject(p_kind,r.asset_id,p_payload->>'reason');
 ELSE
  IF p_kind='credential' AND coalesce(p_payload->>'authenticityStatus','unverified') NOT IN ('authenticated','unverified') THEN RAISE EXCEPTION 'Invalid authenticity state' USING ERRCODE='22023'; END IF;
  IF p_kind='credential' AND p_payload->>'authenticityStatus'='authenticated' THEN
   RAISE EXCEPTION 'Trusted authenticity verification source is unavailable' USING ERRCODE='TC004'; END IF;
  UPDATE tnm_private.tutor_media_reviews SET content_status='approved',published=false,
   authenticity_status=CASE WHEN p_kind='credential' THEN coalesce(p_payload->>'authenticityStatus','unverified') ELSE 'unverified' END,
   authenticity_evidence=CASE WHEN p_kind='credential' AND p_payload->>'authenticityStatus'='authenticated' THEN btrim(p_payload->>'authenticityEvidence') END,
   assigned_admin_id=NULL,lease_token=NULL,lease_until=NULL,evidence_seen_at=NULL WHERE id=r.id;
  IF p_kind='video' THEN UPDATE tnm_private.tutor_videos SET state='approved' WHERE id=r.asset_id; END IF;
  PERFORM tnm_private.tutor_media_audit_event(p_kind,r.asset_id,r.id,'approved',jsonb_build_object('reason',btrim(p_payload->>'reason'),'authenticityStatus',coalesce(p_payload->>'authenticityStatus','unverified')));
 END IF;
 result:=jsonb_build_object('taskId',r.id,'status',decision,'assetId',r.asset_id)
  ||CASE WHEN p_kind='credential' THEN jsonb_build_object('documentId',r.asset_id) ELSE jsonb_build_object('videoId',r.asset_id) END;
 INSERT INTO tnm_private.tutor_media_operations(actor_id,operation_id,kind,action,asset_id,payload,response) VALUES(actor,p_operation,p_kind,p_action,r.asset_id,request,result);
 RETURN result;
END $$;

CREATE FUNCTION tnm_private.tutor_credential_moderation_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_moderation_command('credential',p_action,p_id,p_operation,p_payload) $$;
CREATE FUNCTION tnm_private.tutor_video_moderation_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_moderation_command('video',p_action,p_id,p_operation,p_payload) $$;

CREATE FUNCTION tnm_private.tutor_media_publication(p_kind text,p_id uuid,p_operation uuid,p_published boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid:=tnm_private.tutor_credential_owner(); r tnm_private.tutor_media_reviews; o tnm_private.tutor_media_operations; result jsonb;
BEGIN
 IF p_operation IS NULL OR p_published IS NULL OR p_kind NOT IN ('credential','video') THEN RAISE EXCEPTION 'Invalid publication' USING ERRCODE='22023'; END IF;
 SELECT * INTO o FROM tnm_private.tutor_media_operations WHERE actor_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND operation_id=p_operation;
 IF FOUND THEN
  IF o.kind<>p_kind OR o.action<>'publication' OR o.asset_id<>p_id OR o.payload<>jsonb_build_object('published',p_published) THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
  RETURN CASE WHEN p_kind='credential' THEN tnm_private.tutor_credential_public(p_id,t) ELSE tnm_private.tutor_video_public(p_id) END;
 END IF;
 SELECT * INTO r FROM tnm_private.tutor_media_reviews WHERE kind=p_kind AND asset_id=p_id AND tutor_id=t FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'Media not found' USING ERRCODE='TC003'; END IF;
 IF p_published AND (r.automatic_status<>'passed' OR r.content_status<>'approved'
  OR (p_kind='credential' AND EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id))
  OR (p_kind='video' AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_videos WHERE id=p_id AND state='approved')))
  THEN RAISE EXCEPTION 'Media is not eligible for publication' USING ERRCODE='TC004'; END IF;
 UPDATE tnm_private.tutor_media_reviews SET published=p_published WHERE id=r.id;
 INSERT INTO tnm_private.tutor_media_operations(actor_id,operation_id,kind,action,asset_id,payload)
  VALUES(nullif(current_setting('tnm.actor_user_id',true),'')::uuid,p_operation,p_kind,'publication',p_id,jsonb_build_object('published',p_published));
 PERFORM tnm_private.tutor_media_audit_event(p_kind,p_id,r.id,'publication',jsonb_build_object('published',p_published));
 RETURN CASE WHEN p_kind='credential' THEN tnm_private.tutor_credential_public(p_id,t) ELSE tnm_private.tutor_video_public(p_id) END;
END $$;
CREATE FUNCTION tnm_private.tutor_credential_publication(p_id uuid,p_operation uuid,p_published boolean) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_publication('credential',p_id,p_operation,p_published) $$;
CREATE FUNCTION tnm_private.tutor_video_publication(p_id uuid,p_operation uuid,p_published boolean) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_publication('video',p_id,p_operation,p_published) $$;

CREATE FUNCTION tnm_private.tutor_media_published(p_kind text,p_tutor uuid,p_id uuid,p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; l integer:=coalesce((p_query->>'limit')::integer,20); page integer:=coalesce((p_query->>'page')::integer,1); sort text:=coalesce(p_query->>'order','desc');
BEGIN
 PERFORM 1 FROM public.users WHERE id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND role='learner' AND status='active' AND identity_verification_status='verified';
 IF NOT FOUND THEN RAISE EXCEPTION 'Learner authorization required' USING ERRCODE='42501'; END IF;
 IF l NOT BETWEEN 1 AND 50 OR page NOT BETWEEN 1 AND 10000 OR sort NOT IN ('asc','desc') THEN RAISE EXCEPTION 'Invalid publication query' USING ERRCODE='22023'; END IF;
 IF p_kind='credential' THEN
  SELECT CASE WHEN p_id IS NULL THEN coalesce(jsonb_agg(jsonb_build_object('id',d.id,'documentType','certificate','mimeType',d.mime_type,'sizeBytes',d.size_bytes,'issuer',d.issuer,'contentModerationStatus',r.content_status,'authenticityStatus',r.authenticity_status)),'[]')
   ELSE (jsonb_agg(jsonb_build_object('document',jsonb_build_object('id',d.id,'mimeType',d.mime_type,'sizeBytes',d.size_bytes),'storageKey',d.storage_key,'sha256',d.sha256)))->0 END INTO result
  FROM (SELECT r0.* FROM tnm_private.tutor_media_reviews r0 WHERE r0.kind='credential' AND r0.published AND r0.automatic_status='passed'
   AND r0.content_status='approved' AND (p_tutor IS NULL OR r0.tutor_id=p_tutor) AND (p_id IS NULL OR r0.asset_id=p_id)
   AND EXISTS(SELECT 1 FROM public.tutor_profiles t0 JOIN public.users u0 ON u0.id=t0.user_id
    WHERE t0.id=r0.tutor_id AND t0.moderation_status='approved' AND u0.status='active' AND u0.role='tutor' AND u0.identity_verification_status='verified')
   AND EXISTS(SELECT 1 FROM public.tutor_verification_documents d0 JOIN tnm_private.tutor_credential_uploads u0 ON u0.id=d0.id AND u0.state='confirmed' AND u0.storage_key=d0.storage_key
    WHERE d0.id=r0.asset_id AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions j0 WHERE j0.document_id=d0.id))
   AND (p_query->>'from' IS NULL OR r0.created_at>=(p_query->>'from')::timestamptz)
   AND (p_query->>'to' IS NULL OR r0.created_at<=(p_query->>'to')::timestamptz)
   ORDER BY CASE WHEN sort='asc' THEN r0.created_at END ASC,CASE WHEN sort='desc' THEN r0.created_at END DESC,r0.id
   LIMIT CASE WHEN p_id IS NULL THEN l+1 ELSE 1 END OFFSET CASE WHEN p_id IS NULL THEN (page-1)*l ELSE 0 END) r
  JOIN public.tutor_verification_documents d ON d.id=r.asset_id
  JOIN tnm_private.tutor_credential_uploads u ON u.id=d.id AND u.state='confirmed' AND u.storage_key=d.storage_key
  JOIN public.tutor_profiles t ON t.id=r.tutor_id AND t.moderation_status='approved'
  JOIN public.users owner_user ON owner_user.id=t.user_id AND owner_user.role='tutor' AND owner_user.status='active' AND owner_user.identity_verification_status='verified'
  WHERE r.kind='credential' AND r.published AND r.automatic_status='passed' AND r.content_status='approved'
   AND (p_tutor IS NULL OR r.tutor_id=p_tutor) AND (p_id IS NULL OR r.asset_id=p_id)
   AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=d.id);
 ELSIF p_kind='video' THEN
  SELECT CASE WHEN p_id IS NULL THEN coalesce(jsonb_agg(tnm_private.tutor_video_public(v.id)-'fileName'-'canRemove'-'canPublish'),'[]')
   ELSE (jsonb_agg(jsonb_build_object('video',tnm_private.tutor_video_public(v.id)-'fileName'-'canRemove'-'canPublish','storageKey',v.storage_key,'sha256',v.sha256,'state',v.state)))->0 END INTO result
  FROM (SELECT r0.* FROM tnm_private.tutor_media_reviews r0 WHERE r0.kind='video' AND r0.published AND r0.automatic_status='passed'
   AND r0.content_status='approved' AND (p_tutor IS NULL OR r0.tutor_id=p_tutor) AND (p_id IS NULL OR r0.asset_id=p_id)
   AND EXISTS(SELECT 1 FROM public.tutor_profiles t0 JOIN public.users u0 ON u0.id=t0.user_id
    WHERE t0.id=r0.tutor_id AND t0.moderation_status='approved' AND u0.status='active' AND u0.role='tutor' AND u0.identity_verification_status='verified')
   AND EXISTS(SELECT 1 FROM tnm_private.tutor_videos v0 WHERE v0.id=r0.asset_id AND v0.state='approved')
   AND (p_query->>'from' IS NULL OR r0.created_at>=(p_query->>'from')::timestamptz)
   AND (p_query->>'to' IS NULL OR r0.created_at<=(p_query->>'to')::timestamptz)
   ORDER BY CASE WHEN sort='asc' THEN r0.created_at END ASC,CASE WHEN sort='desc' THEN r0.created_at END DESC,r0.id
   LIMIT CASE WHEN p_id IS NULL THEN l+1 ELSE 1 END OFFSET CASE WHEN p_id IS NULL THEN (page-1)*l ELSE 0 END) r
  JOIN tnm_private.tutor_videos v ON v.id=r.asset_id AND v.state='approved'
  JOIN public.tutor_profiles t ON t.id=r.tutor_id AND t.moderation_status='approved'
  JOIN public.users owner_user ON owner_user.id=t.user_id AND owner_user.role='tutor' AND owner_user.status='active' AND owner_user.identity_verification_status='verified'
  WHERE r.kind='video' AND r.published AND r.automatic_status='passed' AND r.content_status='approved'
   AND (p_tutor IS NULL OR r.tutor_id=p_tutor) AND (p_id IS NULL OR r.asset_id=p_id);
 ELSE RAISE EXCEPTION 'Invalid media kind' USING ERRCODE='22023'; END IF;
 IF p_id IS NOT NULL AND result IS NULL THEN RAISE EXCEPTION 'Published media unavailable' USING ERRCODE='TC003'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.tutor_credential_published(p_tutor uuid,p_id uuid,p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_published('credential',p_tutor,p_id,p_query) $$;
CREATE FUNCTION tnm_private.tutor_video_published(p_tutor uuid,p_id uuid,p_query jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT tnm_private.tutor_media_published('video',p_tutor,p_id,p_query) $$;

-- Delete now, then delete again after the last upload grant expires before finalizing metadata.
ALTER TABLE tnm_private.tutor_credential_deletions ADD COLUMN early_cleanup_done boolean NOT NULL DEFAULT false;
ALTER FUNCTION tnm_private.tutor_credential_cleanup_claim(uuid,boolean) RENAME TO tutor_credential_cleanup_claim_before_media;
CREATE FUNCTION tnm_private.tutor_credential_cleanup_claim(p_id uuid,p_include_orphans boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; early jsonb; BEGIN
 result:=tnm_private.tutor_credential_cleanup_claim_before_media(p_id,p_include_orphans);
 WITH due AS (
  SELECT j.document_id FROM tnm_private.tutor_credential_deletions j
  JOIN tnm_private.tutor_media_reviews r ON r.kind='credential' AND r.asset_id=j.document_id AND r.content_status='rejected'
  WHERE NOT j.early_cleanup_done AND j.ready_after>clock_timestamp() AND (j.lease_until IS NULL OR j.lease_until<=clock_timestamp())
   AND (p_id IS NULL OR j.document_id=p_id)
  ORDER BY j.requested_at LIMIT greatest(0,10-jsonb_array_length(result)) FOR UPDATE OF j SKIP LOCKED
 ), claimed AS (
  UPDATE tnm_private.tutor_credential_deletions j SET lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes',attempts=attempts+1,state='purging'
  FROM due WHERE j.document_id=due.document_id RETURNING j.document_id,j.storage_key,j.lease
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',document_id,'storageKey',storage_key,'lease',lease)),'[]') INTO early FROM claimed;
 RETURN result||early;
END $$;
ALTER FUNCTION tnm_private.tutor_credential_cleanup_complete(uuid,uuid) RENAME TO tutor_credential_cleanup_complete_before_media;
CREATE FUNCTION tnm_private.tutor_credential_cleanup_complete(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE j tnm_private.tutor_credential_deletions;
BEGIN
 SELECT tutor_id INTO j.tutor_id FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id;
 PERFORM 1 FROM public.tutor_profiles WHERE id=j.tutor_id FOR UPDATE;
 SELECT * INTO j FROM tnm_private.tutor_credential_deletions WHERE document_id=p_id FOR UPDATE;
 IF j.document_id IS NOT NULL AND j.lease=p_lease AND j.lease_until>clock_timestamp() AND j.state='purging' AND j.ready_after>clock_timestamp() THEN
  UPDATE tnm_private.tutor_credential_deletions SET early_cleanup_done=true,state='deletion_requested',lease=NULL,lease_until=NULL,retry_required=false WHERE document_id=p_id;
  RETURN;
 END IF;
 PERFORM tnm_private.tutor_credential_cleanup_complete_before_media(p_id,p_lease);
 UPDATE tnm_private.tutor_media_reviews SET checks='{}',authenticity_evidence=NULL WHERE kind='credential' AND asset_id=p_id;
END $$;

CREATE FUNCTION tnm_private.tutor_video_cleanup_claim(p_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 WITH due AS (
  SELECT id FROM tnm_private.tutor_videos WHERE
   (state IN ('rejected','deletion_requested') OR (state='pending_upload' AND upload_expires_at<clock_timestamp()-interval '10 minutes'))
   AND coalesce(cleanup_after,upload_expires_at)<=clock_timestamp() AND (cleanup_lease_until IS NULL OR cleanup_lease_until<=clock_timestamp())
   AND (p_id IS NULL OR id=p_id)
  ORDER BY created_at LIMIT 10 FOR UPDATE SKIP LOCKED
 ), claimed AS (
  UPDATE tnm_private.tutor_videos v SET cleanup_lease=gen_random_uuid(),cleanup_lease_until=clock_timestamp()+interval '5 minutes',
   state=CASE WHEN state='pending_upload' THEN 'deletion_requested' ELSE state END
  FROM due WHERE v.id=due.id RETURNING v.id,v.storage_key,v.cleanup_lease
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'storageKey',storage_key,'lease',cleanup_lease)),'[]') INTO result FROM claimed;
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.tutor_video_cleanup_failed(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE tnm_private.tutor_videos SET cleanup_lease=NULL,cleanup_lease_until=NULL,cleanup_after=clock_timestamp()+interval '1 minute'
 WHERE id=p_id AND cleanup_lease=p_lease
$$;
CREATE FUNCTION tnm_private.tutor_video_cleanup_complete(p_id uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v tnm_private.tutor_videos;
BEGIN
 SELECT * INTO v FROM tnm_private.tutor_videos WHERE id=p_id FOR UPDATE;
 IF v.id IS NULL OR v.cleanup_lease IS DISTINCT FROM p_lease OR v.cleanup_lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'Video cleanup lease stale' USING ERRCODE='TC004'; END IF;
 IF v.upload_expires_at+interval '10 minutes'>clock_timestamp() THEN
  UPDATE tnm_private.tutor_videos SET cleanup_lease=NULL,cleanup_lease_until=NULL,cleanup_after=upload_expires_at+interval '10 minutes' WHERE id=p_id;
 ELSE
  UPDATE tnm_private.tutor_videos SET state='deleted',storage_key=NULL,file_name='Deleted video',title=NULL,sha256=NULL,duration_seconds=NULL,cleanup_lease=NULL,cleanup_lease_until=NULL,cleanup_after=NULL WHERE id=p_id;
  UPDATE tnm_private.tutor_videos SET replaces_video_id=NULL WHERE replaces_video_id=p_id;
  UPDATE tnm_private.tutor_media_reviews SET published=false,checks='{}',authenticity_evidence=NULL WHERE kind='video' AND asset_id=p_id;
  UPDATE tnm_private.tutor_media_operations SET payload='{}',response=NULL WHERE kind='video' AND asset_id=p_id;
  PERFORM tnm_private.tutor_media_audit_event('video',p_id,NULL,'deleted');
 END IF;
END $$;

-- Explicit RPC allowlist: no browser/service role table access or helper execution.
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT oid::regprocedure signature,proname FROM pg_proc WHERE pronamespace='tnm_private'::regnamespace
  AND (proname LIKE 'tutor_media_%' OR proname LIKE 'tutor_video_%' OR proname IN
   ('tutor_credential_public','tutor_credential_command','tutor_credential_publication','tutor_credential_published','tutor_credential_moderation_command',
    'tutor_credential_cleanup_claim','tutor_credential_cleanup_complete','tutor_credential_cleanup_claim_before_media','tutor_credential_cleanup_complete_before_media')) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,tnm_backend',f.signature);
  IF f.proname IN ('tutor_video_command','tutor_video_list','tutor_video_publication','tutor_video_published','tutor_video_moderation_command',
   'tutor_video_cleanup_claim','tutor_video_cleanup_complete','tutor_video_cleanup_failed','tutor_credential_command','tutor_credential_publication','tutor_credential_published',
   'tutor_credential_moderation_command','tutor_credential_cleanup_claim','tutor_credential_cleanup_complete')
  THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tnm_backend',f.signature); END IF;
 END LOOP;
END $$;
COMMIT;
