-- AUTH V5 foundation. Apply only with the coordinated V5 server/client cutover.
-- Existing business account IDs, ownership FKs, ledger and evidence are preserved.
-- Latest approved policy: app-managed passwords and revocation per role account.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE tnm_private.account_auth_state (
  account_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  password_record text,
  credential_revision bigint NOT NULL DEFAULT 1 CHECK (credential_revision > 0),
  session_epoch bigint NOT NULL DEFAULT 0 CHECK (session_epoch >= 0),
  legacy_phone_exempt boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (password_record IS NULL OR
    password_record ~ '^\$tnm\$scrypt\$v1\$n=131072,r=8,p=1\$[A-Za-z0-9_-]{43}\$[A-Za-z0-9_-]{86}$' OR
    password_record ~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$')
);
CREATE TABLE tnm_private.account_login_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('email_password','phone_password','google','facebook')),
  provider_identity_id uuid REFERENCES auth.identities(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT true,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE NULLS NOT DISTINCT(account_id,method,provider_identity_id), UNIQUE(account_id,id),
  CHECK ((method IN ('google','facebook')) = (provider_identity_id IS NOT NULL))
);
CREATE TABLE tnm_private.account_secondary_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('email','phone')),
  value text NOT NULL CHECK (length(value) BETWEEN 1 AND 254),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(account_id,kind,value)
);
CREATE TABLE tnm_private.account_auth_operations (
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('logout_all','password_change','password_reset','grant_change')),
  source_session_id uuid,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(account_id,operation_id)
);

ALTER TABLE public.app_session_bindings ADD COLUMN session_kind text NOT NULL DEFAULT 'supabase_identity'
  CHECK (session_kind IN ('supabase_identity','account'));
CREATE TABLE tnm_private.account_session_contexts (
  session_id uuid PRIMARY KEY REFERENCES public.app_session_bindings(session_id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  grant_id uuid NOT NULL,
  context_id uuid NOT NULL UNIQUE,
  credential_revision bigint NOT NULL CHECK (credential_revision > 0),
  grant_revision bigint NOT NULL CHECK (grant_revision > 0),
  session_epoch bigint NOT NULL CHECK (session_epoch >= 0),
  expires_at timestamptz NOT NULL,
  refresh_hash text NOT NULL UNIQUE CHECK (refresh_hash ~ '^[a-f0-9]{64}$'),
  refresh_revision bigint NOT NULL DEFAULT 0 CHECK (refresh_revision >= 0),
  FOREIGN KEY(account_id,grant_id) REFERENCES tnm_private.account_login_grants(account_id,id) ON DELETE RESTRICT
);
CREATE INDEX account_session_contexts_account_idx ON tnm_private.account_session_contexts(account_id,session_id);
CREATE INDEX account_session_contexts_expiry_idx ON tnm_private.account_session_contexts(expires_at);
CREATE TABLE tnm_private.account_refresh_receipts (
  session_id uuid NOT NULL REFERENCES tnm_private.account_session_contexts(session_id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  used_refresh_hash text NOT NULL CHECK (used_refresh_hash ~ '^[a-f0-9]{64}$'),
  next_refresh_hash text NOT NULL CHECK (next_refresh_hash ~ '^[a-f0-9]{64}$'),
  refresh_revision bigint NOT NULL CHECK(refresh_revision>0),
  result_ciphertext text NOT NULL CHECK (length(result_ciphertext) BETWEEN 60 AND 16384),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(session_id,operation_id), UNIQUE(session_id,used_refresh_hash)
);

-- The initial import never copies a password or grant to a second role.
-- Hashes remain private; cleartext passwords and Auth tokens are never persisted here.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id
    WHERE coalesce(a.encrypted_password,'')<>'' AND
      a.encrypted_password !~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$') THEN
    RAISE EXCEPTION 'AUTH_V5_UNSUPPORTED_LEGACY_PASSWORD' USING ERRCODE='55000';
  END IF;
END $$;
INSERT INTO tnm_private.account_auth_state(account_id,password_record,legacy_phone_exempt)
SELECT u.id,nullif(a.encrypted_password,''),true FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id;
INSERT INTO tnm_private.account_login_grants(account_id,method)
SELECT u.id,'email_password' FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id
WHERE a.email IS NOT NULL AND a.email_confirmed_at IS NOT NULL AND coalesce(a.encrypted_password,'')<>'';

-- Account rows are role owners, not primary-credential authorities. Auth owns primary uniqueness.
ALTER TABLE public.users DROP CONSTRAINT users_auth_user_id_key;
DROP INDEX public.users_email_ci_uq;
DROP INDEX public.users_phone_uq;
ALTER TABLE public.users ADD CONSTRAINT users_auth_uid_role_key UNIQUE(auth_user_id,role);
CREATE OR REPLACE FUNCTION tnm_private.auth_v5_account_owner_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
    OR NEW.role IS DISTINCT FROM OLD.role) THEN
    RAISE EXCEPTION 'AUTH_ACCOUNT_OWNER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF NEW.auth_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.auth_user_id::text,5));
    IF EXISTS(SELECT 1 FROM public.users u WHERE u.auth_user_id=NEW.auth_user_id AND u.id<>NEW.id
      AND (NEW.role NOT IN ('learner','tutor') OR u.role NOT IN ('learner','tutor'))) THEN
      RAISE EXCEPTION 'AUTH_PRIVILEGED_IDENTITY_EXCLUSIVE' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_account_owner BEFORE INSERT OR UPDATE OF id,auth_user_id,role ON public.users
  FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_account_owner_guard();

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_grant_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE owner_uid uuid;
BEGIN
  SELECT auth_user_id INTO owner_uid FROM public.users WHERE id=NEW.account_id;
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'AUTH_ACCOUNT_INVALID' USING ERRCODE='23514'; END IF;
  IF NEW.provider_identity_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.identities i
    WHERE i.id=NEW.provider_identity_id AND i.user_id=owner_uid AND i.provider=NEW.method) THEN
    RAISE EXCEPTION 'AUTH_PROVIDER_IDENTITY_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.account_id<>OLD.account_id OR NEW.method<>OLD.method
    OR NEW.revision<=OLD.revision OR NEW.created_at<>OLD.created_at) THEN
    RAISE EXCEPTION 'AUTH_GRANT_REVISION_INVALID' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_grant_integrity BEFORE INSERT OR UPDATE ON tnm_private.account_login_grants
  FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_grant_guard();

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_session_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME='app_session_bindings' THEN
    IF NEW.session_kind IS DISTINCT FROM OLD.session_kind THEN
      RAISE EXCEPTION 'AUTH_SESSION_KIND_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  ELSIF TG_OP='UPDATE' THEN
    IF NEW.session_id<>OLD.session_id OR NEW.account_id<>OLD.account_id OR NEW.grant_id<>OLD.grant_id
      OR NEW.context_id<>OLD.context_id OR NEW.credential_revision<>OLD.credential_revision
      OR NEW.grant_revision<>OLD.grant_revision OR NEW.session_epoch<>OLD.session_epoch
      OR NEW.expires_at<>OLD.expires_at OR NEW.refresh_revision<>OLD.refresh_revision+1 THEN
      RAISE EXCEPTION 'AUTH_SESSION_CONTEXT_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_binding_kind BEFORE UPDATE ON public.app_session_bindings
  FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_session_guard();
CREATE TRIGGER auth_v5_context_immutable BEFORE UPDATE ON tnm_private.account_session_contexts
  FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_session_guard();

CREATE FUNCTION tnm_private.auth_v5_security_state_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') OR TG_TABLE_NAME IN ('account_auth_operations','account_refresh_receipts') THEN
    RAISE EXCEPTION 'AUTH_SECURITY_HISTORY_IMMUTABLE' USING ERRCODE='55000';
  END IF;
  IF TG_TABLE_NAME='account_auth_state' THEN
    IF NEW.account_id<>OLD.account_id
      OR NEW.credential_revision<OLD.credential_revision OR NEW.session_epoch<OLD.session_epoch
      OR NEW.legacy_phone_exempt IS DISTINCT FROM OLD.legacy_phone_exempt
      OR (NEW.password_record IS DISTINCT FROM OLD.password_record AND NEW.credential_revision=OLD.credential_revision
        AND NOT (coalesce(OLD.password_record ~ '^\$2[aby]\$',false)
          AND coalesce(NEW.password_record ~ '^\$tnm\$scrypt\$v1\$',false))) THEN
      RAISE EXCEPTION 'AUTH_CREDENTIAL_REVISION_INVALID' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE relation text; BEGIN
  FOREACH relation IN ARRAY ARRAY['account_auth_state','account_auth_operations','account_refresh_receipts','account_login_grants','account_session_contexts'] LOOP
    EXECUTE format('CREATE TRIGGER auth_v5_security_state BEFORE UPDATE OR DELETE ON tnm_private.%I FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_security_state_guard()',relation);
    EXECUTE format('CREATE TRIGGER auth_v5_no_truncate BEFORE TRUNCATE ON tnm_private.%I FOR EACH STATEMENT EXECUTE FUNCTION tnm_private.auth_v5_security_state_guard()',relation);
  END LOOP;
END $$;

-- Same physical document may verify the two roles independently, but never another UID.
ALTER TABLE public.user_identity_fingerprints ADD COLUMN auth_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT;
UPDATE public.user_identity_fingerprints f SET auth_user_id=u.auth_user_id FROM public.users u WHERE u.id=f.user_id;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.user_identity_fingerprints WHERE auth_user_id IS NULL) THEN
    RAISE EXCEPTION 'AUTH_V5_FINGERPRINT_OWNER_UNRESOLVED' USING ERRCODE='55000';
  END IF;
END $$;
ALTER TABLE public.user_identity_fingerprints ALTER COLUMN auth_user_id SET NOT NULL;
DROP INDEX public.user_identity_documents_number_hash_uq;
CREATE UNIQUE INDEX user_identity_documents_number_hash_uq ON public.user_identity_documents(user_id,document_number_hash)
  WHERE document_number_hash IS NOT NULL AND verification_status IN ('pending','verified');
CREATE OR REPLACE FUNCTION public.guard_identity_fingerprint_owner_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE uid uuid; owner_uid uuid;
BEGIN
  IF NEW.document_number_hash IS NOT NULL THEN
    SELECT auth_user_id INTO uid FROM public.users WHERE id=NEW.user_id;
    IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_IDENTITY_OWNER_REQUIRED' USING ERRCODE='23514'; END IF;
    INSERT INTO public.user_identity_fingerprints(document_number_hash,user_id,auth_user_id)
      VALUES(NEW.document_number_hash,NEW.user_id,uid) ON CONFLICT(document_number_hash) DO NOTHING;
    SELECT auth_user_id INTO owner_uid FROM public.user_identity_fingerprints
      WHERE document_number_hash=NEW.document_number_hash FOR UPDATE;
    IF owner_uid IS DISTINCT FROM uid THEN
      RAISE EXCEPTION 'Identity document fingerprint is already registered to another identity' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.auth_v5_password_candidates(p_method text,p_identifier text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,
  grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT u.id,u.auth_user_id,u.role::text,s.password_record,s.credential_revision::text,g.id,g.revision::text
  FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id
  JOIN tnm_private.account_auth_state s ON s.account_id=u.id
  JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.method=p_method AND g.enabled
  WHERE u.status='active' AND s.password_record IS NOT NULL
    AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
    AND ((p_method='email_password' AND a.email_confirmed_at IS NOT NULL AND lower(a.email)=lower(p_identifier))
      OR (p_method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND a.phone=p_identifier))
  ORDER BY u.id LIMIT 2
$$;

CREATE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,grant_id uuid,method text,context_id uuid,
  credential_revision text,grant_revision text,expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT u.id,u.auth_user_id,u.role::text,g.id,g.method,c.context_id,c.credential_revision::text,c.grant_revision::text,c.expires_at
  FROM public.app_session_bindings b JOIN tnm_private.account_session_contexts c ON c.session_id=b.session_id
  JOIN public.users u ON u.id=c.account_id AND u.auth_user_id=b.auth_user_id
  JOIN auth.users a ON a.id=u.auth_user_id
  JOIN tnm_private.account_auth_state s ON s.account_id=u.id
  JOIN tnm_private.account_login_grants g ON g.id=c.grant_id AND g.account_id=u.id
  WHERE b.session_id=p_session AND b.session_kind='account' AND b.revoked_at IS NULL
    AND c.expires_at>clock_timestamp() AND u.status='active' AND g.enabled
    AND c.credential_revision=s.credential_revision AND c.grant_revision=g.revision AND c.session_epoch=s.session_epoch
    AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
    AND ((g.method='email_password' AND a.email_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL)
      OR (g.method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL)
      OR (g.method IN ('google','facebook') AND EXISTS(SELECT 1 FROM auth.identities i
        WHERE i.id=g.provider_identity_id AND i.user_id=u.auth_user_id AND i.provider=g.method)))
$$;

CREATE FUNCTION tnm_private.auth_v5_session_open(p_account uuid,p_grant uuid,p_credential_revision bigint,
  p_grant_revision bigint,p_session uuid,p_context uuid,p_refresh_hash text,p_replacement_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE u public.users; s tnm_private.account_auth_state; g tnm_private.account_login_grants; generation bigint;
BEGIN
  SELECT * INTO u FROM public.users WHERE id=p_account FOR UPDATE;
  SELECT * INTO s FROM tnm_private.account_auth_state WHERE account_id=p_account FOR UPDATE;
  SELECT * INTO g FROM tnm_private.account_login_grants WHERE id=p_grant AND account_id=p_account FOR SHARE;
  IF u.id IS NULL OR u.status<>'active' OR s.account_id IS NULL OR g.id IS NULL OR NOT g.enabled
    OR s.credential_revision<>p_credential_revision OR g.revision<>p_grant_revision
    OR p_refresh_hash IS NULL OR p_refresh_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  IF p_replacement_hash IS NOT NULL THEN
    IF s.password_record !~ '^\$2[aby]\$' OR p_replacement_hash !~ '^\$tnm\$scrypt\$v1\$' THEN
      RAISE EXCEPTION 'AUTH_PASSWORD_REHASH_INVALID' USING ERRCODE='TA004';
    END IF;
    UPDATE tnm_private.account_auth_state SET password_record=p_replacement_hash,updated_at=clock_timestamp() WHERE account_id=p_account;
  END IF;
  SELECT gg.generation INTO generation FROM public.app_session_generation gg WHERE id=1 FOR SHARE;
  IF generation IS NULL THEN RAISE EXCEPTION 'AUTH_REGISTRY_UNAVAILABLE' USING ERRCODE='TA503'; END IF;
  INSERT INTO public.app_session_user_barriers(auth_user_id) VALUES(u.auth_user_id) ON CONFLICT DO NOTHING;
  INSERT INTO public.app_session_bindings(session_id,auth_user_id,admission_generation,session_kind)
    VALUES(p_session,u.auth_user_id,generation,'account');
  INSERT INTO tnm_private.account_session_contexts(session_id,account_id,grant_id,context_id,credential_revision,
    grant_revision,session_epoch,expires_at,refresh_hash)
    VALUES(p_session,u.id,g.id,p_context,s.credential_revision,g.revision,s.session_epoch,clock_timestamp()+interval '7 days',p_refresh_hash);
  IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session)) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(u.id,'auth.v5.login','account',u.id);
  RETURN jsonb_build_object('accountId',u.id,'authUserId',u.auth_user_id,'role',u.role,'grantId',g.id,
    'credentialRevision',s.credential_revision::text,'grantRevision',g.revision::text,'loginMethod',g.method,
    'sessionId',p_session,'context',p_context);
END $$;

CREATE FUNCTION tnm_private.auth_v5_session_revoke(p_account uuid,p_session uuid,p_all boolean,p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE receipt tnm_private.account_auth_operations; next_epoch bigint; result jsonb;
BEGIN
  PERFORM 1 FROM public.users WHERE id=p_account FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.account_session_contexts WHERE session_id=p_session AND account_id=p_account) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  IF p_all THEN
    IF p_operation IS NULL THEN RAISE EXCEPTION 'AUTH_OPERATION_REQUIRED' USING ERRCODE='TA004'; END IF;
    SELECT * INTO receipt FROM tnm_private.account_auth_operations WHERE account_id=p_account AND operation_id=p_operation;
    IF FOUND THEN
      IF receipt.action<>'logout_all' OR receipt.source_session_id IS DISTINCT FROM p_session THEN
        RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';
      END IF;
      RETURN receipt.result;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session)) THEN
      RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
    END IF;
    UPDATE tnm_private.account_auth_state SET session_epoch=session_epoch+1,updated_at=clock_timestamp()
      WHERE account_id=p_account RETURNING session_epoch INTO next_epoch;
  END IF;
  UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp()
    WHERE b.revoked_at IS NULL AND EXISTS (SELECT 1 FROM tnm_private.account_session_contexts c
      WHERE c.session_id=b.session_id AND c.account_id=p_account AND (p_all OR c.session_id=p_session));
  result:=jsonb_build_object('accountId',p_account,'revoked',true,'epoch',next_epoch::text);
  IF p_all THEN
    INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,source_session_id,payload_hash,result)
      VALUES(p_account,p_operation,'logout_all',p_session,repeat('0',64),result);
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
    VALUES(p_account,CASE WHEN p_all THEN 'auth.v5.logout_all' ELSE 'auth.v5.logout' END,'account',p_account);
  RETURN result;
END $$;

CREATE FUNCTION tnm_private.auth_v5_session_password(p_session uuid)
RETURNS TABLE(account_id uuid,password_record text,credential_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT s.account_id,s.password_record,s.credential_revision::text FROM tnm_private.auth_v5_session_lookup(p_session) l
  JOIN tnm_private.account_auth_state s ON s.account_id=l.account_id
$$;

CREATE FUNCTION tnm_private.auth_v5_switch_candidate(p_session uuid,p_target uuid)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,
  grant_id uuid,grant_revision text,method text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT u.id,u.auth_user_id,u.role::text,s.password_record,s.credential_revision::text,g.id,g.revision::text,g.method
  FROM tnm_private.auth_v5_session_lookup(p_session) l
  JOIN public.users u ON u.auth_user_id=l.auth_user_id AND u.id=p_target AND u.status='active'
  JOIN tnm_private.account_auth_state s ON s.account_id=u.id
  JOIN tnm_private.account_login_grants source ON source.id=l.grant_id
  JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.method=l.method AND g.enabled
  WHERE u.role IN ('learner','tutor') AND EXISTS(SELECT 1 FROM public.users origin WHERE origin.id=l.account_id AND origin.role IN ('learner','tutor'))
    AND (g.method IN ('email_password','phone_password') OR g.provider_identity_id=source.provider_identity_id)
$$;

CREATE FUNCTION tnm_private.auth_v5_session_switch(p_source uuid,p_target uuid,p_grant uuid,p_credential_revision bigint,
  p_grant_revision bigint,p_session uuid,p_context uuid,p_refresh_hash text,p_replacement_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE source_account uuid; result jsonb;
BEGIN
  SELECT account_id INTO source_account FROM tnm_private.account_session_contexts WHERE session_id=p_source;
  -- Shared identity switches lock both accounts in a deterministic order.
  PERFORM 1 FROM public.users WHERE id IN(source_account,p_target) ORDER BY id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_switch_candidate(p_source,p_target) c
    WHERE c.grant_id=p_grant AND c.credential_revision=p_credential_revision::text AND c.grant_revision=p_grant_revision::text) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  result:=tnm_private.auth_v5_session_open(p_target,p_grant,p_credential_revision,p_grant_revision,p_session,p_context,p_refresh_hash,p_replacement_hash);
  UPDATE public.app_session_bindings SET revoked_at=clock_timestamp() WHERE session_id=p_source AND revoked_at IS NULL;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
    VALUES(source_account,'auth.v5.account_switch','account',p_target);
  RETURN result;
END $$;

CREATE FUNCTION tnm_private.auth_v5_session_refresh(p_session uuid,p_operation uuid,p_used_hash text,
  p_next_hash text,p_ciphertext text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c tnm_private.account_session_contexts; receipt tnm_private.account_refresh_receipts; account uuid;
BEGIN
  SELECT account_id INTO account FROM tnm_private.account_session_contexts WHERE session_id=p_session;
  PERFORM 1 FROM public.users WHERE id=account FOR UPDATE;
  SELECT * INTO c FROM tnm_private.account_session_contexts WHERE session_id=p_session FOR UPDATE;
  IF c.session_id IS NULL OR p_operation IS NULL OR p_used_hash IS NULL OR p_next_hash IS NULL OR p_ciphertext IS NULL
    OR p_next_hash=p_used_hash OR NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session)) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  SELECT * INTO receipt FROM tnm_private.account_refresh_receipts WHERE session_id=p_session AND operation_id=p_operation;
  IF FOUND THEN
    IF c.refresh_revision<>receipt.refresh_revision OR receipt.expires_at<=clock_timestamp()
      OR (receipt.used_refresh_hash<>p_used_hash AND receipt.next_refresh_hash<>p_used_hash) THEN
      RAISE EXCEPTION 'AUTH_REFRESH_REPLAY' USING ERRCODE='TA409';
    END IF;
    RETURN jsonb_build_object('replayed',true,'ciphertext',receipt.result_ciphertext);
  END IF;
  IF c.refresh_hash<>p_used_hash THEN RAISE EXCEPTION 'AUTH_REFRESH_REPLAY' USING ERRCODE='TA409'; END IF;
  INSERT INTO tnm_private.account_refresh_receipts(session_id,operation_id,used_refresh_hash,next_refresh_hash,refresh_revision,result_ciphertext,expires_at)
    VALUES(p_session,p_operation,p_used_hash,p_next_hash,c.refresh_revision+1,p_ciphertext,clock_timestamp()+interval '2 minutes');
  UPDATE tnm_private.account_session_contexts SET refresh_hash=p_next_hash,refresh_revision=refresh_revision+1 WHERE session_id=p_session;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
    VALUES(account,'auth.v5.refresh','account',account);
  RETURN jsonb_build_object('replayed',false,'ciphertext',p_ciphertext);
END $$;

CREATE FUNCTION tnm_private.auth_v5_password_change(p_account uuid,p_session uuid,p_revision bigint,p_record text,
  p_operation uuid,p_payload_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE receipt tnm_private.account_auth_operations; result jsonb;
BEGIN
  PERFORM 1 FROM public.users WHERE id=p_account FOR UPDATE;
  SELECT * INTO receipt FROM tnm_private.account_auth_operations WHERE account_id=p_account AND operation_id=p_operation;
  IF FOUND THEN
    IF receipt.action<>'password_change' OR receipt.source_session_id IS DISTINCT FROM p_session OR receipt.payload_hash<>p_payload_hash THEN
      RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';
    END IF;
    RETURN receipt.result;
  END IF;
  IF p_operation IS NULL OR p_record IS NULL OR p_payload_hash IS NULL OR
    p_record !~ '^\$tnm\$scrypt\$v1\$' OR NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) l
      WHERE l.account_id=p_account AND l.credential_revision=p_revision::text) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  UPDATE tnm_private.account_auth_state SET password_record=p_record,credential_revision=credential_revision+1,
    session_epoch=session_epoch+1,updated_at=clock_timestamp() WHERE account_id=p_account AND credential_revision=p_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409'; END IF;
  UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp() WHERE b.revoked_at IS NULL
    AND EXISTS(SELECT 1 FROM tnm_private.account_session_contexts c WHERE c.session_id=b.session_id AND c.account_id=p_account);
  result:=jsonb_build_object('changed',true,'accountId',p_account);
  INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,source_session_id,payload_hash,result)
    VALUES(p_account,p_operation,'password_change',p_session,p_payload_hash,result);
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(p_account,'auth.v5.password_change','account',p_account);
  RETURN result;
END $$;

-- No direct access to password material, refresh secrets, grants or receipts from runtime/browser roles.
-- Configure this hook only with the V5 cutover. It blocks creation, not legitimate linking to an existing UID.
CREATE FUNCTION tnm_private.auth_v5_before_user_created(event jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE provider text;
BEGIN
  IF current_user<>'supabase_auth_admin' THEN RAISE EXCEPTION 'AUTH_HOOK_CALLER_INVALID' USING ERRCODE='42501'; END IF;
  provider:=event#>>'{user,app_metadata,provider}';
  IF provider IS NULL OR provider NOT IN ('email','phone','google') THEN
    RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','This sign-up method is not available'));
  END IF;
  RETURN '{}'::jsonb;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM auth.identities WHERE provider='facebook' GROUP BY user_id HAVING count(*)>1) THEN
    RAISE EXCEPTION 'AUTH_V5_FACEBOOK_IDENTITY_CONFLICT' USING ERRCODE='55000';
  END IF;
END $$;
CREATE FUNCTION tnm_private.auth_v5_facebook_identity_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.provider='facebook' THEN
    -- Serialize linking at the common Auth identity, not one of its role accounts.
    PERFORM 1 FROM auth.users WHERE id=NEW.user_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM auth.identities i WHERE i.user_id=NEW.user_id AND i.provider='facebook' AND i.id<>NEW.id) THEN
      RAISE EXCEPTION 'AUTH_FACEBOOK_IDENTITY_ALREADY_LINKED' USING ERRCODE='23505';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_facebook_identity_singleton BEFORE INSERT OR UPDATE OF user_id,provider ON auth.identities
  FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_facebook_identity_guard();
DO $$ DECLARE relation text; routine record; BEGIN
  FOREACH relation IN ARRAY ARRAY['account_auth_state','account_login_grants','account_secondary_contacts',
    'account_auth_operations','account_session_contexts','account_refresh_receipts'] LOOP
    EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE tnm_private.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON TABLE tnm_private.%I FROM PUBLIC,anon,authenticated,service_role,tnm_backend,supabase_auth_admin',relation);
  END LOOP;
  FOR routine IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='tnm_private' AND p.proname LIKE 'auth_v5_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend',routine.signature);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_password_candidates(text,text),tnm_private.auth_v5_session_lookup(uuid),
  tnm_private.auth_v5_session_password(uuid),tnm_private.auth_v5_switch_candidate(uuid,uuid),
  tnm_private.auth_v5_session_switch(uuid,uuid,uuid,bigint,bigint,uuid,uuid,text,text),
  tnm_private.auth_v5_session_open(uuid,uuid,bigint,bigint,uuid,uuid,text,text),
  tnm_private.auth_v5_session_revoke(uuid,uuid,boolean,uuid),
  tnm_private.auth_v5_session_refresh(uuid,uuid,text,text,text),
  tnm_private.auth_v5_password_change(uuid,uuid,bigint,text,uuid,text) TO tnm_backend;
GRANT USAGE ON SCHEMA tnm_private TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_before_user_created(jsonb) TO supabase_auth_admin;
COMMIT;
