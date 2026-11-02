-- SQL/domain regression only. Synthetic rows and clock aging roll back; not Storage/Auth proof.
BEGIN;
CREATE FUNCTION pg_temp.avatar_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Avatar assertion failed: %',label; END IF; END $$;
CREATE FUNCTION pg_temp.avatar_denied(query text,expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
  BEGIN EXECUTE query; EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS actual=RETURNED_SQLSTATE; END;
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Expected SQLSTATE %, got %',expected,actual; END IF;
END $$;
DO $$
DECLARE ids jsonb:='{}'; role_name text; a uuid; u uuid;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['learner','tutor','admin','super_admin'] LOOP
    a:=gen_random_uuid();u:=gen_random_uuid();
    INSERT INTO auth.users(id,aud,role,email) VALUES(a,'authenticated','authenticated',a||'@avatar-regression.invalid');
    INSERT INTO public.users(id,auth_user_id,full_name,display_name,role) VALUES(u,a,'Synthetic Avatar','Synthetic Avatar',role_name);
    ids:=ids||jsonb_build_object(role_name,u);
  END LOOP;
  PERFORM set_config('avatar_test.users',ids::text,true);
END $$;
SET LOCAL ROLE tnm_backend;
DO $$
DECLARE c jsonb:=current_setting('avatar_test.users')::jsonb; result jsonb; other_intent uuid; first_id uuid; replacement uuid;
  intent_op uuid:=gen_random_uuid(); confirm_op uuid:=gen_random_uuid(); remove_op uuid:=gen_random_uuid();
  input jsonb:='{"fileName":"avatar.png","mimeType":"image/png","sizeBytes":128}';
  actual jsonb:=jsonb_build_object('mimeType','image/png','sizeBytes',128,'sha256',repeat('a',64)); role_name text;
BEGIN
  PERFORM pg_temp.avatar_assert(NOT has_table_privilege('tnm_backend','tnm_private.user_avatar_uploads','SELECT'),'no direct metadata reads');
  PERFORM pg_temp.avatar_assert(NOT has_table_privilege('authenticated','tnm_private.user_avatar_uploads','INSERT'),'no browser writes');
  PERFORM pg_temp.avatar_assert(NOT has_function_privilege('anon','tnm_private.user_avatar_read(uuid)','EXECUTE'),'no anonymous view');
  PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
  result:=tnm_private.user_avatar_command('intent',NULL,intent_op,input);first_id:=(result->'avatar'->>'id')::uuid;
  PERFORM pg_temp.avatar_assert(result->'avatar'->>'status'='pending_upload','pending intent');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_command('intent',NULL,intent_op,input)->'avatar'->>'id'=first_id::text,'intent retry stable');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''intent'',NULL,%L::uuid,%L::jsonb)',intent_op,input||'{"sizeBytes":129}'),'TC004');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''intent'',NULL,%L::uuid,%L::jsonb)',gen_random_uuid(),input||'{"mimeType":"image/webp"}'),'22023');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''intent'',NULL,%L::uuid,%L::jsonb)',gen_random_uuid(),input||'{"mimeType":"application/pdf"}'),'22023');
  result:=tnm_private.user_avatar_command('intent',NULL,gen_random_uuid(),input);other_intent:=(result->'avatar'->>'id')::uuid;
  PERFORM set_config('tnm.actor_user_id',c->>'tutor',true);
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''inspect'',%L::uuid,NULL,''{}'')',first_id),'TC003');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''confirm'',%L::uuid,%L::uuid,%L::jsonb)',first_id,gen_random_uuid(),actual),'TC003');
  PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''confirm'',%L::uuid,%L::uuid,%L::jsonb)',first_id,confirm_op,actual||'{"mimeType":"image/jpeg"}'),'22023');
  result:=tnm_private.user_avatar_command('confirm',first_id,confirm_op,actual);
  PERFORM pg_temp.avatar_assert(result->>'status'='active','first confirmed avatar');
  PERFORM pg_temp.avatar_assert(NOT(result ?| ARRAY['storageKey','sha256','fileName']),'public shape excludes private metadata');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_command('confirm',first_id,confirm_op,'{}')->>'status'='active','confirm replay');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''confirm'',%L::uuid,%L::uuid,%L::jsonb)',other_intent,gen_random_uuid(),actual),'TC004');
  FOREACH role_name IN ARRAY ARRAY['learner','tutor','admin'] LOOP
    PERFORM set_config('tnm.actor_user_id',c->>role_name,true);
    PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid)->'avatar'->>'id'=first_id::text,'authenticated cross-user view');
    IF role_name IN ('admin','super_admin') THEN
      PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''intent'',NULL,%L::uuid,%L::jsonb)',gen_random_uuid(),input),'TC002');
    END IF;
  END LOOP;
  PERFORM set_config('tnm.actor_user_id',c->>'super_admin',true);
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_read(%L::uuid)',c->>'learner'),'TC002');
  PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
  result:=tnm_private.user_avatar_command('intent',NULL,gen_random_uuid(),input);replacement:=(result->'avatar'->>'id')::uuid;
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid)->'avatar'->>'id'=first_id::text,'old image remains until new confirm');
  PERFORM tnm_private.user_avatar_command('confirm',replacement,gen_random_uuid(),actual);
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid)->'avatar'->>'id'=replacement::text,'replacement atomic');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_cleanup_claim((c->>'learner')::uuid)='[]'::jsonb,'old grant prevents early purge');
  result:=tnm_private.user_avatar_command('remove',NULL,remove_op,'{}');
  PERFORM pg_temp.avatar_assert(result->>'status'='deletion_requested','remove queues physical deletion');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid) IS NULL,'no new access after removal');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_command('remove',NULL,remove_op,'{}')=result,'delete retry current state');
  result:=tnm_private.user_avatar_command('intent',NULL,gen_random_uuid(),input);
  PERFORM tnm_private.user_avatar_command('confirm',(result->'avatar'->>'id')::uuid,gen_random_uuid(),actual);
  PERFORM tnm_private.user_avatar_command('remove',NULL,remove_op,'{}');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid)->'avatar'->>'id'=result->'avatar'->>'id','old DELETE cannot remove a later avatar');
  PERFORM set_config('avatar_test.result',jsonb_build_object('old',first_id,'new',result->'avatar'->>'id','intentOp',intent_op,'removeOp',remove_op)::text,true);
END $$;
RESET ROLE;
-- No real Storage grant is minted by this SQL-only fixture.
UPDATE tnm_private.user_avatar_uploads SET ready_after='2000-01-01' WHERE state='deletion_requested'
  AND user_id=(current_setting('avatar_test.users')::jsonb->>'learner')::uuid;
SET LOCAL ROLE tnm_backend;
DO $$
DECLARE c jsonb:=current_setting('avatar_test.users')::jsonb;r jsonb:=current_setting('avatar_test.result')::jsonb;claims jsonb;item jsonb;
BEGIN
  PERFORM set_config('tnm.actor_user_id',c->>'learner',true);
  claims:=tnm_private.user_avatar_cleanup_claim((c->>'learner')::uuid);
  PERFORM pg_temp.avatar_assert(jsonb_array_length(claims)>0 AND jsonb_array_length(claims)<=10,'bounded claim');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_cleanup_claim((c->>'learner')::uuid)='[]'::jsonb,'no concurrent lease duplicate');
  FOR item IN SELECT value FROM jsonb_array_elements(claims) LOOP
    PERFORM pg_temp.avatar_assert(item->>'id'<>r->>'new','never purge active image');
    PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_cleanup_complete(%L::uuid,%L::uuid)',item->>'id',gen_random_uuid()),'TC004');
    PERFORM tnm_private.user_avatar_cleanup_complete((item->>'id')::uuid,(item->>'lease')::uuid);
  END LOOP;
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_command('remove',NULL,(r->>'removeOp')::uuid,'{}')->>'status'='deleted','completed receipt survives purge');
  PERFORM pg_temp.avatar_denied(format('SELECT tnm_private.user_avatar_command(''intent'',NULL,%L::uuid,%L::jsonb)',r->>'intentOp','{"fileName":"avatar.png","mimeType":"image/png","sizeBytes":128}'),'TC004');
  PERFORM pg_temp.avatar_assert(tnm_private.user_avatar_read((c->>'learner')::uuid)->'avatar'->>'id'=r->>'new','active replacement preserved after old purges');
END $$;
RESET ROLE;
SELECT 'avatar SQL ownership/state/idempotency/generation/lease regression passed; not Storage/Auth proof' AS result;
ROLLBACK;
