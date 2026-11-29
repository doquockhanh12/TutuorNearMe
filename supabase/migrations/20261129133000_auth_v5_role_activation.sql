BEGIN;
SET LOCAL lock_timeout='5s';

-- Existing accounts have no activation row. New participant roles are provisioned
-- with an onboarding binding and a disabled business login grant.
CREATE TABLE tnm_private.auth_v5_role_activation (
  account_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  selected_grant_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  activated_at timestamptz
);
ALTER TABLE tnm_private.auth_v5_role_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.auth_v5_role_activation FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.auth_v5_role_activation
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.auth_v5_role_pending(p_account uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_role_activation r
    WHERE r.account_id=p_account AND r.activated_at IS NULL
  )
$$;

CREATE FUNCTION tnm_private.auth_v5_start_role_onboarding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE selected uuid;
BEGIN
  SELECT g.id INTO STRICT selected
  FROM public.users u
  JOIN tnm_private.account_login_grants g ON g.account_id=u.id
  WHERE u.id=NEW.account_id AND u.auth_user_id=NEW.auth_user_id
    AND u.role IN ('learner','tutor') AND g.method=NEW.method AND g.enabled;

  INSERT INTO tnm_private.auth_v5_role_activation(account_id,selected_grant_id)
  VALUES(NEW.account_id,selected);
  UPDATE tnm_private.account_login_grants SET enabled=false,revision=revision+1 WHERE id=selected;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_v5_start_role_onboarding
AFTER INSERT ON tnm_private.auth_provision_receipts
FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_start_role_onboarding();

CREATE FUNCTION tnm_private.auth_v5_method_can_authenticate(p_account uuid,p_grant uuid,p_enabled boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT coalesce((
    SELECT CASE WHEN r.activated_at IS NULL
      THEN r.selected_grant_id=p_grant AND NOT p_enabled ELSE p_enabled END
    FROM tnm_private.auth_v5_role_activation r WHERE r.account_id=p_account
  ),p_enabled)
$$;

CREATE FUNCTION tnm_private.auth_v5_pending_uses_primary(p_uid uuid,p_kind text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u JOIN tnm_private.auth_v5_role_activation r ON r.account_id=u.id
    JOIN tnm_private.account_login_grants g ON g.id=r.selected_grant_id AND g.account_id=u.id
    WHERE u.auth_user_id=p_uid AND r.activated_at IS NULL AND g.method=p_kind||'_password'
  )
$$;

ALTER TABLE tnm_private.account_session_contexts
  DROP CONSTRAINT account_session_contexts_access_scope_check,
  ADD CONSTRAINT account_session_contexts_access_scope_check CHECK (access_scope IN ('business','limited','onboarding'));

DO $contract$
DECLARE definition text; anchor text; signature regprocedure;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_current_access_scope(uuid,timestamptz)'::regprocedure),E'\r\n',E'\n');
  anchor:='SELECT CASE WHEN EXISTS (';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Auth V5 scope definition';
  END IF;
  EXECUTE replace(definition,anchor,
    'SELECT CASE WHEN tnm_private.auth_v5_role_pending(p_account) THEN ''onboarding'' WHEN EXISTS (');

  FOREACH signature IN ARRAY ARRAY[
    'tnm_private.auth_v5_password_candidates(text,text)'::regprocedure,
    'tnm_private.auth_v5_oauth_candidates(uuid,uuid,text)'::regprocedure,
    'tnm_private.auth_v5_account_candidate(uuid,uuid)'::regprocedure,
    'tnm_private.auth_v5_session_lookup(uuid)'::regprocedure
  ] LOOP
    definition:=replace(pg_get_functiondef(signature),E'\r\n',E'\n');
    anchor:='AND g.enabled';
    IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
      RAISE EXCEPTION 'Unexpected Auth V5 method eligibility in %',signature;
    END IF;
    EXECUTE replace(definition,anchor,'AND tnm_private.auth_v5_method_can_authenticate(u.id,g.id,g.enabled)');
  END LOOP;

  definition:=replace(pg_get_functiondef(
    'tnm_private.auth_v5_session_open(uuid,uuid,bigint,bigint,uuid,uuid,text,text)'::regprocedure),E'\r\n',E'\n');
  anchor:='OR NOT g.enabled';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Auth V5 open method eligibility';
  END IF;
  EXECUTE replace(definition,anchor,'OR NOT tnm_private.auth_v5_method_can_authenticate(u.id,g.id,g.enabled)');

  definition:=replace(pg_get_functiondef(
    'tnm_private.auth_v5_provision(uuid,text,text,uuid,text,uuid,uuid)'::regprocedure),E'\r\n',E'\n');
  anchor:=$src$WHERE auth_user_id=p_uid AND role IN('learner','tutor')) THEN$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Auth V5 provision source eligibility';
  END IF;
  EXECUTE replace(definition,anchor,$src$WHERE auth_user_id=p_uid AND role IN('learner','tutor')
     AND tnm_private.auth_v5_current_access_scope(account_id,clock_timestamp())='business') THEN$src$);

  definition:=replace(pg_get_functiondef(
    'tnm_private.auth_v5_primary_consent(uuid,uuid,text,text)'::regprocedure),E'\r\n',E'\n');
  anchor:=' SELECT encode(sha256(convert_to(CASE WHEN p_kind=';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Auth V5 primary consent';
  END IF;
  EXECUTE replace(definition,anchor,$src$ IF tnm_private.auth_v5_pending_uses_primary(l.auth_user_id,p_kind) THEN
   RAISE EXCEPTION 'AUTH_ONBOARDING_PRIMARY_IN_USE' USING ERRCODE='TA423';END IF;
$src$ || anchor);

  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_primary_update_guard()'::regprocedure),E'\r\n',E'\n');
  anchor:=$src$  v_method:=k||'_password';$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Auth V5 primary change guard';
  END IF;
  EXECUTE replace(definition,anchor,$src$  IF tnm_private.auth_v5_pending_uses_primary(OLD.id,k) THEN
   RAISE EXCEPTION 'AUTH_ONBOARDING_PRIMARY_IN_USE' USING ERRCODE='23514';END IF;
$src$ || anchor);

  -- Keep the business predicate's object identity so all existing callers retain the gate.
  definition:=pg_get_functiondef('tnm_private.class_party_onboarding_ready(uuid,text,timestamptz)'::regprocedure);
  anchor:='tnm_private.class_party_onboarding_ready(';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected class participant prerequisite definition';
  END IF;
  EXECUTE replace(definition,anchor,'tnm_private.class_party_onboarding_prerequisites(');

  definition:=pg_get_functiondef('tnm_private.payos_assert_owner(uuid,boolean)'::regprocedure);
  anchor:=$src$IF NOT FOUND OR EXISTS(SELECT 1 FROM public.account_restrictions$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected payOS owner eligibility';
  END IF;
  EXECUTE replace(definition,anchor,$src$IF NOT FOUND OR tnm_private.auth_v5_role_pending(p_actor)
    OR EXISTS(SELECT 1 FROM public.account_restrictions$src$);

  definition:=pg_get_functiondef('tnm_private.wallet_sandbox_authorize(uuid)'::regprocedure);
  anchor:=$src$IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text OR NOT EXISTS($src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected sandbox owner eligibility';
  END IF;
  EXECUTE replace(definition,anchor,$src$IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    OR tnm_private.auth_v5_role_pending(p_actor) OR NOT EXISTS($src$);
END $contract$;

CREATE OR REPLACE FUNCTION tnm_private.class_party_onboarding_ready(p_account uuid,p_role text,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT NOT tnm_private.auth_v5_role_pending(p_account)
    AND tnm_private.class_party_onboarding_prerequisites(p_account,p_role,p_at)
$$;

CREATE FUNCTION tnm_private.auth_v5_activate_role(p_account uuid,p_session uuid,p_context uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor public.users; pending tnm_private.auth_v5_role_activation; stamp timestamptz;
BEGIN
  IF current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_account::text THEN
    RAISE EXCEPTION 'AUTH_ONBOARDING_SCOPE' USING ERRCODE='42501';
  END IF;

  SELECT * INTO actor FROM public.users u WHERE u.id=p_account FOR UPDATE;
  SELECT * INTO pending FROM tnm_private.auth_v5_role_activation r
    WHERE r.account_id=p_account AND r.activated_at IS NULL;
  IF actor.id IS NULL OR actor.role NOT IN ('learner','tutor') OR pending.account_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_ONBOARDING_SCOPE' USING ERRCODE='42501';
  END IF;

  -- Use the same catalog and policy lock order as class admission.
  LOCK TABLE tnm_private.school_catalog IN SHARE MODE;
  LOCK TABLE tnm_private.role_policy_documents IN SHARE MODE;
  stamp:=clock_timestamp();
  IF NOT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s
    WHERE s.account_id=actor.id AND s.auth_user_id=actor.auth_user_id
      AND s.role=actor.role::text AND s.context_id=p_context AND s.grant_id=pending.selected_grant_id
  ) THEN
    RAISE EXCEPTION 'AUTH_ONBOARDING_SCOPE' USING ERRCODE='42501';
  END IF;

  IF actor.identity_verification_status IS DISTINCT FROM 'verified'
    OR actor.date_of_birth IS NULL
    OR extract(year FROM age((stamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,actor.date_of_birth))<18
    OR NOT EXISTS (
      SELECT 1 FROM public.user_identity_documents d
      JOIN public.user_identity_fingerprints f ON f.document_number_hash=d.document_number_hash
        AND f.auth_user_id=actor.auth_user_id
      WHERE d.user_id=actor.id AND d.verification_status='verified'
        AND d.extracted_date_of_birth=actor.date_of_birth
    )
    OR NOT tnm_private.class_party_onboarding_prerequisites(actor.id,actor.role::text,stamp) THEN
    RAISE EXCEPTION 'AUTH_ONBOARDING_INCOMPLETE' USING ERRCODE='TA428';
  END IF;

  UPDATE tnm_private.account_login_grants SET enabled=true,revision=revision+1
    WHERE id=pending.selected_grant_id AND account_id=actor.id AND NOT enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_ONBOARDING_SCOPE' USING ERRCODE='42501'; END IF;
  UPDATE tnm_private.auth_v5_role_activation SET activated_at=stamp WHERE account_id=actor.id;
  PERFORM tnm_private.auth_v5_revoke_mismatched_scope(actor.id);
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
  VALUES(actor.id,'auth.v5.role_activated','account',actor.id);
END $$;

REVOKE ALL ON FUNCTION tnm_private.auth_v5_start_role_onboarding(),
  tnm_private.auth_v5_method_can_authenticate(uuid,uuid,boolean),tnm_private.auth_v5_pending_uses_primary(uuid,text),
  tnm_private.auth_v5_role_pending(uuid),tnm_private.class_party_onboarding_prerequisites(uuid,text,timestamptz),
  tnm_private.auth_v5_activate_role(uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_activate_role(uuid,uuid,uuid) TO tnm_backend;

COMMIT;
