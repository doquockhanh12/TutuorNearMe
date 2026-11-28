CREATE FUNCTION tnm_private.current_role_policies(p_actor uuid, p_session uuid, p_context uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor record;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_actor IS NULL OR p_context IS NULL
    OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_actor FROM tnm_private.auth_v5_session_lookup(p_session) AS s
  WHERE s.account_id=p_actor AND s.context_id=p_context
    AND s.role IN ('learner','tutor') AND s.expires_at>v_now;
  IF NOT FOUND THEN RAISE EXCEPTION 'Role policy context denied' USING ERRCODE = '42501'; END IF;

  RETURN (
    SELECT jsonb_build_object('role', v_actor.role, 'documents', coalesce(jsonb_agg(jsonb_build_object(
      'kind', d.kind, 'version', d.version, 'content', d.content, 'contentHash', d.content_hash,
      'officialSourceRefs', d.official_source_refs, 'effectiveAt', d.effective_at, 'acceptedAt', a.accepted_at
    ) ORDER BY d.kind DESC), '[]'::jsonb), 'hasAllRequiredDocuments', count(d.id)=2)
    FROM (
      SELECT DISTINCT ON (kind) id, kind, version, content, content_hash, official_source_refs, effective_at
      FROM tnm_private.role_policy_documents
      WHERE role=v_actor.role AND effective_at<=v_now
      ORDER BY kind, effective_at DESC
    ) d
    LEFT JOIN tnm_private.role_policy_acceptances a ON a.document_id=d.id AND a.account_id=v_actor.account_id
      AND a.auth_user_id=v_actor.auth_user_id AND a.role=v_actor.role
  );
END;
$$;
REVOKE ALL ON TABLE tnm_private.role_policy_documents, tnm_private.role_policy_acceptances
  FROM service_role, supabase_auth_admin;
REVOKE ALL ON FUNCTION tnm_private.current_role_policies(uuid,uuid,uuid),
  tnm_private.accept_role_policy(uuid,uuid,uuid,text,text,text,uuid,boolean)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.current_role_policies(uuid,uuid,uuid) TO tnm_backend;
