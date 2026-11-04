-- Rollback-only blind-review regression with the real sealed video-processing workflow.
-- Does not prove Storage deletion, HTTP authentication or multi-session concurrency.
BEGIN;
DO $$ BEGIN
 IF current_setting('tnm.embedded_sql_test',true) IS DISTINCT FROM 'file-security' THEN
  RAISE EXCEPTION 'Use the isolated file-security-db.mjs embedded runner'; END IF;
END $$;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='5s';
CREATE FUNCTION pg_temp.media_assert(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Media assertion: %',message; END IF;
 PERFORM set_config('media_test.assertions',(coalesce(nullif(current_setting('media_test.assertions',true),''),'0')::integer+1)::text,true);
END $$;
CREATE FUNCTION pg_temp.media_error(command text,expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
 BEGIN EXECUTE command; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE; END;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Expected SQLSTATE %, received % for %',expected,coalesce(actual,'success'),command; END IF;
 PERFORM set_config('media_test.assertions',(coalesce(nullif(current_setting('media_test.assertions',true),''),'0')::integer+1)::text,true);
END $$;
-- Synthetic metadata models the worker's successful validation. It does not prove decoding or Storage.
-- SECURITY INVOKER preserves every runtime RPC authorization, lease and canonical-binding check.
CREATE FUNCTION pg_temp.media_confirm_video(p_id uuid,p_operation uuid,p_actual jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE queued jsonb; job jsonb;
BEGIN
 queued:=tnm_private.tutor_video_processing_enqueue(p_id,p_operation);
 IF queued->>'state'='succeeded' THEN RETURN queued->'result'; END IF;
 job:=tnm_private.tutor_video_processing_claim();
 PERFORM pg_temp.media_assert(job IS NOT NULL AND job->>'videoId'=p_id::text,'sealed confirmation claims its intended isolated fixture');
 RETURN tnm_private.tutor_video_processing_complete((job->>'id')::uuid,(job->>'lease')::uuid,
  p_actual||jsonb_build_object('sourceMimeType',job->>'mimeType','sourceSizeBytes',(job->>'sizeBytes')::bigint,
   'sourceSha256',p_actual->>'sha256','sourceDurationSeconds',(p_actual->>'durationSeconds')::numeric,
   'transcoded',false,'storageEtag','"synthetic-review-seal"'));
END $$;
-- Fixture-only ordering inside the isolated embedded database, rolled back below.
CREATE FUNCTION pg_temp.media_prioritize() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE tnm_private.tutor_media_reviews SET created_at='1900-01-01'
 WHERE tutor_id=(current_setting('media_test.context')::jsonb->>'tutor')::uuid
$$;
DO $$ DECLARE tutor_user uuid:=gen_random_uuid(); learner_user uuid:=gen_random_uuid(); admin_user uuid:=gen_random_uuid();
 admin2 uuid:=gen_random_uuid(); super_user uuid; profile uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); other_profile uuid:=gen_random_uuid(); a uuid;
BEGIN
 -- A real installation allows one SuperAdmin. Reuse its ID only for a denial check.
 SELECT id INTO super_user FROM public.users WHERE role='super_admin' LIMIT 1;
 IF super_user IS NULL THEN
  super_user:=gen_random_uuid();
  INSERT INTO auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
   VALUES(super_user,'authenticated','authenticated',super_user||'@media-test.invalid','{"provider":"email","providers":["email"]}','{}',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
   VALUES(super_user,super_user,'Synthetic super admin','Synthetic super admin','super_admin');
 END IF;
 FOREACH a IN ARRAY ARRAY[tutor_user,learner_user,admin_user,admin2,other_user] LOOP
  INSERT INTO auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
   VALUES(a,'authenticated','authenticated',a||'@media-test.invalid','{"provider":"email","providers":["email"]}','{}',now(),now());
 END LOOP;
 INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
 VALUES(tutor_user,tutor_user,'Synthetic tutor','Synthetic tutor','tutor'),
  (learner_user,learner_user,'Synthetic learner','Synthetic learner','learner'),
  (admin_user,admin_user,'Synthetic admin','Synthetic admin','admin'),
  (admin2,admin2,'Synthetic admin2','Synthetic admin2','admin'),
  (other_user,other_user,'Synthetic other tutor','Synthetic other tutor','tutor');
 INSERT INTO public.tutor_profiles(id,user_id) VALUES(profile,tutor_user),(other_profile,other_user);
 -- Structural, rolled-back fixtures only: these dummy records do not prove real KYC.
 FOREACH a IN ARRAY ARRAY[tutor_user,learner_user,other_user] LOOP
  INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,
   encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_by,verified_at)
  VALUES(a,'identity_card','synthetic-media-fixture/'||a,decode(repeat('ab',32),'hex'),decode(md5(a::text)||md5(a::text),'hex'),
   1,'Synthetic media user '||a,'1990-01-01','image/png',128,repeat('a',64),'verified','admin',admin_user,clock_timestamp());
  -- The real schema syncs from the document; this also supports the embedded dependency fixture.
  UPDATE public.users SET identity_verification_status='verified',legal_name='Synthetic media user '||a,
   date_of_birth='1990-01-01',identity_verified_at=coalesce(identity_verified_at,clock_timestamp()) WHERE id=a;
 END LOOP;
 UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id IN (profile,other_profile);
 PERFORM set_config('media_test.context',jsonb_build_object('owner',tutor_user,'learner',learner_user,'admin',admin_user,'admin2',admin2,
  'super',super_user,'tutor',profile,'otherOwner',other_user,'otherTutor',other_profile)::text,true);
 EXECUTE format('GRANT USAGE ON SCHEMA %I TO tnm_backend',(SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
REVOKE ALL ON FUNCTION pg_temp.media_prioritize() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pg_temp.media_assert(boolean,text),pg_temp.media_error(text,text),pg_temp.media_prioritize(),pg_temp.media_confirm_video(uuid,uuid,jsonb) TO tnm_backend;

SET LOCAL ROLE tnm_backend;
DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb; x jsonb; task jsonb; id uuid; op uuid:=gen_random_uuid();
 meta jsonb:='{"fileName":"test.pdf","documentType":"certificate","mimeType":"application/pdf","sizeBytes":128}';
 actual jsonb:=jsonb_build_object('mimeType','application/pdf','sizeBytes',128,'sha256',repeat('a',64));
BEGIN
 PERFORM pg_temp.media_assert(NOT has_table_privilege(current_user,'tnm_private.tutor_media_reviews','SELECT'),'runtime has no media table access');
 PERFORM pg_temp.media_assert(NOT has_function_privilege('authenticated','tnm_private.tutor_video_command(text,uuid,uuid,jsonb)','EXECUTE'),'browser cannot call video RPC');
 PERFORM pg_temp.media_assert(NOT has_function_privilege(current_user,'tnm_private.tutor_media_reject(text,uuid,text)','EXECUTE'),'runtime cannot bypass assigned moderation');
 PERFORM pg_temp.media_assert(NOT has_function_privilege(current_user,'tnm_private.tutor_credential_command_before_media(text,uuid,uuid,jsonb)','EXECUTE'),'runtime cannot bypass credential wrapper');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 x:=tnm_private.tutor_credential_command('intent',NULL,op,meta); id:=(x->'document'->>'id')::uuid;
 x:=tnm_private.tutor_credential_command('confirm',id,gen_random_uuid(),actual);
 PERFORM pg_temp.media_assert(x->>'technicalValidationStatus'='passed' AND x->>'contentModerationStatus'='pending_review','technical confirmation enters review');
 PERFORM pg_temp.media_assert(x->>'published'='false' AND x->>'authenticityStatus'='unverified','private and no truth assertion');
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_publication(%L,gen_random_uuid(),true)',id),'TC004');
 PERFORM set_config('tnm.actor_user_id',c->>'otherOwner',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_command(''access'',%L,NULL,''{}'')',id),'TC003');
 PERFORM set_config('tnm.actor_user_id',c->>'super',true);
 PERFORM pg_temp.media_error('SELECT tnm_private.tutor_credential_moderation_command(''claim'',NULL,gen_random_uuid(),''{}'')','42501');
 PERFORM set_config('tnm.actor_user_id',c->>'admin',true);
 PERFORM pg_temp.media_prioritize();
 task:=tnm_private.tutor_credential_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(task->'document'->>'id'=id::text,'admin claims FIFO task');
 PERFORM pg_temp.media_assert(NOT task ? 'tutorId' AND NOT task ? 'storageKey' AND NOT task ? 'userId','blind claim');
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_moderation_command(''decide'',%L,gen_random_uuid(),%L)',task->>'taskId',
  jsonb_build_object('leaseToken',task->>'leaseToken','decision','approved','reason','Reviewed technical content')),'22023');
 x:=tnm_private.tutor_credential_moderation_command('access',(task->>'taskId')::uuid,NULL,jsonb_build_object('leaseToken',task->>'leaseToken'));
 PERFORM pg_temp.media_assert(x->>'sha256'=repeat('a',64) AND x->>'storageKey' IS NOT NULL,'assigned access includes server hash');
 PERFORM tnm_private.tutor_credential_moderation_command('viewed',(task->>'taskId')::uuid,NULL,jsonb_build_object('leaseToken',task->>'leaseToken'));
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_moderation_command(''decide'',%L,gen_random_uuid(),%L)',task->>'taskId',
  jsonb_build_object('leaseToken',task->>'leaseToken','decision','approved','reason','Reviewed technical content','authenticityStatus','authenticated','authenticityEvidence','Arbitrary untrusted text')),'TC004');
 x:=tnm_private.tutor_credential_moderation_command('decide',(task->>'taskId')::uuid,gen_random_uuid(),jsonb_build_object('leaseToken',task->>'leaseToken','decision','approved','reason','Reviewed technical content'));
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 x:=tnm_private.tutor_credential_publication(id,gen_random_uuid(),true);
 PERFORM pg_temp.media_assert(x->>'published'='true' AND x->>'authenticityStatus'='unverified' AND x->>'reviewStatus'<>'verified','approval permits publication without verified lie');
 PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
 x:=tnm_private.tutor_credential_published((c->>'tutor')::uuid,id,'{}');
 PERFORM pg_temp.media_assert(x->>'sha256'=repeat('a',64) AND x->'document'->>'id'=id::text,'learner accesses only published credential');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM tnm_private.tutor_credential_publication(id,gen_random_uuid(),false);
 PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_published(%L,%L,''{}'')',c->>'tutor',id),'TC003');
 PERFORM set_config('media_test.credential',id::text,true);
END $$;

DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb; x jsonb; id uuid; first_id uuid; task jsonb; n integer;
 meta jsonb:='{"fileName":"video.mp4","mimeType":"video/mp4","sizeBytes":1024}'; actual jsonb:=jsonb_build_object('mimeType','video/mp4','sizeBytes',1024,'sha256',repeat('b',64),'durationSeconds',300);
BEGIN
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 FOR n IN 1..10 LOOP
  x:=tnm_private.tutor_video_command('intent',NULL,gen_random_uuid(),meta); id:=(x->'video'->>'id')::uuid;
  IF n=1 THEN first_id:=id; END IF;
 END LOOP;
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_command(''intent'',NULL,gen_random_uuid(),%L)',meta),'TC004');
 PERFORM pg_temp.media_error(format('SELECT pg_temp.media_confirm_video(%L,gen_random_uuid(),%L)',first_id,actual||'{"durationSeconds":300.01}'),'22023');
 x:=pg_temp.media_confirm_video(first_id,gen_random_uuid(),actual);
 PERFORM pg_temp.media_assert(x->>'status'='pending_review' AND x->>'published'='false','real duration boundary queues privately');
 PERFORM set_config('tnm.actor_user_id',c->>'admin',true);
 PERFORM pg_temp.media_prioritize();
 task:=tnm_private.tutor_video_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(task->'video'->>'id'=first_id::text,'claim video');
 PERFORM set_config('media_test.expired_task',task::text,true);
 PERFORM set_config('media_test.video',first_id::text,true);
 PERFORM set_config('tnm.actor_user_id',c->>'admin2',true);
 x:=tnm_private.tutor_video_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(x IS NULL,'second reviewer cannot claim active leased video');
END $$;
RESET ROLE;
UPDATE tnm_private.tutor_media_reviews SET lease_until=clock_timestamp()-interval '1 second'
 WHERE id=(current_setting('media_test.expired_task')::jsonb->>'taskId')::uuid;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb; old_task jsonb:=current_setting('media_test.expired_task')::jsonb; task jsonb; x jsonb; id uuid:=current_setting('media_test.video')::uuid;
BEGIN
 PERFORM set_config('tnm.actor_user_id',c->>'admin2',true);
 PERFORM pg_temp.media_prioritize();
 task:=tnm_private.tutor_video_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(task->>'leaseToken'<>old_task->>'leaseToken','expired task reassigned with new token');
 PERFORM set_config('tnm.actor_user_id',c->>'admin',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_moderation_command(''access'',%L,NULL,%L)',old_task->>'taskId',jsonb_build_object('leaseToken',old_task->>'leaseToken')),'TC003');
 PERFORM set_config('tnm.actor_user_id',c->>'admin2',true);
 PERFORM tnm_private.tutor_video_moderation_command('viewed',(task->>'taskId')::uuid,NULL,jsonb_build_object('leaseToken',task->>'leaseToken'));
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_moderation_command(''decide'',%L,gen_random_uuid(),%L)',task->>'taskId',jsonb_build_object('leaseToken',task->>'leaseToken','decision','rejected','reason','')),'22023');
 x:=tnm_private.tutor_video_moderation_command('decide',(task->>'taskId')::uuid,gen_random_uuid(),jsonb_build_object('leaseToken',task->>'leaseToken','decision','rejected','reason','Rejected with mandatory explanation'));
 PERFORM pg_temp.media_assert(x->>'videoId'=id::text,'rejection returns cleanup target');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_command(''access'',%L,NULL,''{}'')',id),'TC003');
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_publication(%L,gen_random_uuid(),true)',id),'TC004');
 x:=tnm_private.tutor_video_cleanup_claim(id);
 PERFORM pg_temp.media_assert(jsonb_array_length(x)>=1,'reject immediately schedules physical cleanup');
 PERFORM tnm_private.tutor_video_cleanup_failed(id,(x->0->>'lease')::uuid);
END $$;
RESET ROLE;
DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb;
BEGIN
 PERFORM pg_temp.media_assert((SELECT count(*) FROM public.notifications WHERE recipient_id=(c->>'owner')::uuid AND type='tutor_media_rejected')=1,'durable rejection notification exactly once');
 PERFORM pg_temp.media_assert(EXISTS(SELECT 1 FROM tnm_private.tutor_media_audit WHERE asset_id=current_setting('media_test.video')::uuid AND action='lease_expired'),'lease expiry audit');
 PERFORM pg_temp.media_assert(EXISTS(SELECT 1 FROM tnm_private.tutor_media_audit WHERE asset_id=current_setting('media_test.video')::uuid AND action='reassigned'),'explicit reassignment audit');
 PERFORM pg_temp.media_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_media_audit WHERE metadata ? 'leaseToken'),'audit stores no bearer lease token');
 PERFORM pg_temp.media_error('UPDATE tnm_private.tutor_media_audit SET action=''tampered''','42501');
 PERFORM pg_temp.media_assert((SELECT status<>'verified' FROM public.tutor_verification_documents WHERE id=current_setting('media_test.credential')::uuid),'media approval did not become identity/certificate verified');
END $$;
-- Rejection of a confirmed credential deletes bytes immediately, then repeats after upload TTL.
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb; x jsonb; task jsonb; id uuid; lease uuid;
BEGIN
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 x:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),'{"fileName":"reject.pdf","documentType":"certificate","mimeType":"application/pdf","sizeBytes":128}');
 id:=(x->'document'->>'id')::uuid;
 PERFORM tnm_private.tutor_credential_command('confirm',id,gen_random_uuid(),jsonb_build_object('mimeType','application/pdf','sizeBytes',128,'sha256',repeat('c',64)));
 PERFORM set_config('tnm.actor_user_id',c->>'admin',true);
 PERFORM pg_temp.media_prioritize();
 task:=tnm_private.tutor_credential_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(task->'document'->>'id'=id::text,'claim rejected credential fixture');
 PERFORM tnm_private.tutor_credential_moderation_command('viewed',(task->>'taskId')::uuid,NULL,jsonb_build_object('leaseToken',task->>'leaseToken'));
 PERFORM tnm_private.tutor_credential_moderation_command('decide',(task->>'taskId')::uuid,gen_random_uuid(),jsonb_build_object('leaseToken',task->>'leaseToken','decision','rejected','reason','Certificate content rejected by reviewer'));
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_credential_command(''access'',%L,NULL,''{}'')',id),'TC003');
 x:=tnm_private.tutor_credential_cleanup_claim(id,false);
 PERFORM pg_temp.media_assert(jsonb_array_length(x)=1,'certificate early delete claim before upload expiry');
 lease:=(x->0->>'lease')::uuid;
 PERFORM tnm_private.tutor_credential_cleanup_complete(id,lease);
 x:=tnm_private.tutor_credential_cleanup_claim(id,false);
 PERFORM pg_temp.media_assert(jsonb_array_length(x)=0,'early delete waits for delayed protective purge');
 PERFORM set_config('media_test.rejected_credential',id::text,true);
END $$;
RESET ROLE;
UPDATE tnm_private.tutor_credential_deletions SET ready_after=clock_timestamp()-interval '1 second'
 WHERE document_id=current_setting('media_test.rejected_credential')::uuid;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE id uuid:=current_setting('media_test.rejected_credential')::uuid; x jsonb;
BEGIN
 x:=tnm_private.tutor_credential_cleanup_claim(id,false);
 PERFORM pg_temp.media_assert(jsonb_array_length(x)=1,'final certificate purge claimed');
 PERFORM tnm_private.tutor_credential_cleanup_complete(id,(x->0->>'lease')::uuid);
END $$;
RESET ROLE;
DO $$ BEGIN
 PERFORM pg_temp.media_assert(NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents WHERE id=current_setting('media_test.rejected_credential')::uuid),'credential row finalized via controlled role');
 PERFORM pg_temp.media_assert((SELECT checks='{}' AND NOT published FROM tnm_private.tutor_media_reviews WHERE asset_id=current_setting('media_test.rejected_credential')::uuid),'minimal rejected credential metadata');
 PERFORM set_config('media_test.replacement_target',(SELECT id::text FROM tnm_private.tutor_videos
  WHERE tutor_id=(current_setting('media_test.context')::jsonb->>'tutor')::uuid AND state='pending_upload' ORDER BY created_at,id LIMIT 1),true);
END $$;
SET LOCAL ROLE tnm_backend;
DO $$ DECLARE c jsonb:=current_setting('media_test.context')::jsonb; target uuid:=current_setting('media_test.replacement_target')::uuid; x jsonb; task jsonb; candidate uuid;
 meta jsonb:='{"fileName":"replacement.webm","mimeType":"video/webm","sizeBytes":1024}';
BEGIN
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 PERFORM pg_temp.media_confirm_video(target,gen_random_uuid(),jsonb_build_object('mimeType','video/mp4','sizeBytes',1024,'sha256',repeat('d',64),'durationSeconds',60));
 PERFORM set_config('tnm.actor_user_id',c->>'otherOwner',true);
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_command(''intent'',NULL,gen_random_uuid(),%L)',meta||jsonb_build_object('replacesVideoId',target)),'TC003');
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 x:=tnm_private.tutor_video_command('intent',NULL,gen_random_uuid(),meta||jsonb_build_object('replacesVideoId',target));
 candidate:=(x->'video'->>'id')::uuid;
 PERFORM pg_temp.media_assert(x->'video'->>'replacesVideoId'=target::text,'replacement owner binding');
 x:=pg_temp.media_confirm_video(candidate,gen_random_uuid(),jsonb_build_object('mimeType','video/webm','sizeBytes',1024,'sha256',repeat('e',64),'durationSeconds',45));
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_command(''access'',%L,NULL,''{}'')',target),'TC003');
 PERFORM set_config('tnm.actor_user_id',c->>'admin',true);
 PERFORM pg_temp.media_prioritize();
 task:=tnm_private.tutor_video_moderation_command('claim',NULL,gen_random_uuid(),'{}');
 PERFORM pg_temp.media_assert(task->'video'->>'id'=candidate::text,'replaced video is no longer queued');
 PERFORM tnm_private.tutor_video_moderation_command('viewed',(task->>'taskId')::uuid,NULL,jsonb_build_object('leaseToken',task->>'leaseToken'));
 PERFORM tnm_private.tutor_video_moderation_command('decide',(task->>'taskId')::uuid,gen_random_uuid(),jsonb_build_object('leaseToken',task->>'leaseToken','decision','approved','reason','Video content accepted by reviewer'));
 PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
 x:=tnm_private.tutor_video_publication(candidate,gen_random_uuid(),true);
 PERFORM pg_temp.media_assert(x->>'published'='true','approved video owner toggle');
 PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
 x:=tnm_private.tutor_video_command('learner_access',candidate,NULL,jsonb_build_object('tutorId',c->>'tutor'));
 PERFORM pg_temp.media_assert(x->>'sha256'=repeat('e',64),'learner video access hash binding');
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_command(''learner_access'',%L,NULL,%L)',candidate,jsonb_build_object('tutorId',c->>'otherTutor')),'TC003');
 PERFORM pg_temp.media_error(format('SELECT tnm_private.tutor_video_published(%L,NULL,''{"limit":51}'')',c->>'tutor'),'22023');
END $$;
RESET ROLE;
SELECT current_setting('media_test.assertions')::integer AS blind_review_assertions;
ROLLBACK;
