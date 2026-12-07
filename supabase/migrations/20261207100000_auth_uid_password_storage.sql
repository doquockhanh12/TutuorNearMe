BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE tnm_private.account_auth_state IN SHARE ROW EXCLUSIVE MODE;

-- Do not pick a password for legacy UIDs with different records.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
   WHERE u.role IN ('learner','tutor') GROUP BY u.auth_user_id HAVING count(DISTINCT s.password_record)>1) THEN
   RAISE EXCEPTION 'AUTH_UID_LEGACY_PASSWORD_CLEANUP_REQUIRED' USING ERRCODE='55000';
 END IF;
END $$;

CREATE TABLE tnm_private.auth_uid_passwords (
 auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
 password_record text NOT NULL CHECK (
   password_record ~ '^\$tnm\$scrypt\$v1\$n=131072,r=8,p=1\$[A-Za-z0-9_-]{43}\$[A-Za-z0-9_-]{86}$'
   OR password_record ~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$'),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.auth_uid_passwords ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.auth_uid_passwords FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.auth_uid_passwords FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record)
 SELECT u.auth_user_id,min(s.password_record) FROM public.users u
 JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 WHERE u.role IN ('learner','tutor') AND s.password_record IS NOT NULL GROUP BY u.auth_user_id;

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_uid_password(p_uid uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('record',(SELECT p.password_record FROM tnm_private.auth_uid_passwords p WHERE p.auth_user_id=p_uid),
   'conflicted',false)
$$;

CREATE FUNCTION tnm_private.auth_v5_password_for_account(p_account uuid) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN u.role IN ('learner','tutor') THEN p.password_record ELSE s.password_record END
 FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 LEFT JOIN tnm_private.auth_uid_passwords p ON p.auth_user_id=u.auth_user_id WHERE u.id=p_account
$$;

CREATE FUNCTION tnm_private.auth_v5_store_uid_password(p_account uuid,p_record text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE uid uuid;
BEGIN
 SELECT auth_user_id INTO uid FROM public.users WHERE id=p_account AND role IN ('learner','tutor');
 IF NOT FOUND THEN RETURN; END IF;
 INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES(uid,p_record)
 ON CONFLICT(auth_user_id) DO UPDATE SET password_record=EXCLUDED.password_record,updated_at=clock_timestamp();
 UPDATE tnm_private.account_auth_state s SET credential_revision=s.credential_revision+1,
   session_epoch=s.session_epoch+1,updated_at=clock_timestamp()
 FROM public.users u WHERE u.auth_user_id=uid AND u.role IN ('learner','tutor') AND u.id<>p_account AND s.account_id=u.id;
 UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp()
 FROM tnm_private.account_session_contexts c,public.users u
 WHERE u.auth_user_id=uid AND u.role IN ('learner','tutor') AND u.id<>p_account AND c.account_id=u.id
   AND b.session_id=c.session_id AND b.revoked_at IS NULL;
END $$;

CREATE FUNCTION tnm_private.auth_v5_primary_password_grants(p_method text,p_identifier text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.auth_user_id,u.role::text,tnm_private.auth_v5_password_for_account(u.id),s.credential_revision::text,g.id,g.revision::text
 FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.method=p_method
   AND tnm_private.auth_v5_method_can_authenticate(u.id,g.id,g.enabled)
 WHERE u.status='active' AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
 AND ((p_method='email_password' AND a.email_confirmed_at IS NOT NULL AND lower(a.email)=lower(p_identifier)
   AND g.primary_fingerprint=encode(sha256(convert_to(lower(a.email),'UTF8')),'hex'))
 OR(p_method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND ltrim(a.phone,'+')=ltrim(p_identifier,'+')
   AND g.primary_fingerprint=encode(sha256(convert_to('+'||ltrim(a.phone,'+'),'UTF8')),'hex')))
$$;

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_password_candidates(p_method text,p_identifier text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT * FROM tnm_private.auth_v5_primary_password_grants(p_method,p_identifier) c
 WHERE c.password_record IS NOT NULL ORDER BY c.account_id LIMIT 2
$$;

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_recovery_target(p_kind text,p_identifier text,p_role text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,credential_revision text,method text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.account_id,c.auth_user_id,c.credential_revision,p_kind||'_password'
 FROM tnm_private.auth_v5_primary_password_grants(p_kind||'_password',p_identifier) c
 WHERE c.role=p_role AND (c.role IN ('learner','tutor') OR c.password_record IS NOT NULL) LIMIT 1
$$;

DO $migration$
DECLARE definition text; anchor text; signature regprocedure;
BEGIN
 FOREACH signature IN ARRAY ARRAY[
   'tnm_private.auth_v5_session_lookup(uuid)'::regprocedure,
   'tnm_private.auth_v5_oauth_candidates(uuid,uuid,text)'::regprocedure,
   'tnm_private.auth_v5_grant_eligible(uuid,boolean)'::regprocedure,
   'tnm_private.auth_v5_account_candidate(uuid,uuid)'::regprocedure,
   'tnm_private.auth_v5_grant_unlink(uuid,text,uuid,text)'::regprocedure,
   'tnm_private.auth_v5_session_password(uuid)'::regprocedure,
   'tnm_private.auth_v5_switch_candidate(uuid,uuid)'::regprocedure
 ] LOOP
   definition:=pg_get_functiondef(signature);
   IF strpos(definition,'s.password_record')=0 THEN RAISE EXCEPTION 'Unexpected password reader in %',signature; END IF;
   EXECUTE replace(definition,'s.password_record','tnm_private.auth_v5_password_for_account(s.account_id)');
 END LOOP;

 -- Older clients can still supply a rehash hint during an account switch.
 -- Only explicit UID password mutations write customer credentials.
 definition:=pg_get_functiondef('tnm_private.auth_v5_session_open(uuid,uuid,bigint,bigint,uuid,uuid,text,text)'::regprocedure);
 anchor:='IF p_replacement_hash IS NOT NULL THEN';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected legacy rehash writer'; END IF;
 EXECUTE replace(definition,anchor,$new$IF p_replacement_hash IS NOT NULL AND u.role NOT IN ('learner','tutor') THEN$new$);

 definition:=pg_get_functiondef('tnm_private.auth_v5_provision(uuid,text,text,uuid,text,uuid,uuid)'::regprocedure);
 anchor:='INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES(u.id,p_password);';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected provision password writer'; END IF;
 EXECUTE replace(definition,anchor,$new$IF p_source IS NULL AND p_password IS NOT NULL THEN
   INSERT INTO tnm_private.auth_uid_passwords(auth_user_id,password_record) VALUES(p_uid,p_password);
 END IF;
 INSERT INTO tnm_private.account_auth_state(account_id) VALUES(u.id);$new$);

 FOREACH signature IN ARRAY ARRAY[
   'tnm_private.auth_v5_password_change(uuid,uuid,bigint,text,uuid,text)'::regprocedure,
   'tnm_private.auth_v5_password_reset(uuid,uuid,bigint,text,uuid,text,text,text)'::regprocedure
 ] LOOP
   definition:=pg_get_functiondef(signature);
   anchor:='PERFORM tnm_private.auth_v5_share_password(p_account,p_record);';
   IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected rotation writer in %',signature; END IF;
   definition:=replace(definition,anchor,'PERFORM tnm_private.auth_v5_store_uid_password(p_account,p_record);');
   definition:=replace(definition,'SET password_record=p_record,',
     $new$SET password_record=CASE WHEN EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_account AND u.role IN ('learner','tutor')) THEN NULL ELSE p_record END,$new$);
   definition:=replace(definition,
     'tnm_private.auth_v5_password_candidates(p_method,p_identifier) WHERE account_id=p_account AND auth_user_id=p_uid',
     $new$tnm_private.auth_v5_primary_password_grants(p_method,p_identifier) WHERE account_id=p_account AND auth_user_id=p_uid
       AND (role IN ('learner','tutor') OR password_record IS NOT NULL)$new$);
   EXECUTE definition;
 END LOOP;

 definition:=pg_get_functiondef('tnm_private.auth_v5_grant_link(uuid,text,uuid,text,uuid,text)'::regprocedure);
 anchor:='IF s.password_record IS NULL THEN';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected credential enrollment writer'; END IF;
 definition:=replace(definition,anchor,'IF tnm_private.auth_v5_password_for_account(l.account_id) IS NULL THEN');
 definition:=replace(definition,'SET password_record=p_password,credential_revision',
   $new$SET password_record=CASE WHEN l.role IN ('learner','tutor') THEN NULL ELSE p_password END,credential_revision$new$);
 anchor:=$old$WHERE account_id=l.account_id;
  END IF;
 ELSIF$old$;
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected credential enrollment boundary'; END IF;
 EXECUTE replace(definition,anchor,$new$WHERE account_id=l.account_id;
   PERFORM tnm_private.auth_v5_store_uid_password(l.account_id,p_password);
  END IF;
 ELSIF$new$);
END $migration$;

DROP FUNCTION tnm_private.auth_v5_share_password(uuid,text);

-- Preserve session revisions while relocating an unchanged credential.
ALTER TABLE tnm_private.account_auth_state DISABLE TRIGGER auth_v5_security_state;
UPDATE tnm_private.account_auth_state s SET password_record=NULL FROM public.users u
 WHERE u.id=s.account_id AND u.role IN ('learner','tutor') AND s.password_record IS NOT NULL;
ALTER TABLE tnm_private.account_auth_state ENABLE TRIGGER auth_v5_security_state;

CREATE FUNCTION tnm_private.auth_v5_uid_password_storage_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.password_record IS NOT NULL AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=NEW.account_id AND u.role IN ('learner','tutor')) THEN
   RAISE EXCEPTION 'AUTH_UID_PASSWORD_MUST_USE_UID_STORAGE' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_uid_password_storage BEFORE INSERT OR UPDATE OF password_record ON tnm_private.account_auth_state
 FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_uid_password_storage_guard();

REVOKE ALL ON FUNCTION tnm_private.auth_v5_password_for_account(uuid),tnm_private.auth_v5_store_uid_password(uuid,text),
 tnm_private.auth_v5_primary_password_grants(text,text),tnm_private.auth_v5_uid_password_storage_guard()
 FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
COMMIT;
