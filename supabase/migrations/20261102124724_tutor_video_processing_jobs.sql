BEGIN;

ALTER TABLE tnm_private.tutor_videos ADD COLUMN storage_etag text CHECK(length(storage_etag) BETWEEN 1 AND 512);
-- Coordinated rollout: stop older API instances before applying. Existing approved/reviewable
-- media needs a controlled immutable-copy backfill preserving its existing moderation first.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM tnm_private.tutor_videos WHERE state IN ('processing','pending_review','approved') AND storage_etag IS NULL) THEN
  RAISE EXCEPTION 'Active video metadata is unsealed; immutable-copy backfill required before media queue migration' USING ERRCODE='55000';
 END IF;
END $$;

CREATE TABLE tnm_private.tutor_video_processing_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 video_id uuid NOT NULL UNIQUE REFERENCES tnm_private.tutor_videos(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 operation_id uuid NOT NULL,
 raw_key text NOT NULL,
 canonical_key text,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','succeeded','dead')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease uuid,
 lease_until timestamptz,
 error_code text,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(actor_id,operation_id)
);
CREATE INDEX tutor_video_processing_due_idx ON tnm_private.tutor_video_processing_jobs(available_at,created_at) WHERE state IN ('queued','running');
CREATE TABLE tnm_private.tutor_video_processing_orphans (
 storage_key text PRIMARY KEY,
 delete_after timestamptz NOT NULL,
 lease uuid,
 lease_until timestamptz
);
CREATE INDEX tutor_video_processing_orphans_due_idx ON tnm_private.tutor_video_processing_orphans(delete_after);
ALTER TABLE tnm_private.tutor_video_processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_video_processing_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_video_processing_orphans ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.tutor_video_processing_orphans FORCE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.tutor_video_processing_jobs,tnm_private.tutor_video_processing_orphans FROM PUBLIC,anon,authenticated,service_role,tnm_backend;

CREATE FUNCTION tnm_private.tutor_video_processing_status(p_id uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid; j tnm_private.tutor_video_processing_jobs;
BEGIN
 t:=tnm_private.tutor_credential_owner();
 IF NOT EXISTS(SELECT 1 FROM tnm_private.tutor_videos WHERE id=p_id AND tutor_id=t) THEN
  RAISE EXCEPTION 'Video not found' USING ERRCODE='TC003'; END IF;
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE video_id=p_id
  AND actor_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND operation_id=p_operation;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
 RETURN jsonb_build_object('state',j.state,'result',CASE WHEN j.state='succeeded' THEN tnm_private.tutor_video_public(p_id) ELSE NULL END,'errorCode',j.error_code);
END $$;

CREATE FUNCTION tnm_private.tutor_video_processing_enqueue(p_id uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t uuid; v tnm_private.tutor_videos; j tnm_private.tutor_video_processing_jobs; actor uuid; prior tnm_private.tutor_media_operations;
BEGIN
 t:=tnm_private.tutor_credential_owner(); actor:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid;
 IF p_operation IS NULL OR substring(p_operation::text,15,1)<>'4' THEN RAISE EXCEPTION 'Operation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO v FROM tnm_private.tutor_videos WHERE id=p_id AND tutor_id=t FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Video not found' USING ERRCODE='TC003'; END IF;
 SELECT * INTO prior FROM tnm_private.tutor_media_operations WHERE actor_id=actor AND operation_id=p_operation;
 IF FOUND THEN
  IF prior.kind<>'video' OR prior.action<>'confirm' OR prior.asset_id<>p_id THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
  RETURN jsonb_build_object('state','succeeded','result',tnm_private.tutor_video_public(p_id));
 END IF;
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE video_id=p_id;
 IF FOUND THEN
  IF j.actor_id<>actor OR j.operation_id<>p_operation THEN RAISE EXCEPTION 'Operation conflict' USING ERRCODE='TC004'; END IF;
  RETURN tnm_private.tutor_video_processing_status(p_id,p_operation);
 END IF;
 IF v.state<>'pending_upload' OR v.upload_expires_at+interval '10 minutes'<clock_timestamp() THEN
  RAISE EXCEPTION 'Video upload closed' USING ERRCODE='TC004'; END IF;
 -- Serialize admission as well as claims: an adversary cannot create an unbounded ready backlog.
 PERFORM pg_advisory_xact_lock(194740002);
 IF (SELECT count(*) FROM tnm_private.tutor_video_processing_jobs WHERE state IN ('queued','running'))>=100 THEN
  RAISE EXCEPTION 'Video processor queue full' USING ERRCODE='53300'; END IF;
 INSERT INTO tnm_private.tutor_video_processing_jobs(video_id,actor_id,operation_id,raw_key) VALUES(v.id,actor,p_operation,v.storage_key);
 INSERT INTO tnm_private.tutor_video_processing_orphans(storage_key,delete_after)
 VALUES(v.storage_key,v.upload_expires_at+interval '10 minutes') ON CONFLICT DO NOTHING;
 UPDATE tnm_private.tutor_videos SET state='processing' WHERE id=v.id;
 RETURN jsonb_build_object('state','queued');
END $$;

CREATE FUNCTION tnm_private.tutor_video_processing_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE j tnm_private.tutor_video_processing_jobs; v tnm_private.tutor_videos;
BEGIN
 PERFORM pg_advisory_xact_lock(194740002);
 WITH exhausted AS (
  UPDATE tnm_private.tutor_video_processing_jobs SET state='dead',error_code='VIDEO_PROCESSOR_UNAVAILABLE',lease=NULL,lease_until=NULL,updated_at=clock_timestamp()
  WHERE state='running' AND lease_until<=clock_timestamp() AND attempts>=5 RETURNING video_id
 ) UPDATE tnm_private.tutor_videos target_video SET state='pending_upload' FROM exhausted WHERE target_video.id=exhausted.video_id AND target_video.state='processing';
 IF (SELECT count(*) FROM tnm_private.tutor_video_processing_jobs WHERE state='running' AND lease_until>clock_timestamp())>=2 THEN RETURN NULL; END IF;
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE
  (state='queued' AND available_at<=clock_timestamp()) OR (state='running' AND lease_until<=clock_timestamp() AND attempts<5)
  ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO v FROM tnm_private.tutor_videos WHERE id=j.video_id;
 IF v.state<>'processing' THEN
  UPDATE tnm_private.tutor_video_processing_jobs SET state='dead',error_code='VIDEO_STATE_CONFLICT',lease=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE id=j.id;
  RETURN NULL;
 END IF;
 UPDATE tnm_private.tutor_video_processing_jobs SET state='running',attempts=attempts+1,lease=gen_random_uuid(),
  lease_until=clock_timestamp()+interval '5 minutes',canonical_key=gen_random_uuid()::text||'/'||gen_random_uuid()::text,updated_at=clock_timestamp()
  WHERE id=j.id RETURNING * INTO j;
 -- Register before Storage I/O, so a crash after upload cannot leave an untracked object.
 INSERT INTO tnm_private.tutor_video_processing_orphans(storage_key,delete_after) VALUES(j.canonical_key,clock_timestamp()+interval '10 minutes');
 RETURN jsonb_build_object('id',j.id,'videoId',j.video_id,'userId',j.actor_id,'operationId',j.operation_id,
  'rawKey',j.raw_key,'canonicalKey',j.canonical_key,'mimeType',v.mime_type,'sizeBytes',v.size_bytes,'lease',j.lease);
END $$;

CREATE FUNCTION tnm_private.tutor_video_processing_complete(p_job uuid,p_lease uuid,p_actual jsonb) RETURNS jsonb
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
 UPDATE tnm_private.tutor_videos SET storage_key=j.canonical_key,storage_etag=p_actual->>'storageEtag',state='pending_upload' WHERE id=v.id;
 response_data:=tnm_private.tutor_video_command('confirm',v.id,j.operation_id,p_actual);
 DELETE FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=j.canonical_key;
 UPDATE tnm_private.tutor_video_processing_jobs SET state='succeeded',result=response_data,lease=NULL,lease_until=NULL,error_code=NULL,updated_at=clock_timestamp() WHERE id=j.id;
 RETURN response_data;
END $$;

CREATE FUNCTION tnm_private.tutor_video_processing_failed(p_job uuid,p_lease uuid,p_error text,p_retryable boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE j tnm_private.tutor_video_processing_jobs;
BEGIN
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE id=p_job FOR UPDATE;
 IF NOT FOUND OR j.state<>'running' OR j.lease IS DISTINCT FROM p_lease OR j.lease_until<=clock_timestamp() THEN RETURN; END IF;
 UPDATE tnm_private.tutor_video_processing_jobs SET
  state=CASE WHEN p_retryable AND attempts<5 THEN 'queued' ELSE 'dead' END,
  available_at=clock_timestamp()+make_interval(secs=>least(300,5*power(2,attempts-1))::integer),
  error_code=CASE WHEN p_error IN ('VIDEO_CONTENT_INVALID','VIDEO_TOO_LARGE','VIDEO_PROCESSOR_BUSY','VIDEO_PROCESSOR_UNAVAILABLE','VIDEO_STORAGE_UNAVAILABLE','VIDEO_STATE_CONFLICT') THEN p_error ELSE 'VIDEO_PROCESSOR_UNAVAILABLE' END,
  lease=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE id=j.id;
 IF NOT p_retryable OR j.attempts>=5 THEN
  UPDATE tnm_private.tutor_videos SET state='pending_upload' WHERE id=j.video_id AND state='processing';
 END IF;
END $$;

CREATE FUNCTION tnm_private.tutor_video_processing_cleanup_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 WITH due AS (
  SELECT storage_key FROM tnm_private.tutor_video_processing_orphans WHERE delete_after<=clock_timestamp()
   AND (lease_until IS NULL OR lease_until<=clock_timestamp())
   AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_video_processing_jobs j WHERE j.state IN ('queued','running')
    AND (j.raw_key=tutor_video_processing_orphans.storage_key OR j.canonical_key=tutor_video_processing_orphans.storage_key))
   ORDER BY delete_after LIMIT 2 FOR UPDATE SKIP LOCKED
 ), claimed AS (
  UPDATE tnm_private.tutor_video_processing_orphans o SET lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes'
   FROM due WHERE o.storage_key=due.storage_key RETURNING o.storage_key,o.lease
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('key',storage_key,'lease',lease)),'[]') INTO result FROM claimed;
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.tutor_video_processing_cleanup_complete(p_key text,p_lease uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=p_key AND lease=p_lease AND lease_until>clock_timestamp()
$$;

CREATE FUNCTION tnm_private.tutor_video_processing_metrics() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('queued',count(*) FILTER(WHERE state='queued'),'running',count(*) FILTER(WHERE state='running'),
  'succeeded',count(*) FILTER(WHERE state='succeeded'),'dead',count(*) FILTER(WHERE state='dead')) FROM tnm_private.tutor_video_processing_jobs
$$;

-- Attach immutable validators to existing internal access envelopes without widening any authorization.
ALTER FUNCTION tnm_private.tutor_video_command(text,uuid,uuid,jsonb) RENAME TO tutor_video_command_before_processing;
CREATE FUNCTION tnm_private.tutor_video_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; etag text;
BEGIN
 result:=tnm_private.tutor_video_command_before_processing(p_action,p_id,p_operation,p_payload);
 IF p_action='confirm' AND NOT EXISTS(SELECT 1 FROM tnm_private.tutor_videos WHERE id=p_id AND storage_etag IS NOT NULL) THEN
  -- Raising after the authorized command rolls its changes back atomically, including review rows.
  RAISE EXCEPTION 'Immutable object validation required' USING ERRCODE='TC004';
 END IF;
 IF result ? 'storageKey' THEN
  SELECT storage_etag INTO etag FROM tnm_private.tutor_videos WHERE storage_key=result->>'storageKey';
  result:=result||jsonb_build_object('storageEtag',etag);
 END IF;
 RETURN result;
END $$;
ALTER FUNCTION tnm_private.tutor_video_published(uuid,uuid,jsonb) RENAME TO tutor_video_published_before_processing;
CREATE FUNCTION tnm_private.tutor_video_published(p_tutor uuid,p_id uuid,p_query jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; etag text;
BEGIN
 result:=tnm_private.tutor_video_published_before_processing(p_tutor,p_id,p_query);
 IF p_id IS NOT NULL AND result ? 'storageKey' THEN
  SELECT storage_etag INTO etag FROM tnm_private.tutor_videos WHERE storage_key=result->>'storageKey';
  result:=result||jsonb_build_object('storageEtag',etag);
 END IF;
 RETURN result;
END $$;
ALTER FUNCTION tnm_private.tutor_video_moderation_command(text,uuid,uuid,jsonb) RENAME TO tutor_video_moderation_command_before_processing;
CREATE FUNCTION tnm_private.tutor_video_moderation_command(p_action text,p_id uuid,p_operation uuid,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb; etag text;
BEGIN
 result:=tnm_private.tutor_video_moderation_command_before_processing(p_action,p_id,p_operation,p_payload);
 IF p_action='access' AND result ? 'storageKey' THEN
  SELECT storage_etag INTO etag FROM tnm_private.tutor_videos WHERE storage_key=result->>'storageKey';
  result:=result||jsonb_build_object('storageEtag',etag);
 END IF;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_video_command_before_processing(text,uuid,uuid,jsonb),
 tnm_private.tutor_video_published_before_processing(uuid,uuid,jsonb),
 tnm_private.tutor_video_moderation_command_before_processing(text,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT oid::regprocedure signature FROM pg_proc WHERE pronamespace='tnm_private'::regnamespace
  AND (proname LIKE 'tutor_video_processing_%' OR proname IN ('tutor_video_command','tutor_video_published','tutor_video_moderation_command')) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,tnm_backend',f.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tnm_backend',f.signature);
 END LOOP;
END $$;
COMMIT;
