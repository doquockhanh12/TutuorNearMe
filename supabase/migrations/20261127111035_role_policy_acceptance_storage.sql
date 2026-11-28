BEGIN;

CREATE TABLE tnm_private.role_policy_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('learner', 'tutor')),
  kind text NOT NULL CHECK (kind IN ('terms_and_policy', 'role_commitment')),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 120 AND version = btrim(version)),
  effective_at timestamptz NOT NULL CHECK (isfinite(effective_at)),
  content text NOT NULL CHECK (content ~ '[^[:space:]]'),
  content_hash text NOT NULL CHECK (content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex')),
  official_source_refs text[] NOT NULL CHECK (cardinality(official_source_refs) > 0 AND array_position(official_source_refs, NULL) IS NULL),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (role, kind, version),
  UNIQUE (role, kind, effective_at),
  UNIQUE (id, role, kind, content_hash)
);

CREATE TABLE tnm_private.role_policy_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  auth_user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('learner', 'tutor')),
  kind text NOT NULL CHECK (kind IN ('terms_and_policy', 'role_commitment')),
  document_id uuid NOT NULL,
  content_hash text NOT NULL,
  session_id uuid NOT NULL,
  login_method text NOT NULL CHECK (login_method IN ('email_password', 'phone_password', 'google', 'facebook')),
  grant_id uuid NOT NULL,
  credential_revision bigint NOT NULL CHECK (credential_revision > 0),
  grant_revision bigint NOT NULL CHECK (grant_revision > 0),
  operation_id uuid NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (document_id, role, kind, content_hash)
    REFERENCES tnm_private.role_policy_documents(id, role, kind, content_hash) ON DELETE RESTRICT,
  UNIQUE (account_id, role, kind, document_id),
  UNIQUE (account_id, operation_id)
);

-- Acceptance preserves point-in-time identity evidence without coupling it to account or session deletion.
CREATE FUNCTION tnm_private.prevent_role_policy_record_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Role policy records are append-only' USING ERRCODE = '55000';
END $$;

CREATE TRIGGER role_policy_documents_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON tnm_private.role_policy_documents
  FOR EACH STATEMENT EXECUTE FUNCTION tnm_private.prevent_role_policy_record_mutation();
CREATE TRIGGER role_policy_acceptances_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON tnm_private.role_policy_acceptances
  FOR EACH STATEMENT EXECUTE FUNCTION tnm_private.prevent_role_policy_record_mutation();

ALTER TABLE tnm_private.role_policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.role_policy_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.role_policy_documents, tnm_private.role_policy_acceptances
  FROM PUBLIC, anon, authenticated, tnm_backend;
REVOKE ALL ON FUNCTION tnm_private.prevent_role_policy_record_mutation() FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.accept_role_policy(
  p_actor uuid, p_session uuid, p_context uuid, p_kind text, p_version text,
  p_hash text, p_operation uuid, p_accepted boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor_session record;
  document tnm_private.role_policy_documents;
  receipt tnm_private.role_policy_acceptances;
  accepted_time timestamptz;
BEGIN
  IF p_actor IS NULL OR p_session IS NULL OR p_context IS NULL
    OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users WHERE id = p_actor AND role IN ('learner', 'tutor') AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501'; END IF;
  SELECT * INTO actor_session FROM tnm_private.auth_v5_session_lookup(p_session) AS context
  WHERE context.account_id = p_actor AND context.context_id = p_context AND context.role IN ('learner', 'tutor');
  IF NOT FOUND THEN RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501'; END IF;

  IF p_accepted IS DISTINCT FROM true OR p_kind IS NULL OR p_kind NOT IN ('terms_and_policy', 'role_commitment')
    OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 120 OR p_version <> btrim(p_version)
    OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$'
    OR p_operation IS NULL OR p_operation::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
    RAISE EXCEPTION 'Role policy acceptance input invalid' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO receipt FROM tnm_private.role_policy_acceptances WHERE account_id = p_actor AND operation_id = p_operation;
  IF FOUND THEN
    SELECT * INTO STRICT document FROM tnm_private.role_policy_documents WHERE id = receipt.document_id;
    IF receipt.auth_user_id IS DISTINCT FROM actor_session.auth_user_id OR receipt.role <> actor_session.role
      OR receipt.kind <> p_kind OR document.version <> p_version OR receipt.content_hash <> p_hash THEN
      RAISE EXCEPTION 'Role policy acceptance operation already used' USING ERRCODE = 'TP001';
    END IF;
  ELSE
    -- Privileged publication of a vetted version cannot interleave with deciding the current version.
    LOCK TABLE tnm_private.role_policy_documents IN SHARE MODE;
    accepted_time := clock_timestamp();
    IF accepted_time >= actor_session.expires_at THEN
      RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO document FROM tnm_private.role_policy_documents
    WHERE role = actor_session.role AND kind = p_kind AND effective_at <= accepted_time
    ORDER BY effective_at DESC LIMIT 1;
    IF NOT FOUND OR document.version <> p_version OR document.content_hash <> p_hash THEN
      RAISE EXCEPTION 'Current role policy version required' USING ERRCODE = 'TP002';
    END IF;
    IF EXISTS (
      SELECT 1 FROM tnm_private.role_policy_acceptances WHERE account_id = p_actor AND document_id = document.id
    ) THEN RAISE EXCEPTION 'Role policy version already accepted' USING ERRCODE = 'TP001'; END IF;

    INSERT INTO tnm_private.role_policy_acceptances (account_id, auth_user_id, role, kind, document_id, content_hash,
      session_id, login_method, grant_id, credential_revision, grant_revision, operation_id, accepted_at)
    VALUES (p_actor, actor_session.auth_user_id, actor_session.role, p_kind, document.id, document.content_hash,
      p_session, actor_session.method, actor_session.grant_id, actor_session.credential_revision::bigint,
      actor_session.grant_revision::bigint, p_operation, accepted_time)
    RETURNING * INTO receipt;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (p_actor, 'role_policy.accepted', 'role_policy_acceptance', receipt.id,
      jsonb_build_object('role', receipt.role, 'kind', p_kind, 'documentId', document.id,
        'version', document.version, 'contentHash', document.content_hash, 'operationId', p_operation));
  END IF;

  RETURN jsonb_build_object('acceptanceId', receipt.id, 'kind', receipt.kind, 'version', document.version,
    'contentHash', receipt.content_hash, 'acceptedAt', receipt.accepted_at);
END $$;

REVOKE ALL ON FUNCTION tnm_private.accept_role_policy(uuid, uuid, uuid, text, text, text, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.accept_role_policy(uuid, uuid, uuid, text, text, text, uuid, boolean)
  TO tnm_backend;

COMMIT;
