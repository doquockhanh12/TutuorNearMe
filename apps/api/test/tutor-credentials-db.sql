-- Run only against an explicitly authorized Staging DB, after the credential migration.
-- PostgreSQL/RPC regression only: no Storage HTTP, byte decoding, Auth login or concurrent-session claims.
-- Every synthetic Auth/user/admin/profile/document/audit/lease row is rolled back.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='5s';

DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); adm uuid:=gen_random_uuid();
  u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid();
  t uuid:=gen_random_uuid(); other_t uuid:=gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  VALUES(a,'authenticated','authenticated',a::text||'@credential-test.invalid','{"provider":"email","providers":["email"]}','{}',now(),now()),
    (b,'authenticated','authenticated',b::text||'@credential-test.invalid','{"provider":"email","providers":["email"]}','{}',now(),now()),
    (adm,'authenticated','authenticated',adm::text||'@credential-test.invalid','{"provider":"email","providers":["email"]}','{}',now(),now());
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role)
  VALUES(u,a,'Synthetic credential owner','Synthetic credential owner','tutor'),
    (v,b,'Synthetic other owner','Synthetic other owner','tutor'),
    (admin_id,adm,'Synthetic professional reviewer','Synthetic reviewer','admin');
  INSERT INTO public.tutor_profiles(id,user_id) VALUES(t,u),(other_t,v);
  PERFORM set_config('credential_test.context',jsonb_build_object('owner',u,'other',v,'admin',admin_id,'tutor',t)::text,true);
END $$;

-- These helpers are temporary and execute with the caller's privileges.
CREATE FUNCTION pg_temp.credential_assert(p_ok boolean,p_message text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Credential assertion: %',p_message; END IF; END $$;
CREATE FUNCTION pg_temp.credential_expect_error(p_sql text,p_state text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE; END;
  IF actual IS DISTINCT FROM p_state THEN RAISE EXCEPTION 'Credential SQLSTATE expected %, got %',p_state,coalesce(actual,'success'); END IF;
END $$;

GRANT EXECUTE ON FUNCTION pg_temp.credential_assert(boolean,text),pg_temp.credential_expect_error(text,text) TO tnm_backend;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO tnm_backend',
    (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;

SET LOCAL ROLE tnm_backend;
DO $$
DECLARE c jsonb:=current_setting('credential_test.context')::jsonb;
  payload jsonb:='{"documentType":"degree","fileName":"synthetic.pdf","mimeType":"application/pdf","sizeBytes":128}';
  actual jsonb:=jsonb_build_object('mimeType','application/pdf','sizeBytes',128,'sha256',repeat('a',64));
  op uuid:=gen_random_uuid(); confirm_op uuid:=gen_random_uuid(); id uuid; again jsonb; result jsonb;
  old_id uuid; replacement uuid; lease_id uuid; cleanup_ids jsonb:='[]'; n integer; pending_replacement uuid;
BEGIN
  PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
  PERFORM pg_temp.credential_assert(NOT has_table_privilege(current_user,'public.tutor_verification_documents','SELECT'), 'runtime has no direct credential SELECT');
  PERFORM pg_temp.credential_assert(NOT has_table_privilege(current_user,'public.tutor_verification_documents','INSERT'), 'runtime has no direct credential INSERT');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('anon','tnm_private.tutor_credential_command(text,uuid,uuid,jsonb)','EXECUTE'), 'anon cannot execute workflow');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('authenticated','tnm_private.tutor_credential_command(text,uuid,uuid,jsonb)','EXECUTE'), 'authenticated cannot execute workflow');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('tnm_backend','tnm_private.tutor_credential_delete_row(uuid)','EXECUTE'),'runtime cannot call DELETE helper directly');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('anon','tnm_private.tutor_credential_delete_row(uuid)','EXECUTE'),'anon cannot call DELETE helper directly');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('authenticated','tnm_private.tutor_credential_delete_row(uuid)','EXECUTE'),'authenticated cannot call DELETE helper directly');
  PERFORM pg_temp.credential_assert(NOT has_function_privilege('service_role','tnm_private.tutor_credential_delete_row(uuid)','EXECUTE'),'service role cannot call DELETE helper directly');
  result:=tnm_private.tutor_credential_command('intent',NULL,op,payload);
  id:=(result->'document'->>'id')::uuid;
  PERFORM pg_temp.credential_assert(result->'document'->>'status'='pending_upload','intent lifecycle');
  again:=tnm_private.tutor_credential_command('intent',NULL,op,payload);
  PERFORM pg_temp.credential_assert(again->'document'->>'id'=id::text,'intent operation replay stable ID');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''intent'',NULL,%L::uuid,%L::jsonb)',op,payload||'{"fileName":"changed.pdf"}'),'TC004');
  PERFORM pg_temp.credential_expect_error('SELECT tnm_private.tutor_credential_list(''{}''::jsonb)','22023');
  PERFORM pg_temp.credential_expect_error('SELECT tnm_private.tutor_credential_list(''{"limit":null,"page":1,"order":"desc"}''::jsonb)','22023');
  PERFORM set_config('tnm.actor_user_id',c->>'other',true);
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''inspect'',%L::uuid,NULL,''{}'')',id),'TC003');
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_list('{"page":1,"limit":20,"order":"desc"}')='[]'::jsonb,'other owner sees no documents');
  PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,''{}'')',id,confirm_op),'22023');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,%L::jsonb)',id,confirm_op,actual||'{"sizeBytes":129}'),'22023');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,%L::jsonb)',id,confirm_op,actual||'{"mimeType":"image/png"}'),'22023');
  result:=tnm_private.tutor_credential_command('confirm',id,confirm_op,actual);
  PERFORM pg_temp.credential_assert(result->>'status'='pending_review' AND result->>'reviewStatus'='pending','confirm public review projection');
  PERFORM pg_temp.credential_assert(NOT(result ?| ARRAY['storageKey','storage_key','sha256','reviewed_by']),'public response privacy');
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('confirm',id,confirm_op,'{}')=result,'confirm operation replay');
  PERFORM tnm_private.tutor_credential_command('remove',id,gen_random_uuid(),'{}');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,''{}'')',id,gen_random_uuid()),'TC004');
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('confirm',id,confirm_op,'{}')->>'status'='deletion_requested','prior confirm replay reports current removal');

  result:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),payload);
  old_id:=(result->'document'->>'id')::uuid;
  PERFORM tnm_private.tutor_credential_command('confirm',old_id,gen_random_uuid(),actual);
  result:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),payload||jsonb_build_object('replacesDocumentId',old_id));
  replacement:=(result->'document'->>'id')::uuid;
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('inspect',old_id,NULL,'{}')->'document'->>'status'='pending_review','old retained until replacement confirms');
  PERFORM tnm_private.tutor_credential_command('confirm',replacement,gen_random_uuid(),actual);
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('inspect',old_id,NULL,'{}')->'document'->>'status'='deletion_requested','replacement atomically queues controlled purge of old');
  result:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),payload||jsonb_build_object('replacesDocumentId',replacement));
  pending_replacement:=(result->'document'->>'id')::uuid;

  FOR n IN 1..21 LOOP
    result:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),payload);
    cleanup_ids:=cleanup_ids||jsonb_build_array(result->'document'->>'id');
  END LOOP;
  PERFORM set_config('credential_test.results',jsonb_build_object('confirmed',id,'verified',replacement,'pendingReplacement',pending_replacement,'cleanupIds',cleanup_ids)::text,true);
END $$;
RESET ROLE;

-- Privileged fixture preparation simulates a professional Admin review, never KYC verification.
DO $$
DECLARE c jsonb:=current_setting('credential_test.context')::jsonb;
  r jsonb:=current_setting('credential_test.results')::jsonb; verified uuid:=(r->>'verified')::uuid;
BEGIN
  PERFORM pg_temp.credential_assert((SELECT sha256=repeat('a',64) AND mime_type='application/pdf' AND size_bytes=128
    FROM public.tutor_verification_documents WHERE id=(r->>'confirmed')::uuid),'trusted server metadata persisted exactly');
  PERFORM pg_temp.credential_expect_error(format('UPDATE public.tutor_verification_documents SET reviewed_by=%L::uuid WHERE id=%L::uuid',c->>'owner',verified),'P0001');
  UPDATE public.tutor_verification_documents SET status='verified',reviewed_by=(c->>'admin')::uuid,
    reviewed_at=clock_timestamp(),verified_at=clock_timestamp(),verification_method='synthetic_admin_fixture' WHERE id=verified;
  PERFORM pg_temp.credential_expect_error(format('UPDATE public.tutor_verification_documents SET issuer=''changed'' WHERE id=%L::uuid',verified),'P0001');
  PERFORM pg_temp.credential_expect_error(format('DELETE FROM public.tutor_verification_documents WHERE id=%L::uuid',verified),'P0001');
  UPDATE tnm_private.tutor_credential_uploads SET upload_expires_at='2000-01-01',created_at='2000-01-01'
    WHERE id IN (SELECT value::uuid FROM jsonb_array_elements_text(r->'cleanupIds'));
  -- Make confirmed rows old too: eligibility must still exclude every public document.
  UPDATE tnm_private.tutor_credential_uploads SET upload_expires_at='1999-01-01'
    WHERE id IN ((r->>'confirmed')::uuid,verified);
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_uploads u
    WHERE u.upload_expires_at<='2000-01-01' AND u.state IN ('pending_upload','removed','purging')
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(r->'cleanupIds') j(value) WHERE j.value=u.id::text)
      AND NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents d WHERE d.id=u.id OR d.storage_key=u.storage_key)),
    'fixture cleanup batch will not claim any pre-existing row');
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM public.users WHERE id IN ((c->>'owner')::uuid,(c->>'other')::uuid,(c->>'admin')::uuid)
    AND identity_verification_status<>'unverified'),'fixtures preserve default unverified identity');
END $$;

SET LOCAL ROLE tnm_backend;
DO $$
DECLARE c jsonb:=current_setting('credential_test.context')::jsonb;
  r jsonb:=current_setting('credential_test.results')::jsonb; verified uuid:=(r->>'verified')::uuid;
  claimed jsonb; item jsonb;
BEGIN
  PERFORM set_config('tnm.actor_user_id',c->>'owner',true);
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('remove',verified,gen_random_uuid(),'{}')->>'status'='deletion_requested','verified owner delete accepted');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''intent'',NULL,%L::uuid,%L::jsonb)',gen_random_uuid(),
    jsonb_build_object('documentType','degree','fileName','synthetic.pdf','mimeType','application/pdf','sizeBytes',128,'replacesDocumentId',verified)),'TC004');
  claimed:=tnm_private.tutor_credential_cleanup_claim(NULL,true);
  PERFORM pg_temp.credential_assert(jsonb_array_length(claimed)=10,'bounded cleanup claims exactly ten orphan fixtures');
  FOR item IN SELECT value FROM jsonb_array_elements(claimed) LOOP
    PERFORM pg_temp.credential_assert((r->'cleanupIds') ? (item->>'id'),'cleanup excludes all confirmed/verified and pre-existing rows');
    PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,''{}'')',item->>'id',gen_random_uuid()),'TC004');
    PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_cleanup_complete(%L::uuid,%L::uuid)',item->>'id',gen_random_uuid()),'TC004');
    PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('inspect',(item->>'id')::uuid,NULL,'{}')->'document'->>'status'='purging','wrong cleanup lease cannot acknowledge');
    PERFORM tnm_private.tutor_credential_cleanup_complete((item->>'id')::uuid,(item->>'lease')::uuid);
    PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''inspect'',%L::uuid,NULL,''{}'')',item->>'id'),'TC003');
    PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('remove',(item->>'id')::uuid,gen_random_uuid(),'{}')->>'status'='deleted','matching lease physically removes metadata and retains minimal receipt');
  END LOOP;
END $$;
RESET ROLE;

-- Only synthetic jobs are aged; real Storage cannot be proved by this rollback-only SQL suite.
DO $$
DECLARE r jsonb:=current_setting('credential_test.results')::jsonb; verified uuid:=(r->>'verified')::uuid;
BEGIN
  PERFORM pg_temp.credential_assert(EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=(r->>'pendingReplacement')::uuid),
    'delete also closes outstanding replacement grants');
  PERFORM set_config('credential_test.intent_operation',(SELECT operation_id::text FROM tnm_private.tutor_credential_operations WHERE document_id=verified AND action='intent'),true);
  PERFORM set_config('credential_test.remove_operation',(SELECT operation_id::text FROM tnm_private.tutor_credential_operations WHERE document_id=verified AND action='remove' ORDER BY created_at LIMIT 1),true);
  PERFORM pg_temp.credential_expect_error(format('UPDATE public.tutor_verification_documents SET status=''rejected'' WHERE id=%L::uuid',verified),'TC004');
  PERFORM set_config('tnm.credential_delete_bypass','true',true);
  PERFORM pg_temp.credential_expect_error(format('DELETE FROM public.tutor_verification_documents WHERE id=%L::uuid',verified),'P0001');
  PERFORM pg_temp.credential_assert(NOT pg_has_role('tnm_backend','tnm_credential_finalizer','MEMBER'),'runtime cannot assume finalizer');
  PERFORM pg_temp.credential_assert(NOT has_table_privilege('tnm_credential_finalizer','public.tutor_verification_documents','UPDATE'),'finalizer cannot update reviews');
  UPDATE tnm_private.tutor_credential_deletions SET ready_after='2000-01-01' WHERE document_id=verified;
END $$;
SET LOCAL ROLE tnm_backend;
DO $$
DECLARE r jsonb:=current_setting('credential_test.results')::jsonb; verified uuid:=(r->>'verified')::uuid; item jsonb;
BEGIN
  PERFORM set_config('tnm.actor_user_id',current_setting('credential_test.context')::jsonb->>'owner',true);
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_delete_row(%L::uuid)',verified),'42501');
  item:=tnm_private.tutor_credential_cleanup_claim(verified,false)->0;
  PERFORM pg_temp.credential_assert(item->>'id'=verified::text,'targeted claim owns verified deletion only');
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_cleanup_claim(verified,false)='[]'::jsonb,'live lease cannot be claimed twice');
  PERFORM tnm_private.tutor_credential_cleanup_failed(verified,(item->>'lease')::uuid);
  PERFORM pg_temp.credential_assert((tnm_private.tutor_credential_command('remove',verified,current_setting('credential_test.remove_operation')::uuid,'{}')->>'retryRequired')::boolean,'failure is persisted for safe retry');
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_cleanup_claim(verified,false)='[]'::jsonb,'retry backoff is respected');
END $$;
RESET ROLE;
UPDATE tnm_private.tutor_credential_deletions SET lease_until='2000-01-01' WHERE document_id=(current_setting('credential_test.results')::jsonb->>'verified')::uuid;
SET LOCAL ROLE tnm_backend;
DO $$
DECLARE r jsonb:=current_setting('credential_test.results')::jsonb; verified uuid:=(r->>'verified')::uuid; item jsonb; new_doc jsonb;
  payload jsonb:='{"documentType":"degree","fileName":"synthetic.pdf","mimeType":"application/pdf","sizeBytes":128}';
BEGIN
  item:=tnm_private.tutor_credential_cleanup_claim(verified,false)->0;
  PERFORM tnm_private.tutor_credential_cleanup_complete(verified,(item->>'lease')::uuid);
  PERFORM pg_temp.credential_assert(tnm_private.tutor_credential_command('remove',verified,current_setting('credential_test.remove_operation')::uuid,'{}')->>'status'='deleted','same operation reports physical DB completion');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''intent'',NULL,%L::uuid,%L::jsonb)',current_setting('credential_test.intent_operation'),payload),'TC004');
  PERFORM pg_temp.credential_expect_error(format('SELECT tnm_private.tutor_credential_command(''confirm'',%L::uuid,%L::uuid,''{}'')',r->>'pendingReplacement',gen_random_uuid()),'TC004');
  new_doc:=tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),payload);
  PERFORM pg_temp.credential_assert(new_doc->'document'->>'id'<>verified::text,'reupload creates a new ID');
  new_doc:=tnm_private.tutor_credential_command('confirm',(new_doc->'document'->>'id')::uuid,gen_random_uuid(),jsonb_build_object('mimeType','application/pdf','sizeBytes',128,'sha256',repeat('a',64)));
  PERFORM pg_temp.credential_assert(new_doc->>'status'='pending_review' AND new_doc->>'reviewStatus'='pending','same-file reupload does not inherit verification');
END $$;
RESET ROLE;
DO $$
DECLARE verified uuid:=(current_setting('credential_test.results')::jsonb->>'verified')::uuid;
BEGIN
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM public.tutor_verification_documents WHERE id=verified),'business document physically deleted');
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_uploads WHERE id=verified OR replaces_document_id=verified),'upload metadata and replacement references removed');
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_removals WHERE document_id=verified),'removal FK cleared');
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_deletions WHERE document_id=verified),'coordination row removed after completion');
  PERFORM pg_temp.credential_assert(NOT EXISTS(SELECT 1 FROM tnm_private.tutor_credential_operations WHERE document_id=verified AND payload<>'{}'::jsonb),'only minimal operation receipts survive');
END $$;

SELECT 'credential DB rollback regression assertions passed; not a concurrency or Storage HTTP test' AS result;
ROLLBACK;
