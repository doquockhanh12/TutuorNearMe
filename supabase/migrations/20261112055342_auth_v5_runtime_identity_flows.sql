-- Coordinated Auth V5 runtime cutover. Preserve all business ownership and posted money.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TABLE tnm_private.auth_flows (
  id uuid PRIMARY KEY,kind text NOT NULL CHECK(kind IN('signup','oauth','recovery','method_link','primary','selection')),
  proof_hash text NOT NULL CHECK(proof_hash~'^[a-f0-9]{64}$'),
  operation_hash text NOT NULL CHECK(operation_hash~'^[a-f0-9]{64}$'),
  account_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  source_session_id uuid REFERENCES public.app_session_bindings(session_id) ON DELETE RESTRICT,
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  payload_ciphertext text NOT NULL CHECK(length(payload_ciphertext) BETWEEN 30 AND 65536),
  result_ciphertext text CHECK(length(result_ciphertext) BETWEEN 30 AND 65536),
  request_hash text CHECK(request_hash~'^[a-f0-9]{64}$'),completion_hash text CHECK(completion_hash~'^[a-f0-9]{64}$'),
  state text NOT NULL DEFAULT 'open' CHECK(state IN('open','processing','complete','failed')),
  claim_id uuid,revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX auth_flows_expiry_idx ON tnm_private.auth_flows(expires_at,state);
CREATE TABLE tnm_private.auth_identity_leases (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  lease_id uuid NOT NULL,expires_at timestamptz NOT NULL,bridge_email text
);
CREATE TABLE tnm_private.auth_provision_receipts (
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,operation_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,method text NOT NULL,
  PRIMARY KEY(auth_user_id,operation_id)
);
CREATE TABLE tnm_private.auth_sms_hook_receipts (
  webhook_id text PRIMARY KEY CHECK(length(webhook_id) BETWEEN 1 AND 256),
  payload_hash text NOT NULL CHECK(payload_hash~'^[a-f0-9]{64}$'),
  recipient_hash text NOT NULL CHECK(recipient_hash~'^[a-f0-9]{64}$'),provider text NOT NULL,
  claim_id uuid NOT NULL DEFAULT gen_random_uuid(),state text NOT NULL DEFAULT 'processing'
    CHECK(state IN('processing','accepted','delivered','unknown','failed')),
  provider_reference_hash text CHECK(provider_reference_hash~'^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX auth_sms_recipient_rate_idx ON tnm_private.auth_sms_hook_receipts(recipient_hash,created_at);
CREATE FUNCTION tnm_private.auth_v5_flow_create(p_id uuid,p_kind text,p_proof text,p_operation text,p_payload text,p_account uuid,p_session uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.auth_flows;
BEGIN
  IF p_account IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) WHERE account_id=p_account) THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';
  END IF;
  INSERT INTO tnm_private.auth_flows(id,kind,proof_hash,operation_hash,payload_ciphertext,account_id,source_session_id)
    VALUES(p_id,p_kind,p_proof,p_operation,p_payload,p_account,p_session) ON CONFLICT(id) DO NOTHING;
  SELECT * INTO f FROM tnm_private.auth_flows WHERE id=p_id FOR UPDATE;
  IF f.proof_hash<>p_proof OR f.operation_hash<>p_operation OR f.kind<>p_kind OR f.account_id IS DISTINCT FROM p_account
    OR f.source_session_id IS DISTINCT FROM p_session THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409'; END IF;
  IF f.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'AUTH_FLOW_EXPIRED' USING ERRCODE='TA001'; END IF;
  RETURN to_jsonb(f);
END $$;
CREATE FUNCTION tnm_private.auth_v5_flow_read(p_id uuid,p_proof text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.auth_flows;
BEGIN
  SELECT * INTO f FROM tnm_private.auth_flows WHERE id=p_id AND proof_hash=p_proof;
  IF f.id IS NULL OR f.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'AUTH_FLOW_INVALID' USING ERRCODE='TA001'; END IF;
  RETURN to_jsonb(f);
END $$;
CREATE FUNCTION tnm_private.auth_v5_flow_claim(p_id uuid,p_proof text,p_input text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.auth_flows;
BEGIN
  SELECT * INTO f FROM tnm_private.auth_flows WHERE id=p_id AND proof_hash=p_proof FOR UPDATE;
  IF f.id IS NULL OR f.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'AUTH_FLOW_INVALID' USING ERRCODE='TA001'; END IF;
  IF f.state='complete' THEN
    IF f.completion_hash IS DISTINCT FROM p_input THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
    RETURN to_jsonb(f);
  END IF;
  IF f.state<>'open' THEN RAISE EXCEPTION 'AUTH_FLOW_OPERATION_UNCONFIRMED' USING ERRCODE='TA409'; END IF;
  UPDATE tnm_private.auth_flows SET state='processing',claim_id=gen_random_uuid(),request_hash=p_input,revision=revision+1,updated_at=clock_timestamp()
    WHERE id=f.id RETURNING * INTO f;
  RETURN to_jsonb(f);
END $$;
CREATE FUNCTION tnm_private.auth_v5_flow_store(p_id uuid,p_proof text,p_claim uuid,p_payload text,p_result text,p_uid uuid,p_done boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f tnm_private.auth_flows;
BEGIN
  SELECT * INTO f FROM tnm_private.auth_flows WHERE id=p_id AND proof_hash=p_proof FOR UPDATE;
  IF f.id IS NULL OR f.state<>'processing' OR f.claim_id IS DISTINCT FROM p_claim OR f.expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'AUTH_FLOW_INVALID' USING ERRCODE='TA001'; END IF;
  IF f.auth_user_id IS NOT NULL AND p_uid IS DISTINCT FROM f.auth_user_id THEN RAISE EXCEPTION 'AUTH_FLOW_OWNER_CHANGED' USING ERRCODE='TA001'; END IF;
  UPDATE tnm_private.auth_flows SET payload_ciphertext=p_payload,result_ciphertext=p_result,auth_user_id=p_uid,
    state=CASE WHEN p_done THEN 'complete' ELSE 'open' END,completion_hash=CASE WHEN p_done THEN request_hash END,
    claim_id=NULL,revision=revision+1,updated_at=clock_timestamp()
    WHERE id=f.id RETURNING * INTO f;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
    VALUES(f.account_id,'auth.v5.flow.'||f.kind,'auth_flow',f.id);
  RETURN to_jsonb(f);
END $$;
CREATE FUNCTION tnm_private.auth_v5_identity_lease(p_uid uuid,p_lease uuid,p_release boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE owner uuid;
BEGIN
  IF p_release THEN
    UPDATE tnm_private.auth_identity_leases SET expires_at=clock_timestamp() WHERE auth_user_id=p_uid AND lease_id=p_lease;
    RETURN FOUND;
  END IF;
  INSERT INTO tnm_private.auth_identity_leases(auth_user_id,lease_id,expires_at)
    VALUES(p_uid,p_lease,clock_timestamp()+interval '60 seconds') ON CONFLICT(auth_user_id) DO UPDATE
    SET lease_id=EXCLUDED.lease_id,expires_at=EXCLUDED.expires_at
    WHERE auth_identity_leases.expires_at<=clock_timestamp() OR auth_identity_leases.lease_id=p_lease RETURNING lease_id INTO owner;
  IF owner IS DISTINCT FROM p_lease THEN RAISE EXCEPTION 'AUTH_IDENTITY_BUSY' USING ERRCODE='TA409'; END IF;
  RETURN true;
END $$;
CREATE FUNCTION tnm_private.auth_v5_identity_facts(p_uid uuid,p_kind text DEFAULT NULL,p_identifier text DEFAULT NULL)
RETURNS TABLE(auth_user_id uuid,email text,phone text,email_confirmed boolean,phone_confirmed boolean,account_count bigint)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.id,a.email,CASE WHEN nullif(a.phone,'') IS NOT NULL THEN '+'||ltrim(a.phone,'+') END,
   a.email_confirmed_at IS NOT NULL,a.phone_confirmed_at IS NOT NULL,(SELECT count(*) FROM public.users u WHERE u.auth_user_id=a.id)
 FROM auth.users a WHERE (p_uid IS NOT NULL AND a.id=p_uid) OR (p_uid IS NULL AND
   ((p_kind='email' AND lower(a.email)=lower(p_identifier)) OR (p_kind='phone' AND ltrim(a.phone,'+')=ltrim(p_identifier,'+')))) LIMIT 1
$$;
CREATE FUNCTION tnm_private.auth_v5_sms_hook_claim(p_webhook_id text,p_payload_hash text,p_recipient_hash text,p_provider text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r tnm_private.auth_sms_hook_receipts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('auth-sms:'||p_recipient_hash,5));
  SELECT * INTO r FROM tnm_private.auth_sms_hook_receipts WHERE webhook_id=p_webhook_id FOR UPDATE;
  IF FOUND THEN
    IF r.payload_hash<>p_payload_hash OR r.recipient_hash<>p_recipient_hash OR r.provider<>p_provider THEN
      RAISE EXCEPTION 'AUTH_SMS_REPLAY_CONFLICT' USING ERRCODE='TA409'; END IF;
    RETURN jsonb_build_object('state',CASE WHEN r.state='processing' THEN 'unknown' ELSE r.state END,'claimId',r.claim_id);
  END IF;
  IF (SELECT count(*) FROM tnm_private.auth_sms_hook_receipts WHERE recipient_hash=p_recipient_hash AND created_at>clock_timestamp()-interval '5 minutes')>=5 THEN
    RAISE EXCEPTION 'AUTH_SMS_RATE_LIMITED' USING ERRCODE='TA429'; END IF;
  INSERT INTO tnm_private.auth_sms_hook_receipts(webhook_id,payload_hash,recipient_hash,provider)
    VALUES(p_webhook_id,p_payload_hash,p_recipient_hash,p_provider) RETURNING * INTO r;
  RETURN jsonb_build_object('state','claimed','claimId',r.claim_id);
END $$;
CREATE FUNCTION tnm_private.auth_v5_sms_hook_finish(p_webhook_id text,p_claim uuid,p_outcome text,p_provider_reference_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r tnm_private.auth_sms_hook_receipts;
BEGIN
  IF p_outcome NOT IN('accepted','delivered','unknown','failed') THEN RAISE EXCEPTION 'AUTH_SMS_OUTCOME_INVALID' USING ERRCODE='TA004'; END IF;
  SELECT * INTO r FROM tnm_private.auth_sms_hook_receipts WHERE webhook_id=p_webhook_id AND claim_id=p_claim FOR UPDATE;
  IF r.webhook_id IS NULL THEN RAISE EXCEPTION 'AUTH_SMS_CLAIM_INVALID' USING ERRCODE='TA409'; END IF;
  IF r.state<>'processing' THEN
    IF r.state<>p_outcome THEN RAISE EXCEPTION 'AUTH_SMS_OUTCOME_CONFLICT' USING ERRCODE='TA409'; END IF;
    RETURN jsonb_build_object('state',r.state);
  END IF;
  UPDATE tnm_private.auth_sms_hook_receipts SET state=p_outcome,provider_reference_hash=p_provider_reference_hash,updated_at=clock_timestamp()
    WHERE webhook_id=p_webhook_id;
  RETURN jsonb_build_object('state',p_outcome);
END $$;

ALTER TABLE tnm_private.account_login_grants ADD COLUMN primary_fingerprint text;
UPDATE tnm_private.account_login_grants g SET primary_fingerprint=encode(sha256(convert_to(CASE WHEN g.method='email_password' THEN lower(a.email)
  ELSE '+'||ltrim(a.phone,'+') END,'UTF8')),'hex'),revision=g.revision+1,updated_at=clock_timestamp() FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id
  WHERE g.account_id=u.id AND g.method IN('email_password','phone_password');
ALTER TABLE tnm_private.account_login_grants ADD CHECK((method IN('email_password','phone_password'))=(primary_fingerprint IS NOT NULL));
CREATE OR REPLACE FUNCTION tnm_private.auth_v5_grant_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE uid uuid; value text;
BEGIN
 SELECT auth_user_id INTO uid FROM public.users WHERE id=NEW.account_id;
 IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_ACCOUNT_INVALID' USING ERRCODE='23514';END IF;
 IF NEW.method IN('email_password','phone_password') THEN
   IF TG_OP='INSERT' THEN
    SELECT CASE WHEN NEW.method='email_password' AND a.email_confirmed_at IS NOT NULL THEN lower(a.email)
      WHEN NEW.method='phone_password' AND a.phone_confirmed_at IS NOT NULL THEN '+'||ltrim(a.phone,'+') END INTO value FROM auth.users a WHERE a.id=uid;
    IF nullif(value,'') IS NULL THEN RAISE EXCEPTION 'AUTH_PRIMARY_VERIFICATION_REQUIRED' USING ERRCODE='23514';END IF;
    NEW.primary_fingerprint:=encode(sha256(convert_to(value,'UTF8')),'hex');
   END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM auth.identities i WHERE i.id=NEW.provider_identity_id AND i.user_id=uid AND i.provider=NEW.method) THEN
   RAISE EXCEPTION 'AUTH_PROVIDER_IDENTITY_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.account_id<>OLD.account_id OR NEW.method<>OLD.method OR NEW.provider_identity_id IS DISTINCT FROM OLD.provider_identity_id
    OR NEW.revision<=OLD.revision OR NEW.created_at<>OLD.created_at THEN RAISE EXCEPTION 'AUTH_GRANT_REVISION_INVALID' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION tnm_private.auth_v5_password_candidates(p_method text,p_identifier text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.auth_user_id,u.role::text,s.password_record,s.credential_revision::text,g.id,g.revision::text
 FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.method=p_method AND g.enabled
 WHERE u.status='active' AND s.password_record IS NOT NULL AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
 AND ((p_method='email_password' AND a.email_confirmed_at IS NOT NULL AND lower(a.email)=lower(p_identifier)
   AND g.primary_fingerprint=encode(sha256(convert_to(lower(a.email),'UTF8')),'hex'))
 OR(p_method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND ltrim(a.phone,'+')=ltrim(p_identifier,'+')
   AND g.primary_fingerprint=encode(sha256(convert_to('+'||ltrim(a.phone,'+'),'UTF8')),'hex')))
 ORDER BY u.id LIMIT 2
$$;
CREATE OR REPLACE FUNCTION tnm_private.auth_v5_session_lookup(p_session uuid)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,grant_id uuid,method text,context_id uuid,credential_revision text,grant_revision text,expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.auth_user_id,u.role::text,g.id,g.method,c.context_id,c.credential_revision::text,c.grant_revision::text,c.expires_at
 FROM public.app_session_bindings b JOIN tnm_private.account_session_contexts c ON c.session_id=b.session_id
 JOIN public.users u ON u.id=c.account_id AND u.auth_user_id=b.auth_user_id JOIN auth.users a ON a.id=u.auth_user_id
 JOIN tnm_private.account_auth_state s ON s.account_id=u.id JOIN tnm_private.account_login_grants g ON g.id=c.grant_id AND g.account_id=u.id
 WHERE b.session_id=p_session AND b.session_kind='account' AND b.revoked_at IS NULL AND c.expires_at>clock_timestamp()
 AND u.status='active' AND g.enabled AND c.credential_revision=s.credential_revision AND c.grant_revision=g.revision AND c.session_epoch=s.session_epoch
 AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
 AND ((g.method='email_password' AND a.email_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
   AND g.primary_fingerprint=encode(sha256(convert_to(lower(a.email),'UTF8')),'hex'))
 OR(g.method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
   AND g.primary_fingerprint=encode(sha256(convert_to('+'||ltrim(a.phone,'+'),'UTF8')),'hex'))
 OR(g.method IN('google','facebook') AND EXISTS(SELECT 1 FROM auth.identities i WHERE i.id=g.provider_identity_id AND i.user_id=u.auth_user_id AND i.provider=g.method)))
$$;
CREATE FUNCTION tnm_private.auth_v5_oauth_candidates(p_uid uuid,p_identity uuid,p_method text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.auth_user_id,u.role::text,s.password_record,s.credential_revision::text,g.id,g.revision::text
 FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.enabled AND g.method=p_method AND g.provider_identity_id=p_identity
 JOIN auth.identities i ON i.id=p_identity AND i.user_id=u.auth_user_id AND i.provider=p_method
 WHERE u.auth_user_id=p_uid AND u.status='active' AND p_method IN('google','facebook') AND(s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
 ORDER BY u.id LIMIT 2
$$;
CREATE FUNCTION tnm_private.auth_v5_provision(p_uid uuid,p_role text,p_method text,p_identity uuid,p_password text,p_operation uuid,p_source uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a auth.users;u public.users;receipt tnm_private.auth_provision_receipts;name text;v_grant uuid;
BEGIN
 IF p_role NOT IN('learner','tutor') OR p_method NOT IN('email_password','phone_password','google') OR p_operation IS NULL THEN
   RAISE EXCEPTION 'AUTH_REGISTRATION_INVALID' USING ERRCODE='TA004';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_uid::text,5));
 PERFORM 1 FROM public.users WHERE auth_user_id=p_uid ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.users WHERE auth_user_id=p_uid) AND NOT EXISTS(
   SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_source) WHERE auth_user_id=p_uid AND role IN('learner','tutor')) THEN
   RAISE EXCEPTION 'AUTH_SOURCE_ACCOUNT_REQUIRED' USING ERRCODE='TA001';END IF;
 SELECT * INTO a FROM auth.users WHERE id=p_uid;
 IF a.id IS NULL OR a.phone_confirmed_at IS NULL OR nullif(a.phone,'') IS NULL THEN RAISE EXCEPTION 'AUTH_PHONE_VERIFICATION_REQUIRED' USING ERRCODE='TA403';END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE auth_user_id=p_uid AND role NOT IN('learner','tutor')) THEN RAISE EXCEPTION 'AUTH_PRIVILEGED_IDENTITY_EXCLUSIVE' USING ERRCODE='TA403';END IF;
 SELECT * INTO receipt FROM tnm_private.auth_provision_receipts WHERE auth_user_id=p_uid AND operation_id=p_operation;
 IF FOUND THEN
  SELECT * INTO u FROM public.users WHERE id=receipt.account_id;
  IF u.role<>p_role OR receipt.method<>p_method THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
  RETURN jsonb_build_object('id',u.id,'role',u.role);
 END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE auth_user_id=p_uid AND role=p_role) THEN RAISE EXCEPTION 'AUTH_ACCOUNT_ALREADY_EXISTS' USING ERRCODE='TA409';END IF;
 IF p_method IN('email_password','phone_password') AND (p_password IS NULL OR p_password !~ '^\$tnm\$scrypt\$v1\$') THEN
   RAISE EXCEPTION 'AUTH_PASSWORD_REQUIRED' USING ERRCODE='TA004';END IF;
 IF p_method='email_password' AND a.email_confirmed_at IS NULL THEN RAISE EXCEPTION 'AUTH_EMAIL_VERIFICATION_REQUIRED' USING ERRCODE='TA403';END IF;
 IF p_method='google' AND NOT EXISTS(SELECT 1 FROM auth.identities WHERE id=p_identity AND user_id=p_uid AND provider='google') THEN
   RAISE EXCEPTION 'AUTH_PROVIDER_PROOF_INVALID' USING ERRCODE='TA001';END IF;
 name:='tnm_'||replace(gen_random_uuid()::text,'-','');
 INSERT INTO public.users(auth_user_id,username,full_name,display_name,role,email,email_verified_at,phone_e164,phone_verified_at)
 VALUES(p_uid,name,name,name,p_role,a.email,a.email_confirmed_at,'+'||ltrim(a.phone,'+'),a.phone_confirmed_at) RETURNING * INTO u;
 IF p_role='learner' THEN INSERT INTO public.learner_profiles(user_id) VALUES(u.id);
 ELSE INSERT INTO public.tutor_profiles(user_id) VALUES(u.id);END IF;
 INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES(u.id,p_password);
 INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id)
   VALUES(u.id,p_method,CASE WHEN p_method='google' THEN p_identity END) RETURNING id INTO v_grant;
 INSERT INTO tnm_private.auth_provision_receipts(auth_user_id,operation_id,account_id,method) VALUES(p_uid,p_operation,u.id,p_method);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(u.id,'auth.v5.provision','account',u.id);
 RETURN jsonb_build_object('id',u.id,'role',u.role);
END $$;
CREATE FUNCTION tnm_private.auth_v5_recovery_target(p_kind text,p_identifier text,p_role text)
RETURNS TABLE(account_id uuid,auth_user_id uuid,credential_revision text,method text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.account_id,c.auth_user_id,c.credential_revision,CASE WHEN p_kind='email' THEN 'email_password' ELSE 'phone_password' END
 FROM tnm_private.auth_v5_password_candidates(CASE WHEN p_kind='email' THEN 'email_password' ELSE 'phone_password' END,p_identifier) c
 WHERE c.role=p_role LIMIT 1
$$;
CREATE FUNCTION tnm_private.auth_v5_password_reset(p_account uuid,p_uid uuid,p_revision bigint,p_record text,p_operation uuid,p_payload text,p_method text,p_identifier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE receipt tnm_private.account_auth_operations;result jsonb;
BEGIN
 PERFORM 1 FROM public.users WHERE id=p_account AND auth_user_id=p_uid AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_RECOVERY_INVALID' USING ERRCODE='TA001';END IF;
 SELECT * INTO receipt FROM tnm_private.account_auth_operations WHERE account_id=p_account AND operation_id=p_operation;
 IF FOUND THEN
   IF receipt.action<>'password_reset' OR receipt.payload_hash<>p_payload THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
   RETURN receipt.result;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_v5_password_candidates(p_method,p_identifier) WHERE account_id=p_account AND auth_user_id=p_uid) THEN
   RAISE EXCEPTION 'AUTH_RECOVERY_METHOD_REVOKED' USING ERRCODE='TA001';END IF;
 IF p_record IS NULL OR p_record !~ '^\$tnm\$scrypt\$v1\$' THEN RAISE EXCEPTION 'AUTH_PASSWORD_REQUIRED' USING ERRCODE='TA004';END IF;
 UPDATE tnm_private.account_auth_state SET password_record=p_record,credential_revision=credential_revision+1,session_epoch=session_epoch+1,updated_at=clock_timestamp()
   WHERE account_id=p_account AND credential_revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_RECOVERY_STALE' USING ERRCODE='TA409';END IF;
 UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp() WHERE b.revoked_at IS NULL AND EXISTS(
   SELECT 1 FROM tnm_private.account_session_contexts c WHERE c.session_id=b.session_id AND c.account_id=p_account);
 result:=jsonb_build_object('changed',true,'accountId',p_account);
 INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,payload_hash,result) VALUES(p_account,p_operation,'password_reset',p_payload,result);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(p_account,'auth.v5.password_reset','account',p_account);
 RETURN result;
END $$;

CREATE FUNCTION tnm_private.auth_v5_bridge_permit(p_uid uuid,p_lease uuid,p_email text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE tnm_private.auth_identity_leases l SET bridge_email=lower(p_email)
 WHERE l.auth_user_id=p_uid AND l.lease_id=p_lease AND l.expires_at>clock_timestamp()
 AND EXISTS(SELECT 1 FROM auth.users a WHERE a.id=p_uid AND lower(a.email)=lower(p_email) AND a.email_confirmed_at IS NOT NULL);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_IDENTITY_LEASE_INVALID' USING ERRCODE='TA001';END IF;
 RETURN true;
END $$;
CREATE FUNCTION tnm_private.auth_v5_bridge_allowed(p_uid uuid,p_lease uuid,p_email text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM tnm_private.auth_identity_leases l JOIN auth.users a ON a.id=l.auth_user_id
 WHERE l.auth_user_id=p_uid AND l.lease_id=p_lease AND l.expires_at>clock_timestamp()
 AND l.bridge_email=lower(p_email) AND lower(a.email)=lower(p_email) AND a.email_confirmed_at IS NOT NULL)
$$;
CREATE FUNCTION tnm_private.auth_v5_identity_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM tnm_private.auth_identity_leases WHERE bridge_email=lower(NEW.email)
   AND expires_at>clock_timestamp() AND auth_user_id<>NEW.id) THEN
   RAISE EXCEPTION 'AUTH_IDENTITY_BRIDGE_OWNER_CHANGED' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_identity_insert BEFORE INSERT ON auth.users FOR EACH ROW
 EXECUTE FUNCTION tnm_private.auth_v5_identity_insert_guard();

-- Only safe projections leave this private RPC boundary.
CREATE FUNCTION tnm_private.auth_v5_accounts(p_session uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;result jsonb;
BEGIN
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'role',u.role,'requiresPassword',
   l.method IN('email_password','phone_password'),'methods',(SELECT coalesce(jsonb_agg(DISTINCT g.method),'[]')
     FROM tnm_private.account_login_grants g WHERE g.account_id=u.id AND g.enabled)) ORDER BY u.id),'[]') INTO result
 FROM public.users u WHERE u.auth_user_id=l.auth_user_id AND u.status='active';
 RETURN jsonb_build_object('accounts',result);
END $$;
CREATE FUNCTION tnm_private.auth_v5_methods(p_session uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;result jsonb;
BEGIN
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 SELECT jsonb_build_object('methods',(SELECT coalesce(jsonb_agg(v),'[]') FROM (
   SELECT supported.method,coalesce(bool_or(tnm_private.auth_v5_grant_eligible(g.id)),false) AS enabled
   FROM (VALUES('email_password'),('phone_password'),('google'),('facebook')) supported(method)
   LEFT JOIN tnm_private.account_login_grants g ON g.account_id=l.account_id AND g.method=supported.method
   GROUP BY supported.method ORDER BY supported.method) v),
  'primary',jsonb_build_object('email',a.email,'phone',CASE WHEN nullif(a.phone,'') IS NOT NULL THEN '+'||ltrim(a.phone,'+') END,
    'emailVerified',a.email_confirmed_at IS NOT NULL,'phoneVerified',a.phone_confirmed_at IS NOT NULL),
  'secondary',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'value',c.value) ORDER BY c.created_at,c.id),'[]')
    FROM tnm_private.account_secondary_contacts c WHERE c.account_id=l.account_id)) INTO result FROM auth.users a WHERE a.id=l.auth_user_id;
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.auth_v5_grant_eligible(p_grant uuid,p_include_inactive boolean DEFAULT false) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM tnm_private.account_login_grants g JOIN public.users u ON u.id=g.account_id
 JOIN auth.users a ON a.id=u.auth_user_id JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 WHERE g.id=p_grant AND g.enabled AND (p_include_inactive OR u.status='active') AND
 ((g.method='email_password' AND a.email_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
   AND g.primary_fingerprint=encode(sha256(convert_to(lower(a.email),'UTF8')),'hex'))
 OR(g.method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
   AND g.primary_fingerprint=encode(sha256(convert_to('+'||ltrim(a.phone,'+'),'UTF8')),'hex'))
 OR(g.method IN('google','facebook') AND EXISTS(SELECT 1 FROM auth.identities i WHERE i.id=g.provider_identity_id AND i.user_id=a.id AND i.provider=g.method))))
$$;
CREATE FUNCTION tnm_private.auth_v5_session_identity(p_session uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('provider_identity_id',g.provider_identity_id) FROM tnm_private.auth_v5_session_lookup(p_session) l
 JOIN tnm_private.account_login_grants g ON g.id=l.grant_id
$$;
CREATE FUNCTION tnm_private.auth_v5_account_candidate(p_account uuid,p_grant uuid)
RETURNS TABLE(account_id uuid,auth_user_id uuid,role text,password_record text,credential_revision text,grant_id uuid,grant_revision text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.auth_user_id,u.role::text,s.password_record,s.credential_revision::text,g.id,g.revision::text
 FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.id=p_grant AND g.enabled
 WHERE u.id=p_account AND u.status='active'
$$;
CREATE FUNCTION tnm_private.auth_v5_grant_link(p_session uuid,p_method text,p_identity uuid,p_password text,p_operation uuid,p_payload text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;r tnm_private.account_auth_operations;s tnm_private.account_auth_state;g uuid;result jsonb;
BEGIN
 SELECT account_id INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 PERFORM 1 FROM public.users WHERE id=l.account_id FOR UPDATE;
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 SELECT * INTO r FROM tnm_private.account_auth_operations WHERE account_id=l.account_id AND operation_id=p_operation;
 IF FOUND THEN
  IF r.action<>'grant_change' OR r.payload_hash<>p_payload OR r.source_session_id<>p_session THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
  RETURN r.result;
 END IF;
 IF p_method NOT IN('email_password','phone_password','google','facebook') THEN RAISE EXCEPTION 'AUTH_METHOD_INVALID' USING ERRCODE='TA004';END IF;
 SELECT * INTO s FROM tnm_private.account_auth_state WHERE account_id=l.account_id;
 IF p_method IN('email_password','phone_password') THEN
  IF NOT EXISTS(SELECT 1 FROM auth.users a WHERE a.id=l.auth_user_id AND
    ((p_method='email_password' AND a.email_confirmed_at IS NOT NULL AND nullif(a.email,'') IS NOT NULL)
    OR(p_method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND nullif(a.phone,'') IS NOT NULL))) THEN
      RAISE EXCEPTION 'AUTH_PRIMARY_VERIFICATION_REQUIRED' USING ERRCODE='TA403';END IF;
  IF s.password_record IS NULL THEN
   IF p_password IS NULL OR p_password !~ '^\$tnm\$scrypt\$v1\$' THEN RAISE EXCEPTION 'AUTH_PASSWORD_REQUIRED' USING ERRCODE='TA004';END IF;
   UPDATE tnm_private.account_auth_state SET password_record=p_password,credential_revision=credential_revision+1,updated_at=clock_timestamp()
    WHERE account_id=l.account_id;
  END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM auth.identities WHERE id=p_identity AND user_id=l.auth_user_id AND provider=p_method) THEN
  RAISE EXCEPTION 'AUTH_PROVIDER_PROOF_INVALID' USING ERRCODE='TA001';
 END IF;
 INSERT INTO tnm_private.account_login_grants(account_id,method,provider_identity_id)
 VALUES(l.account_id,p_method,p_identity) ON CONFLICT(account_id,method,provider_identity_id) DO UPDATE
 SET enabled=true,revision=account_login_grants.revision+1,updated_at=clock_timestamp(),
 primary_fingerprint=CASE WHEN EXCLUDED.method IN('email_password','phone_password') THEN EXCLUDED.primary_fingerprint END RETURNING id INTO g;
 result:=jsonb_build_object('state','linked','grantId',g);
 INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,source_session_id,payload_hash,result)
 VALUES(l.account_id,p_operation,'grant_change',p_session,p_payload,result);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(l.account_id,'auth.v5.method.link','account',l.account_id);
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.auth_v5_grant_unlink(p_session uuid,p_method text,p_operation uuid,p_payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;r tnm_private.account_auth_operations;result jsonb;
BEGIN
 SELECT account_id INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 PERFORM 1 FROM public.users WHERE id=l.account_id FOR UPDATE;
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 SELECT * INTO r FROM tnm_private.account_auth_operations WHERE account_id=l.account_id AND operation_id=p_operation;
 IF FOUND THEN
  IF r.action<>'grant_change' OR r.payload_hash<>p_payload OR r.source_session_id<>p_session THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
  RETURN r.result;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM tnm_private.account_login_grants g JOIN tnm_private.account_auth_state s ON s.account_id=g.account_id
  JOIN auth.users a ON a.id=l.auth_user_id WHERE g.account_id=l.account_id AND g.enabled AND g.method<>p_method
  AND ((g.method='email_password' AND a.email_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
    AND g.primary_fingerprint=encode(sha256(convert_to(lower(a.email),'UTF8')),'hex'))
   OR(g.method='phone_password' AND a.phone_confirmed_at IS NOT NULL AND s.password_record IS NOT NULL
    AND g.primary_fingerprint=encode(sha256(convert_to('+'||ltrim(a.phone,'+'),'UTF8')),'hex'))
   OR(g.method IN('google','facebook') AND EXISTS(SELECT 1 FROM auth.identities i WHERE i.id=g.provider_identity_id AND i.user_id=a.id AND i.provider=g.method)))) THEN
   RAISE EXCEPTION 'AUTH_LAST_LOGIN_METHOD' USING ERRCODE='TA409';END IF;
 UPDATE tnm_private.account_login_grants SET enabled=false,revision=revision+1,updated_at=clock_timestamp()
  WHERE account_id=l.account_id AND method=p_method AND enabled;
 result:=jsonb_build_object('state','unlinked');
 INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,source_session_id,payload_hash,result)
 VALUES(l.account_id,p_operation,'grant_change',p_session,p_payload,result);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(l.account_id,'auth.v5.method.unlink','account',l.account_id);
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.auth_v5_contact_mutate(p_session uuid,p_kind text,p_value text,p_id uuid,p_operation uuid,p_payload text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;r tnm_private.account_auth_operations;result jsonb;v_id uuid;
BEGIN
 SELECT account_id INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 PERFORM 1 FROM public.users WHERE id=l.account_id FOR UPDATE;
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 SELECT * INTO r FROM tnm_private.account_auth_operations WHERE account_id=l.account_id AND operation_id=p_operation;
 IF FOUND THEN
  IF r.action<>'grant_change' OR r.payload_hash<>p_payload OR r.source_session_id<>p_session THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
  RETURN r.result;
 END IF;
 IF p_id IS NULL THEN
  IF p_kind NOT IN('email','phone') OR nullif(p_value,'') IS NULL OR length(p_value)>254 THEN RAISE EXCEPTION 'AUTH_CONTACT_INVALID' USING ERRCODE='TA004';END IF;
  IF (SELECT count(*) FROM tnm_private.account_secondary_contacts WHERE account_id=l.account_id)>=20 THEN RAISE EXCEPTION 'AUTH_CONTACT_LIMIT' USING ERRCODE='TA409';END IF;
  INSERT INTO tnm_private.account_secondary_contacts(account_id,kind,value) VALUES(l.account_id,p_kind,p_value)
  ON CONFLICT(account_id,kind,value) DO UPDATE SET value=EXCLUDED.value RETURNING id INTO v_id;
 ELSE
  DELETE FROM tnm_private.account_secondary_contacts WHERE account_id=l.account_id AND id=p_id RETURNING id INTO v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_CONTACT_NOT_FOUND' USING ERRCODE='TA404';END IF;
 END IF;
 result:=jsonb_build_object('state','updated','id',v_id);
 INSERT INTO tnm_private.account_auth_operations(account_id,operation_id,action,source_session_id,payload_hash,result)
 VALUES(l.account_id,p_operation,'grant_change',p_session,p_payload,result);
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(l.account_id,'auth.v5.contact.change','account',l.account_id);
 RETURN result;
END $$;

CREATE TABLE tnm_private.auth_primary_changes(
 flow_id uuid PRIMARY KEY REFERENCES tnm_private.auth_flows(id) ON DELETE RESTRICT,
 auth_user_id uuid NOT NULL REFERENCES auth.users(id),kind text NOT NULL CHECK(kind IN('email','phone')),
 old_fingerprint text,new_value text NOT NULL,expires_at timestamptz NOT NULL,
 applied_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX auth_primary_one_open_idx ON tnm_private.auth_primary_changes(auth_user_id,kind) WHERE applied_at IS NULL;
CREATE TABLE tnm_private.auth_primary_consents(
 flow_id uuid NOT NULL REFERENCES tnm_private.auth_primary_changes(flow_id),
 account_id uuid NOT NULL REFERENCES public.users(id),source_session_id uuid NOT NULL REFERENCES public.app_session_bindings(session_id),
 credential_revision bigint NOT NULL,session_epoch bigint NOT NULL,grant_id uuid NOT NULL REFERENCES tnm_private.account_login_grants(id),
 grant_revision bigint NOT NULL,granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(flow_id,account_id)
);
CREATE FUNCTION tnm_private.auth_v5_primary_consent_valid(p_flow uuid,p_account uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM tnm_private.auth_primary_consents c
 JOIN tnm_private.account_auth_state s ON s.account_id=c.account_id JOIN tnm_private.account_login_grants g ON g.id=c.grant_id AND g.account_id=c.account_id
 WHERE c.flow_id=p_flow AND c.account_id=p_account AND c.credential_revision=s.credential_revision
 AND c.session_epoch=s.session_epoch AND c.grant_revision=g.revision AND g.enabled)
$$;
CREATE FUNCTION tnm_private.auth_v5_primary_consent(p_flow uuid,p_session uuid,p_kind text,p_value text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE l record;v_old text;result jsonb;v_change tnm_private.auth_primary_changes;
BEGIN
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(l.auth_user_id::text,5));
 PERFORM 1 FROM public.users WHERE auth_user_id=l.auth_user_id ORDER BY id FOR UPDATE;
 SELECT * INTO l FROM tnm_private.auth_v5_session_lookup(p_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_flows f WHERE f.id=p_flow AND f.kind IN('primary','signup') AND f.expires_at>clock_timestamp()
   AND (f.auth_user_id=l.auth_user_id OR EXISTS(SELECT 1 FROM public.users u WHERE u.id=f.account_id AND u.auth_user_id=l.auth_user_id))) THEN
   RAISE EXCEPTION 'AUTH_FLOW_INVALID' USING ERRCODE='TA001';END IF;
 SELECT encode(sha256(convert_to(CASE WHEN p_kind='email' THEN lower(a.email) ELSE '+'||ltrim(a.phone,'+') END,'UTF8')),'hex')
  INTO v_old FROM auth.users a WHERE a.id=l.auth_user_id;
 -- An expired, unapplied request remains audit history but no longer owns the pending slot.
 UPDATE tnm_private.auth_primary_changes SET applied_at=expires_at WHERE auth_user_id=l.auth_user_id AND kind=p_kind AND applied_at IS NULL AND expires_at<=clock_timestamp();
 INSERT INTO tnm_private.auth_primary_changes(flow_id,auth_user_id,kind,old_fingerprint,new_value,expires_at)
 VALUES(p_flow,l.auth_user_id,p_kind,v_old,p_value,clock_timestamp()+interval '10 minutes') ON CONFLICT(flow_id) DO NOTHING;
 SELECT * INTO v_change FROM tnm_private.auth_primary_changes WHERE flow_id=p_flow FOR UPDATE;
 IF v_change.auth_user_id<>l.auth_user_id OR v_change.kind<>p_kind OR v_change.new_value<>p_value OR v_change.applied_at IS NOT NULL THEN
   RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
 INSERT INTO tnm_private.auth_primary_consents(flow_id,account_id,source_session_id,credential_revision,session_epoch,grant_id,grant_revision)
 VALUES(p_flow,l.account_id,p_session,l.credential_revision::bigint,(SELECT session_epoch FROM tnm_private.account_auth_state WHERE account_id=l.account_id),
 l.grant_id,l.grant_revision::bigint) ON CONFLICT(flow_id,account_id) DO NOTHING;
 SELECT jsonb_build_object('requiredAccounts',coalesce(jsonb_agg(jsonb_build_object('id',u.id,'role',u.role) ORDER BY u.id),'[]')) INTO result
 FROM public.users u JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.enabled AND g.method=p_kind||'_password'
 WHERE u.auth_user_id=l.auth_user_id AND NOT tnm_private.auth_v5_primary_consent_valid(p_flow,u.id)
 AND NOT EXISTS(SELECT 1 FROM tnm_private.account_login_grants other WHERE other.account_id=u.id AND other.method<>g.method AND tnm_private.auth_v5_grant_eligible(other.id,true));
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(l.account_id,'auth.v5.primary.consent','auth_flow',p_flow);
 RETURN result;
END $$;
CREATE FUNCTION tnm_private.auth_v5_primary_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text;v_new text;v_old text;c tnm_private.auth_primary_changes;v_method text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.users WHERE auth_user_id=OLD.id) THEN RETURN NEW;END IF;
 FOREACH k IN ARRAY ARRAY['email','phone'] LOOP
  v_new:=CASE WHEN k='email' THEN lower(NEW.email) ELSE CASE WHEN nullif(NEW.phone,'') IS NOT NULL THEN '+'||ltrim(NEW.phone,'+') END END;
  v_old:=CASE WHEN k='email' THEN lower(OLD.email) ELSE CASE WHEN nullif(OLD.phone,'') IS NOT NULL THEN '+'||ltrim(OLD.phone,'+') END END;
  IF v_new IS NOT DISTINCT FROM v_old THEN CONTINUE;END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text,5));
  PERFORM 1 FROM public.users WHERE auth_user_id=OLD.id ORDER BY id FOR UPDATE;
  SELECT * INTO c FROM tnm_private.auth_primary_changes WHERE auth_user_id=OLD.id AND kind=k AND new_value=v_new
    AND applied_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
  IF c.flow_id IS NULL OR c.old_fingerprint IS DISTINCT FROM encode(sha256(convert_to(v_old,'UTF8')),'hex') THEN
    RAISE EXCEPTION 'AUTH_PRIMARY_CHANGE_NOT_AUTHORIZED' USING ERRCODE='23514';END IF;
  v_method:=k||'_password';
  IF EXISTS(SELECT 1 FROM public.users u JOIN tnm_private.account_login_grants g ON g.account_id=u.id AND g.enabled AND g.method=v_method
   WHERE u.auth_user_id=OLD.id
   AND NOT tnm_private.auth_v5_primary_consent_valid(c.flow_id,u.id)
   AND NOT EXISTS(SELECT 1 FROM tnm_private.account_login_grants o WHERE o.account_id=u.id AND o.method<>v_method AND tnm_private.auth_v5_grant_eligible(o.id,true))) THEN
    RAISE EXCEPTION 'AUTH_PRIMARY_ROLE_CONSENT_REQUIRED' USING ERRCODE='23514';END IF;
  UPDATE tnm_private.account_login_grants g SET enabled=tnm_private.auth_v5_primary_consent_valid(c.flow_id,g.account_id),
    primary_fingerprint=encode(sha256(convert_to(v_new,'UTF8')),'hex'),revision=revision+1,updated_at=clock_timestamp()
   WHERE g.account_id IN(SELECT id FROM public.users WHERE auth_user_id=OLD.id) AND g.method=v_method AND g.enabled;
  UPDATE tnm_private.auth_primary_changes SET applied_at=clock_timestamp() WHERE flow_id=c.flow_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
   SELECT account_id,'auth.v5.primary.change','auth_flow',c.flow_id FROM tnm_private.auth_primary_consents WHERE flow_id=c.flow_id;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_primary_update BEFORE UPDATE OF email,phone ON auth.users FOR EACH ROW
 EXECUTE FUNCTION tnm_private.auth_v5_primary_update_guard();
CREATE FUNCTION tnm_private.auth_v5_primary_mirror() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 -- This AFTER trigger sees the new Auth truth. The existing public profile trigger
 -- clears verification timestamps on contact changes, so mirror in two steps.
 UPDATE public.users SET email=NEW.email,
  phone_e164=CASE WHEN nullif(NEW.phone,'') IS NOT NULL THEN '+'||ltrim(NEW.phone,'+') END
 WHERE auth_user_id=NEW.id AND (email IS DISTINCT FROM NEW.email OR phone_e164 IS DISTINCT FROM
  CASE WHEN nullif(NEW.phone,'') IS NOT NULL THEN '+'||ltrim(NEW.phone,'+') END);
 UPDATE public.users SET email_verified_at=NEW.email_confirmed_at,phone_verified_at=NEW.phone_confirmed_at
 WHERE auth_user_id=NEW.id AND (email_verified_at IS DISTINCT FROM NEW.email_confirmed_at OR phone_verified_at IS DISTINCT FROM NEW.phone_confirmed_at);
 RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_primary_mirror AFTER UPDATE OF email,phone,email_confirmed_at,phone_confirmed_at ON auth.users FOR EACH ROW
 EXECUTE FUNCTION tnm_private.auth_v5_primary_mirror();

-- Approved exception: Super Admin-created Admins retain the existing verified-email
-- provisioning workflow and do not require a primary phone. No public role signup uses it.
ALTER FUNCTION tnm_private.super_admin_create_registered(uuid,uuid,text,text) RENAME TO super_admin_create_registered_v4;
REVOKE ALL ON FUNCTION tnm_private.super_admin_create_registered_v4(uuid,uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role,tnm_backend,supabase_auth_admin;
CREATE FUNCTION tnm_private.super_admin_create_registered(p_actor uuid,p_auth_id uuid,p_email text,p_name text)
RETURNS TABLE(created_id uuid,created_email text,created_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made record;password_import text;
BEGIN
 SELECT * INTO made FROM tnm_private.super_admin_create_registered_v4(p_actor,p_auth_id,p_email,p_name);
 SELECT a.encrypted_password INTO password_import FROM auth.users a WHERE a.id=p_auth_id AND a.email_confirmed_at IS NOT NULL;
 IF made.created_id IS NULL OR password_import IS NULL OR password_import !~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$' THEN
  RAISE EXCEPTION 'AUTH_ADMIN_CREDENTIAL_NOT_CONFIRMED' USING ERRCODE='TA004';END IF;
 INSERT INTO tnm_private.account_auth_state(account_id,password_record,legacy_phone_exempt) VALUES(made.created_id,password_import,true);
 UPDATE public.users SET username='tnm_'||replace(gen_random_uuid()::text,'-','') WHERE id=made.created_id AND username IS NULL;
 INSERT INTO tnm_private.account_login_grants(account_id,method) VALUES(made.created_id,'email_password');
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(p_actor,'auth.v5.admin.enroll','account',made.created_id);
 created_id:=made.created_id;created_email:=made.created_email;created_name:=made.created_name;RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION tnm_private.super_admin_create_registered(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.super_admin_create_registered(uuid,uuid,text,text) TO tnm_backend;

-- Runtime functions below are backend-only; browser Supabase JWTs cannot call them.
CREATE TABLE tnm_private.account_switch_receipts(
 source_session_id uuid NOT NULL REFERENCES tnm_private.account_session_contexts(session_id),operation_id uuid NOT NULL,
 target_session_id uuid NOT NULL REFERENCES tnm_private.account_session_contexts(session_id),
 payload_hash text NOT NULL CHECK(payload_hash~'^[a-f0-9]{64}$'),
 result_ciphertext text NOT NULL CHECK(length(result_ciphertext) BETWEEN 60 AND 16384),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
 PRIMARY KEY(source_session_id,operation_id)
);
CREATE FUNCTION tnm_private.auth_v5_append_only_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'AUTH_SECURITY_HISTORY_IMMUTABLE' USING ERRCODE='55000';END $$;
CREATE TRIGGER auth_v5_switch_receipt_immutable BEFORE UPDATE OR DELETE ON tnm_private.account_switch_receipts
 FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_append_only_guard();
CREATE TRIGGER auth_v5_primary_consent_immutable BEFORE UPDATE OR DELETE ON tnm_private.auth_primary_consents
 FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_append_only_guard();
CREATE FUNCTION tnm_private.auth_v5_switch_receipt(p_source uuid,p_operation uuid,p_payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r tnm_private.account_switch_receipts;v_role text;
BEGIN
 SELECT * INTO r FROM tnm_private.account_switch_receipts WHERE source_session_id=p_source AND operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF r.payload_hash<>p_payload OR r.expires_at<=clock_timestamp() OR NOT EXISTS(
  SELECT 1 FROM tnm_private.auth_v5_session_lookup(r.target_session_id)) THEN RAISE EXCEPTION 'AUTH_OPERATION_CONFLICT' USING ERRCODE='TA409';END IF;
 SELECT u.role::text INTO v_role FROM tnm_private.account_session_contexts c JOIN public.users u ON u.id=c.account_id WHERE c.session_id=p_source;
 RETURN jsonb_build_object('ciphertext',r.result_ciphertext,'role',v_role);
END $$;
CREATE FUNCTION tnm_private.auth_v5_switch_receipt_store(p_source uuid,p_operation uuid,p_payload text,p_target uuid,p_result text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM tnm_private.account_session_contexts source JOIN public.users a ON a.id=source.account_id
  JOIN tnm_private.auth_v5_session_lookup(p_target) target ON target.auth_user_id=a.auth_user_id
  WHERE source.session_id=p_source AND source.account_id<>target.account_id) THEN RAISE EXCEPTION 'AUTH_SESSION_INVALID' USING ERRCODE='TA001';END IF;
 INSERT INTO tnm_private.account_switch_receipts(source_session_id,operation_id,target_session_id,payload_hash,result_ciphertext)
 VALUES(p_source,p_operation,p_target,p_payload,p_result);
 RETURN true;
END $$;
CREATE TABLE tnm_private.auth_recovery_outbox(
 flow_id uuid PRIMARY KEY REFERENCES tnm_private.auth_flows(id),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','processing','accepted','unknown')),
 claim_id uuid,claimed_at timestamptz,finished_at timestamptz
);
CREATE FUNCTION tnm_private.auth_v5_recovery_enqueue(p_flow uuid,p_proof text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM tnm_private.auth_flows WHERE id=p_flow AND proof_hash=p_proof AND kind='recovery' AND expires_at>clock_timestamp()) THEN
  RAISE EXCEPTION 'AUTH_FLOW_INVALID' USING ERRCODE='TA001';END IF;
 INSERT INTO tnm_private.auth_recovery_outbox(flow_id) VALUES(p_flow) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
CREATE FUNCTION tnm_private.auth_v5_recovery_dispatch_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item tnm_private.auth_recovery_outbox;f tnm_private.auth_flows;
BEGIN
 -- A crashed/ambiguous send is never automatically sent twice.
 UPDATE tnm_private.auth_recovery_outbox SET state='unknown',finished_at=clock_timestamp()
 WHERE state='processing' AND claimed_at<clock_timestamp()-interval '2 minutes';
 SELECT o.* INTO item FROM tnm_private.auth_recovery_outbox o JOIN tnm_private.auth_flows q ON q.id=o.flow_id
 WHERE o.state='pending' AND q.expires_at>clock_timestamp() AND q.state='open' ORDER BY q.created_at,q.id
 LIMIT 1 FOR UPDATE OF o SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL;END IF;
 UPDATE tnm_private.auth_recovery_outbox SET state='processing',claim_id=gen_random_uuid(),claimed_at=clock_timestamp()
 WHERE flow_id=item.flow_id RETURNING * INTO item;
 SELECT * INTO f FROM tnm_private.auth_flows WHERE id=item.flow_id;
 RETURN jsonb_build_object('flow',to_jsonb(f),'claimId',item.claim_id);
END $$;
CREATE FUNCTION tnm_private.auth_v5_recovery_dispatch_finish(p_flow uuid,p_claim uuid,p_accepted boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE tnm_private.auth_recovery_outbox SET state=CASE WHEN p_accepted THEN 'accepted' ELSE 'unknown' END,finished_at=clock_timestamp()
 WHERE flow_id=p_flow AND claim_id=p_claim AND state='processing';
 RETURN FOUND;
END $$;
DO $$ DECLARE t text; f record; BEGIN
 FOREACH t IN ARRAY ARRAY['auth_flows','auth_identity_leases','auth_provision_receipts','auth_sms_hook_receipts','auth_primary_changes','auth_primary_consents','auth_recovery_outbox','account_switch_receipts'] LOOP
  EXECUTE format('ALTER TABLE tnm_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE tnm_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE tnm_private.%I FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend',t);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='tnm_private' AND p.proname LIKE 'auth_v5_%'
     AND p.prorettype<>'trigger'::regtype AND p.proname<>'auth_v5_before_user_created' LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin',f.signature);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tnm_backend',f.signature);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='tnm_private' AND p.proname LIKE 'auth_v5_%' AND p.prorettype='trigger'::regtype LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role,tnm_backend',f.signature);
 END LOOP;
END $$;
COMMIT;
