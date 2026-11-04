-- File security: preserve existing private buckets, review queue, ownership and leases.
-- Additive. Deploy worker/API changes together after reviewed migration; no media is auto-published.
BEGIN;
ALTER TABLE tnm_private.tutor_videos DROP CONSTRAINT tutor_videos_mime_type_check;
ALTER TABLE tnm_private.tutor_videos ADD CONSTRAINT tutor_videos_mime_type_check
 CHECK(mime_type IN ('video/mp4','video/webm','video/quicktime'));
ALTER TABLE tnm_private.tutor_videos
 ADD COLUMN source_mime_type text CHECK(source_mime_type IN ('video/mp4','video/webm','video/quicktime')),
 ADD COLUMN source_size_bytes bigint CHECK(source_size_bytes BETWEEN 1 AND 50000000),
 ADD COLUMN source_sha256 text CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
 ADD COLUMN source_duration_seconds numeric CHECK(source_duration_seconds>0 AND source_duration_seconds<=300),
 ADD COLUMN transcoded boolean;
ALTER TABLE tnm_private.tutor_videos ADD CONSTRAINT tutor_video_source_complete CHECK
 ((source_mime_type IS NULL AND source_size_bytes IS NULL AND source_sha256 IS NULL AND source_duration_seconds IS NULL AND transcoded IS NULL)
 OR (source_mime_type IS NOT NULL AND source_size_bytes IS NOT NULL AND source_sha256 IS NOT NULL AND source_duration_seconds IS NOT NULL AND transcoded IS NOT NULL));
ALTER TABLE tnm_private.tutor_videos ADD CONSTRAINT tutor_video_delivery_container CHECK
 (state NOT IN ('pending_review','approved') OR (mime_type IN ('video/mp4','video/webm') AND storage_etag IS NOT NULL));
UPDATE storage.buckets SET allowed_mime_types=ARRAY['video/mp4','video/webm','video/quicktime']
 WHERE id='tutor-videos-private' AND public=false AND file_size_limit=50000000;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='tutor-videos-private' AND public=false
  AND file_size_limit=50000000 AND allowed_mime_types @> ARRAY['video/quicktime']) THEN
  RAISE EXCEPTION 'Expected private video bucket configuration missing' USING ERRCODE='55000'; END IF;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.tutor_video_command_before_processing(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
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
  IF NOT coalesce(p_payload->>'mimeType' IN ('video/mp4','video/webm','video/quicktime'),false)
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

CREATE OR REPLACE FUNCTION tnm_private.tutor_video_processing_complete(p_job uuid,p_lease uuid,p_actual jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid; j tnm_private.tutor_video_processing_jobs; v tnm_private.tutor_videos; response_data jsonb;
BEGIN
 t:=tnm_private.tutor_credential_owner();
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE id=p_job AND actor_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid FOR UPDATE;
 IF NOT FOUND OR j.state<>'running' OR j.lease IS DISTINCT FROM p_lease OR j.lease_until<=clock_timestamp() THEN
  RAISE EXCEPTION 'Video processing lease stale' USING ERRCODE='TC004'; END IF;
 SELECT * INTO v FROM tnm_private.tutor_videos WHERE id=j.video_id AND tutor_id=t FOR UPDATE;
 IF NOT FOUND OR v.state<>'processing' OR v.storage_key<>j.raw_key THEN RAISE EXCEPTION 'Video state changed' USING ERRCODE='TC004'; END IF;
 IF NOT coalesce(length(p_actual->>'storageEtag') BETWEEN 1 AND 512,false) OR p_actual->>'storageEtag' ~ E'[\r\n]' THEN
  RAISE EXCEPTION 'Immutable object validator required' USING ERRCODE='22023'; END IF;
 IF NOT coalesce(p_actual->>'mimeType' IN ('video/mp4','video/webm'),false)
  OR NOT coalesce((p_actual->>'sizeBytes')::bigint BETWEEN 1 AND 50000000,false)
  OR p_actual->>'sourceMimeType' IS DISTINCT FROM v.mime_type
  OR (p_actual->>'sourceSizeBytes')::bigint IS DISTINCT FROM v.size_bytes
  OR NOT coalesce(p_actual->>'sourceSha256' ~ '^[a-f0-9]{64}$',false)
  OR NOT coalesce((p_actual->>'sourceDurationSeconds')::numeric>0 AND (p_actual->>'sourceDurationSeconds')::numeric<=300,false)
  OR jsonb_typeof(p_actual->'transcoded') IS DISTINCT FROM 'boolean'
  OR (NOT (p_actual->>'transcoded')::boolean AND
   (p_actual->>'sourceSha256' IS DISTINCT FROM p_actual->>'sha256'
    OR p_actual->>'sourceMimeType' IS DISTINCT FROM p_actual->>'mimeType'
    OR (p_actual->>'sourceSizeBytes')::bigint IS DISTINCT FROM (p_actual->>'sizeBytes')::bigint))
 THEN RAISE EXCEPTION 'Invalid canonical video binding' USING ERRCODE='22023'; END IF;
 UPDATE tnm_private.tutor_videos SET storage_key=j.canonical_key,storage_etag=p_actual->>'storageEtag',
  source_mime_type=p_actual->>'sourceMimeType',source_size_bytes=(p_actual->>'sourceSizeBytes')::bigint,
  source_sha256=p_actual->>'sourceSha256',source_duration_seconds=(p_actual->>'sourceDurationSeconds')::numeric,
  transcoded=(p_actual->>'transcoded')::boolean,mime_type=p_actual->>'mimeType',size_bytes=(p_actual->>'sizeBytes')::bigint,
  state='pending_upload' WHERE id=v.id;
 response_data:=tnm_private.tutor_video_command('confirm',v.id,j.operation_id,p_actual);
 DELETE FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=j.canonical_key;
 UPDATE tnm_private.tutor_video_processing_jobs SET state='succeeded',result=response_data,lease=NULL,lease_until=NULL,error_code=NULL,updated_at=clock_timestamp() WHERE id=j.id;
 RETURN response_data;
END $$;

-- Return the stored digest only inside the existing backend-only authorization envelope.
CREATE OR REPLACE FUNCTION tnm_private.user_avatar_read(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,tnm_private AS $$
DECLARE v_result jsonb;
BEGIN
 PERFORM tnm_private.user_avatar_actor(false);
 SELECT jsonb_build_object('avatar',tnm_private.user_avatar_public(u.id,u.user_id),
  'storageKey',u.storage_key,'expiresAt',u.upload_expires_at,'sha256',u.sha256)
 INTO v_result FROM tnm_private.user_avatar_slots s
 JOIN tnm_private.user_avatar_uploads u ON u.id=s.current_avatar_id AND u.user_id=s.user_id
 WHERE s.user_id=p_user AND u.state='active';
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION tnm_private.tutor_video_command_before_processing(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.tutor_video_processing_complete(uuid,uuid,jsonb),tnm_private.user_avatar_read(uuid) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_video_processing_complete(uuid,uuid,jsonb),tnm_private.user_avatar_read(uuid) TO tnm_backend;
COMMIT;
