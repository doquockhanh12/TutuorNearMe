-- Isolated fixture only. No application/Cloud DB access or Storage claims.
BEGIN;
CREATE FUNCTION pg_temp.check_file(ok boolean, description text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'File security check failed: %', description; END IF;
 PERFORM set_config('file_security.checks',(coalesce(nullif(current_setting('file_security.checks',true),''),'0')::integer+1)::text,true);
END $$;
CREATE FUNCTION pg_temp.error_file(statement text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE; END;
 PERFORM pg_temp.check_file(actual=expected,'expected error '||expected||', received '||coalesce(actual,'success'));
END $$;
INSERT INTO public.users(id,role,full_name) VALUES
 ('11111111-1111-4111-8111-111111111111','tutor','Synthetic file owner'),
 ('22222222-2222-4222-8222-222222222222','tutor','Synthetic other');
INSERT INTO public.tutor_profiles(id,user_id) VALUES
 ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111'),
 ('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222');
GRANT EXECUTE ON FUNCTION pg_temp.check_file(boolean,text),pg_temp.error_file(text,text) TO tnm_backend;
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO tnm_backend',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema())); END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE x jsonb; job jsonb; payload jsonb; id uuid; operation uuid:=gen_random_uuid(); n integer;
BEGIN
 PERFORM pg_temp.check_file(NOT has_table_privilege(current_user,'tnm_private.tutor_videos','UPDATE'),'no direct media mutations');
 PERFORM pg_temp.check_file(NOT has_function_privilege(current_user,'tnm_private.tutor_video_command_before_processing(text,uuid,uuid,jsonb)','EXECUTE'),'no bypass of sealed wrapper');
 PERFORM pg_temp.check_file(NOT has_function_privilege('authenticated','tnm_private.user_avatar_read(uuid)','EXECUTE'),'no browser RPC hash exposure');
 PERFORM pg_temp.check_file(NOT has_function_privilege('anon','tnm_private.tutor_video_processing_complete(uuid,uuid,jsonb)','EXECUTE'),'no browser canonical commit');
 PERFORM set_config('tnm.actor_user_id','11111111-1111-4111-8111-111111111111',true);
 x:=tnm_private.tutor_video_command('intent',NULL,gen_random_uuid(),'{"fileName":"Synthetic iPhone.mov","mimeType":"video/quicktime","sizeBytes":2048}');
 id:=(x->'video'->>'id')::uuid;
 PERFORM pg_temp.check_file(x->'video'->>'mimeType'='video/quicktime','MOV intent accepts correct MIME');
 PERFORM tnm_private.tutor_video_processing_enqueue(id,operation);
 job:=tnm_private.tutor_video_processing_claim();
 PERFORM pg_temp.check_file(job->>'mimeType'='video/quicktime','claim retains source MIME');
 payload:=jsonb_build_object('mimeType','video/mp4','sizeBytes',1024,'durationSeconds',5,'sha256',repeat('a',64),'storageEtag','"sealed-v1"',
  'sourceMimeType','video/quicktime','sourceSizeBytes',2048,'sourceDurationSeconds',5,'sourceSha256',repeat('b',64),'transcoded',true);
 PERFORM pg_temp.error_file(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',job->>'id',job->>'lease',payload||'{"sourceSizeBytes":4096}'),'22023');
 PERFORM pg_temp.error_file(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',job->>'id',job->>'lease',payload||'{"transcoded":false}'),'22023');
 PERFORM pg_temp.error_file(format('SELECT tnm_private.tutor_video_processing_complete(%L,%L,%L)',job->>'id',job->>'lease',payload||'{"mimeType":"video/quicktime"}'),'22023');
 x:=tnm_private.tutor_video_processing_complete((job->>'id')::uuid,(job->>'lease')::uuid,payload);
 PERFORM pg_temp.check_file(x->>'mimeType'='video/mp4' AND (x->>'sizeBytes')::integer=1024,'canonical output visible only as MP4');
 PERFORM pg_temp.check_file(x->>'status'='pending_review','technical validation cannot publish');
 x:=tnm_private.tutor_video_processing_enqueue(id,operation);
 PERFORM pg_temp.check_file(x->>'state'='succeeded','same confirmation operation replays');
 PERFORM set_config('tnm.actor_user_id','22222222-2222-4222-8222-222222222222',true);
 PERFORM pg_temp.error_file(format('SELECT tnm_private.tutor_video_command(''access'',%L,NULL,''{}'')',id),'TC003');
 PERFORM set_config('tnm.actor_user_id','11111111-1111-4111-8111-111111111111',true);
 FOR n IN 1..9 LOOP
  PERFORM tnm_private.tutor_video_command('intent',NULL,gen_random_uuid(),'{"fileName":"Quota.mov","mimeType":"video/quicktime","sizeBytes":2048}');
 END LOOP;
 PERFORM pg_temp.error_file('SELECT tnm_private.tutor_video_command(''intent'',NULL,gen_random_uuid(),''{"fileName":"Excess.mov","mimeType":"video/quicktime","sizeBytes":2048}'')','TC004');
 x:=tnm_private.user_avatar_command('intent',NULL,gen_random_uuid(),'{"fileName":"Avatar.png","mimeType":"image/png","sizeBytes":10}');
 PERFORM tnm_private.user_avatar_command('confirm',(x->'avatar'->>'id')::uuid,gen_random_uuid(),jsonb_build_object('mimeType','image/png','sizeBytes',10,'sha256',repeat('c',64)));
 x:=tnm_private.user_avatar_read('11111111-1111-4111-8111-111111111111');
 PERFORM pg_temp.check_file(x->>'sha256'=repeat('c',64),'backend avatar read returns persisted integrity hash');
END $$;
RESET ROLE;
SELECT pg_temp.check_file(source_mime_type='video/quicktime' AND source_size_bytes=2048 AND source_sha256=repeat('b',64)
 AND mime_type='video/mp4' AND size_bytes=1024 AND sha256=repeat('a',64) AND transcoded,'source/canonical metadata persisted separately')
 FROM tnm_private.tutor_videos WHERE state='pending_review';
SELECT pg_temp.check_file(public=false AND allowed_mime_types @> ARRAY['video/quicktime'],'MOV bucket stays private') FROM storage.buckets WHERE id='tutor-videos-private';
SELECT current_setting('file_security.checks')::integer AS assertions;
ROLLBACK;

