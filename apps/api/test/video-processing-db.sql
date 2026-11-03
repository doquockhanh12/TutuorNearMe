-- Rollback-only assertions for the isolated video-processing-db.mjs fixture.
-- Never run on an application database: claim RPCs intentionally act across owners.
BEGIN;
DO $$ BEGIN
 IF current_setting('tnm.embedded_sql_test',true) IS DISTINCT FROM 'video-jobs' THEN
  RAISE EXCEPTION 'Use the isolated embedded video-processing-db.mjs runner'; END IF;
END $$;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='5s';
CREATE FUNCTION pg_temp.video_assert(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Video job assertion: %',message; END IF;
 PERFORM set_config('video_test.assertions',(coalesce(nullif(current_setting('video_test.assertions',true),''),'0')::integer+1)::text,true);
END $$;
CREATE FUNCTION pg_temp.video_error(command text,expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
 BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE; END;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Expected SQLSTATE %, received % for %',expected,coalesce(actual,'success'),command; END IF;
 PERFORM set_config('video_test.assertions',(coalesce(nullif(current_setting('video_test.assertions',true),''),'0')::integer+1)::text,true);
END $$;
DO $$ DECLARE owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); profile uuid:=gen_random_uuid(); other_profile uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.users(id,full_name,display_name,role) VALUES(owner_id,'Synthetic video owner','Synthetic','tutor'),(other_id,'Synthetic other owner','Synthetic','tutor');
 INSERT INTO public.tutor_profiles(id,user_id) VALUES(profile,owner_id),(other_profile,other_id);
 PERFORM set_config('video_test.context',jsonb_build_object('owner',owner_id,'other',other_id,'profile',profile)::text,true);
 EXECUTE format('GRANT USAGE ON SCHEMA %I TO tnm_backend',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.video_assert(boolean,text),pg_temp.video_error(text,text) TO tnm_backend;

-- Test RPCs as the restricted runtime, not as the fixture's database owner.
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE f record; role_name text; c jsonb:=current_setting('video_test.context')::jsonb;
 ids jsonb:='[]'; x jsonb; id uuid; op uuid; n integer;
BEGIN
 FOR f IN SELECT oid::regprocedure signature FROM pg_proc WHERE pronamespace='tnm_private'::regnamespace AND proname LIKE 'tutor_video_processing_%' LOOP
  PERFORM pg_temp.video_assert(has_function_privilege(current_user,f.signature,'EXECUTE'),'runtime may execute video job RPC');
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   PERFORM pg_temp.video_assert(NOT has_function_privilege(role_name,f.signature,'EXECUTE'),'browser/service role cannot execute video job RPC');
  END LOOP;
 END LOOP;
 PERFORM pg_temp.video_assert(NOT has_table_privilege(current_user,'tnm_private.tutor_video_processing_jobs','SELECT'),'no direct job table reads');
 PERFORM pg_temp.video_assert(NOT has_table_privilege(current_user,'tnm_private.tutor_video_processing_orphans','DELETE'),'no direct orphan deletion');
 PERFORM pg_temp.video_assert(NOT has_function_privilege(current_user,'tnm_private.tutor_video_command_before_processing(text,uuid,uuid,jsonb)','EXECUTE'),'cannot bypass command wrapper');
 PERFORM pg_temp.video_error('SELECT * FROM tnm_private.tutor_video_processing_jobs','42501');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 FOR n IN 1..4 LOOP
  x:=tnm_private.tutor_video_command('intent',NULL,gen_random_uuid(),'{"fileName":"synthetic.mp4","mimeType":"video/mp4","sizeBytes":1024}');
  id:=(x->'video'->>'id')::uuid; op:=gen_random_uuid();
  ids:=ids||jsonb_build_array(jsonb_build_object('id',id,'op',op));
  IF n<=3 THEN
   x:=tnm_private.tutor_video_processing_enqueue(id,op);
   PERFORM pg_temp.video_assert(x->>'state'='queued','admitted job is queued');
   x:=tnm_private.tutor_video_processing_enqueue(id,op);
   PERFORM pg_temp.video_assert(x->>'state'='queued','double enqueue is an idempotent replay');
   PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_enqueue(%L,gen_random_uuid())',id),'TC004');
  END IF;
 END LOOP;
 PERFORM set_config('video_test.ids',ids::text,true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_command(''confirm'',%L,gen_random_uuid(),%L)',ids->3->>'id',
  jsonb_build_object('mimeType','video/mp4','sizeBytes',1024,'sha256',repeat('c',64),'durationSeconds',10)),'TC004');
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_enqueue(%L,%L)',ids->3->>'id',ids->0->>'op'),'23505');
 PERFORM set_config('tnm.actor_user_id',c->>'other',true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_status(%L,%L)',ids->0->>'id',ids->0->>'op'),'TC003');
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_enqueue(%L,gen_random_uuid())',ids->0->>'id'),'TC003');
 PERFORM set_config('tnm.actor_user_id','',true);
 x:=tnm_private.tutor_video_processing_claim(); PERFORM set_config('video_test.first',x::text,true);
 PERFORM pg_temp.video_assert(x IS NOT NULL AND x->>'rawKey'<>x->>'canonicalKey','claim reserves a different canonical key');
 x:=tnm_private.tutor_video_processing_claim(); PERFORM set_config('video_test.second',x::text,true);
 PERFORM pg_temp.video_assert(x IS NOT NULL AND x->>'id'<>current_setting('video_test.first')::jsonb->>'id','second claim differs');
 PERFORM pg_temp.video_assert(tnm_private.tutor_video_processing_claim() IS NULL,'global live lease cap is two');
END $$;
RESET ROLE;
DO $$ DECLARE first jsonb:=current_setting('video_test.first')::jsonb;
BEGIN
 PERFORM pg_temp.video_assert((SELECT count(*)=3 FROM tnm_private.tutor_video_processing_jobs),'double enqueue and operation conflict create no extra job');
 PERFORM pg_temp.video_assert((SELECT state='pending_upload' FROM tnm_private.tutor_videos WHERE id=(current_setting('video_test.ids')::jsonb->3->>'id')::uuid),'failed operation reuse rolls back video state');
 PERFORM pg_temp.video_assert(EXISTS(SELECT 1 FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=first->>'canonicalKey'),'canonical orphan is registered before external upload');
 PERFORM pg_temp.video_assert((SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('tnm_private.tutor_video_processing_jobs'::regclass,'tnm_private.tutor_video_processing_orphans'::regclass)),'job/orphan tables force RLS');
 UPDATE tnm_private.tutor_video_processing_orphans SET delete_after=clock_timestamp()-interval '1 second';
END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE first jsonb:=current_setting('video_test.first')::jsonb; c jsonb:=current_setting('video_test.context')::jsonb; x jsonb;
 actual jsonb:=jsonb_build_object('mimeType','video/mp4','sizeBytes',1024,'sha256',repeat('b',64),'durationSeconds',120);
BEGIN
 PERFORM pg_temp.video_assert(jsonb_array_length(tnm_private.tutor_video_processing_cleanup_claim())=0,'cleanup excludes raw/canonical objects of queued and live jobs');
 PERFORM set_config('tnm.actor_user_id',c->>'other',true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',first->>'id',first->>'lease',actual),'TC004');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_complete(%L,gen_random_uuid(),%L)',first->>'id',actual),'TC004');
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',first->>'id',first->>'lease',actual),'22023');
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',first->>'id',first->>'lease',actual||jsonb_build_object('storageEtag',E'bad\r\netag')),'22023');
 x:=tnm_private.tutor_video_processing_complete((first->>'id')::uuid,(first->>'lease')::uuid,actual||'{"storageEtag":"\"sealed-etag\""}');
 PERFORM pg_temp.video_assert(x->>'status'='pending_review' AND x->>'published'='false','completion queues private moderation');
 x:=tnm_private.tutor_video_processing_status((first->>'videoId')::uuid,(first->>'operationId')::uuid);
 PERFORM pg_temp.video_assert(x->>'state'='succeeded' AND x->'result'->>'id'=first->>'videoId','owner status returns completion receipt');
 x:=tnm_private.tutor_video_processing_enqueue((first->>'videoId')::uuid,(first->>'operationId')::uuid);
 PERFORM pg_temp.video_assert(x->>'state'='succeeded','completed enqueue replays success');
END $$;
RESET ROLE;
DO $$ DECLARE first jsonb:=current_setting('video_test.first')::jsonb; second jsonb:=current_setting('video_test.second')::jsonb;
BEGIN
 PERFORM pg_temp.video_assert((SELECT storage_key=first->>'canonicalKey' AND storage_etag='"sealed-etag"' FROM tnm_private.tutor_videos WHERE id=(first->>'videoId')::uuid),'completion atomically swaps raw key for sealed canonical bytes');
 PERFORM pg_temp.video_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=first->>'canonicalKey'),'successful canonical is removed from orphan queue');
 PERFORM pg_temp.video_assert(EXISTS(SELECT 1 FROM tnm_private.tutor_video_processing_orphans WHERE storage_key=first->>'rawKey'),'raw upload remains scheduled for safe cleanup');
 UPDATE tnm_private.tutor_video_processing_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=(second->>'id')::uuid;
END $$;

-- Expired leases are fenced, rotate canonical keys, and stop after exactly five attempts.
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE second jsonb:=current_setting('video_test.second')::jsonb; x jsonb; c jsonb:=current_setting('video_test.context')::jsonb;
BEGIN
 x:=tnm_private.tutor_video_processing_claim();
 PERFORM pg_temp.video_assert(x->>'id'=second->>'id' AND x->>'lease'<>second->>'lease' AND x->>'canonicalKey'<>second->>'canonicalKey','expired lease reclaim fences old lease and rotates canonical');
 PERFORM set_config('video_test.retry',x::text,true);
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,''{}'')',second->>'id',second->>'lease'),'TC004');
 PERFORM tnm_private.tutor_video_processing_failed((second->>'id')::uuid,(second->>'lease')::uuid,'VIDEO_CONTENT_INVALID',false);
 PERFORM pg_temp.video_assert(tnm_private.tutor_video_processing_status((x->>'videoId')::uuid,(x->>'operationId')::uuid)->>'state'='running','stale failure cannot terminate a reclaimed lease');
 PERFORM tnm_private.tutor_video_processing_failed((x->>'id')::uuid,(x->>'lease')::uuid,'VIDEO_STORAGE_UNAVAILABLE',true);
END $$;
RESET ROLE;
DO $$ DECLARE j tnm_private.tutor_video_processing_jobs;
BEGIN
 SELECT * INTO j FROM tnm_private.tutor_video_processing_jobs WHERE id=(current_setting('video_test.retry')::jsonb->>'id')::uuid;
 PERFORM pg_temp.video_assert(j.state='queued' AND j.attempts=2 AND j.available_at>clock_timestamp(),'retry backoff preserves attempt count');
 UPDATE tnm_private.tutor_video_processing_jobs SET attempts=4,available_at=clock_timestamp()-interval '1 hour' WHERE id=j.id;
END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE x jsonb;
BEGIN
 x:=tnm_private.tutor_video_processing_claim();
 PERFORM pg_temp.video_assert(x->>'id'=current_setting('video_test.retry')::jsonb->>'id','fifth attempt is claimed');
 PERFORM set_config('video_test.fifth',x::text,true);
 PERFORM tnm_private.tutor_video_processing_failed((x->>'id')::uuid,(x->>'lease')::uuid,'not-an-approved-error',true);
END $$;
RESET ROLE;
DO $$ DECLARE fifth jsonb:=current_setting('video_test.fifth')::jsonb; exhausted_video_id uuid;
BEGIN
 PERFORM pg_temp.video_assert((SELECT state='dead' AND attempts=5 AND error_code='VIDEO_PROCESSOR_UNAVAILABLE' FROM tnm_private.tutor_video_processing_jobs WHERE id=(fifth->>'id')::uuid),'fifth retry is terminal with a sanitized error');
 PERFORM pg_temp.video_assert((SELECT state='pending_upload' FROM tnm_private.tutor_videos WHERE id=(fifth->>'videoId')::uuid),'terminal failure restores existing upload TTL cleanup eligibility');
 -- Test an exhausted lease that crashed without reporting failure.
 SELECT video_id INTO exhausted_video_id FROM tnm_private.tutor_video_processing_jobs WHERE state='queued' LIMIT 1;
 UPDATE tnm_private.tutor_video_processing_jobs SET state='running',attempts=5,lease=gen_random_uuid(),lease_until=clock_timestamp()-interval '1 second' WHERE video_id=exhausted_video_id;
 PERFORM set_config('video_test.exhausted_video',exhausted_video_id::text,true);
END $$;
SET LOCAL ROLE tnm_backend;
SELECT tnm_private.tutor_video_processing_claim();
RESET ROLE;
DO $$ BEGIN
 PERFORM pg_temp.video_assert((SELECT state='dead' AND attempts=5 FROM tnm_private.tutor_video_processing_jobs WHERE video_id=current_setting('video_test.exhausted_video')::uuid),'crashed fifth lease becomes dead');
 PERFORM pg_temp.video_assert((SELECT state='pending_upload' FROM tnm_private.tutor_videos WHERE id=current_setting('video_test.exhausted_video')::uuid),'crashed terminal lease restores TTL cleanup');
END $$;

-- Synthetic global backlog fixtures bypass per-owner intent quota only to reach the cap.
DO $$ DECLARE c jsonb:=current_setting('video_test.context')::jsonb; n integer; fixture_video_id uuid;
BEGIN
 FOR n IN 1..100 LOOP
  fixture_video_id:=gen_random_uuid();
  INSERT INTO tnm_private.tutor_videos(id,tutor_id,file_name,mime_type,size_bytes,storage_key,state,upload_expires_at)
   VALUES(fixture_video_id,(c->>'profile')::uuid,'Synthetic backlog','video/mp4',1024,gen_random_uuid()||'/'||gen_random_uuid(),'processing',clock_timestamp()+interval '1 hour');
  INSERT INTO tnm_private.tutor_video_processing_jobs(video_id,actor_id,operation_id,raw_key)
   SELECT fixture_video_id,(c->>'owner')::uuid,gen_random_uuid(),storage_key FROM tnm_private.tutor_videos WHERE tutor_videos.id=fixture_video_id;
 END LOOP;
END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE ids jsonb:=current_setting('video_test.ids')::jsonb;
BEGIN
 PERFORM set_config('tnm.actor_user_id',current_setting('video_test.context')::jsonb->>'owner',true);
 PERFORM pg_temp.video_error(format('SELECT tnm_private.tutor_video_processing_enqueue(%L,gen_random_uuid())',ids->3->>'id'),'53300');
END $$;
RESET ROLE;
DO $$ BEGIN
 PERFORM pg_temp.video_assert((SELECT count(*)=100 FROM tnm_private.tutor_video_processing_jobs WHERE state IN ('queued','running')),'backlog admission rejects the 101st job');
 PERFORM pg_temp.video_assert((SELECT state='pending_upload' FROM tnm_private.tutor_videos WHERE id=(current_setting('video_test.ids')::jsonb->3->>'id')::uuid),'rejected admission leaves source video unchanged');
END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE x jsonb;
BEGIN
 x:=tnm_private.tutor_video_processing_claim();
 PERFORM set_config('video_test.invalid',x::text,true);
 PERFORM tnm_private.tutor_video_processing_failed((x->>'id')::uuid,(x->>'lease')::uuid,'VIDEO_CONTENT_INVALID',false);
END $$;
RESET ROLE;
DO $$ DECLARE x jsonb:=current_setting('video_test.invalid')::jsonb;
BEGIN
 PERFORM pg_temp.video_assert((SELECT state='dead' AND attempts=1 AND error_code='VIDEO_CONTENT_INVALID' FROM tnm_private.tutor_video_processing_jobs WHERE id=(x->>'id')::uuid),'nonretryable invalid bytes become terminal on first attempt');
 PERFORM pg_temp.video_assert((SELECT state='pending_upload' FROM tnm_private.tutor_videos WHERE id=(x->>'videoId')::uuid),'nonretryable invalid bytes restore upload TTL cleanup');
END $$;
SELECT current_setting('video_test.assertions')::integer AS assertions;
ROLLBACK;
