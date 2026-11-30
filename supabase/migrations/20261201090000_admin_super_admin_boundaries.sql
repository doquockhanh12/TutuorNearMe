BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the existing settings row and fee snapshots. The fee is the only
-- approved writable setting, and its timestamp doubles as an opaque revision.
CREATE FUNCTION tnm_private.enforce_platform_fee_setting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.updated_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = NEW.updated_by AND u.role = 'super_admin' AND u.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Platform fee editor must be a Super Admin' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER platform_settings_admin_actor_trg ON public.platform_settings;
CREATE TRIGGER platform_settings_admin_actor_trg
  BEFORE INSERT OR UPDATE OF updated_by ON public.platform_settings
  FOR EACH ROW WHEN (NEW.key <> 'platform_fee_bps')
  EXECUTE FUNCTION public.enforce_admin_actor_columns('updated_by');

DROP TRIGGER platform_settings_set_updated_at_trg ON public.platform_settings;
CREATE TRIGGER platform_settings_set_updated_at_trg
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW WHEN (NEW.key <> 'platform_fee_bps') EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER platform_settings_fee_editor_trg
  BEFORE INSERT OR UPDATE ON public.platform_settings
  FOR EACH ROW WHEN (NEW.key = 'platform_fee_bps') EXECUTE FUNCTION tnm_private.enforce_platform_fee_setting();

ALTER TABLE public.platform_settings ADD CONSTRAINT platform_settings_fee_value_check CHECK (
  key <> 'platform_fee_bps' OR CASE WHEN jsonb_typeof(value) = 'number' THEN
    (value #>> '{}')::numeric BETWEEN 0 AND 10000
      AND (value #>> '{}')::numeric = trunc((value #>> '{}')::numeric)
    ELSE false END
);

CREATE FUNCTION tnm_private.assert_super_admin_system_session(p_actor uuid, p_session uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.assert_super_admin_actor(p_actor);
  PERFORM 1 FROM public.users u
   WHERE u.id = p_actor AND u.role = 'super_admin' AND u.status = 'active' FOR SHARE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_session_lookup(p_session) s
    WHERE s.account_id = p_actor AND s.role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Super Admin session is not authorized' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION tnm_private.platform_fee_settings_projection(p_fee integer, p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'platformFeeBps', p_fee,
    'revision', to_char(p_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'updatedAt', to_char(p_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'accountSafety', jsonb_build_object('editable', false)
  );
$$;

CREATE FUNCTION tnm_private.super_admin_get_settings(p_actor uuid, p_session uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_fee integer;
  v_updated_at timestamptz;
BEGIN
  PERFORM tnm_private.assert_super_admin_system_session(p_actor, p_session);
  v_fee := tnm_private.current_platform_fee_bps_locked();
  SELECT s.updated_at INTO STRICT v_updated_at FROM public.platform_settings s WHERE s.key = 'platform_fee_bps';
  RETURN tnm_private.platform_fee_settings_projection(v_fee, v_updated_at);
END;
$$;

CREATE FUNCTION tnm_private.super_admin_update_settings(
  p_actor uuid, p_session uuid, p_fee integer, p_revision text, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_reason text := btrim(p_reason);
  v_previous integer;
  v_previous_at timestamptz;
  v_updated_at timestamptz;
  v_before jsonb;
  v_after jsonb;
BEGIN
  PERFORM tnm_private.assert_super_admin_system_session(p_actor, p_session);
  IF p_fee IS NULL OR p_fee NOT BETWEEN 0 AND 10000
    OR p_revision IS NULL OR p_revision !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$'
    OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'Invalid Super Admin setting change' USING ERRCODE = '22023';
  END IF;

  SELECT (s.value #>> '{}')::numeric::integer, s.updated_at INTO STRICT v_previous, v_previous_at
  FROM public.platform_settings s WHERE s.key = 'platform_fee_bps' FOR UPDATE;

  v_before := tnm_private.platform_fee_settings_projection(v_previous, v_previous_at);
  IF p_revision IS DISTINCT FROM v_before->>'revision' THEN
    RAISE EXCEPTION 'STALE_SUPER_ADMIN_SETTINGS_REVISION' USING ERRCODE = 'PT409';
  END IF;

  UPDATE public.platform_settings s SET value = to_jsonb(p_fee), updated_by = p_actor
   WHERE s.key = 'platform_fee_bps' RETURNING s.updated_at INTO STRICT v_updated_at;
  v_after := tnm_private.platform_fee_settings_projection(p_fee, v_updated_at);

  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, before_data, after_data, metadata)
  VALUES (p_actor, 'super_admin.settings.platform_fee.update', 'platform_settings',
    jsonb_build_object('platformFeeBps', v_previous, 'revision', v_before->'revision'),
    jsonb_build_object('platformFeeBps', p_fee, 'revision', v_after->'revision'),
    jsonb_build_object('setting', 'platform_fee_bps', 'reason', v_reason, 'result', 'succeeded'));
  RETURN v_after;
END;
$$;

CREATE FUNCTION tnm_private.super_admin_list_audit(
  p_actor uuid, p_session uuid, p_actor_id uuid, p_actor_role text, p_action text,
  p_entity_type text, p_entity_id uuid, p_from timestamptz, p_to timestamptz, p_limit integer, p_offset integer
) RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.assert_super_admin_system_session(p_actor, p_session);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 500000
    OR p_actor_role IS NOT NULL AND p_actor_role NOT IN ('learner', 'tutor', 'admin', 'super_admin', 'system')
    OR p_action IS NOT NULL AND char_length(p_action) NOT BETWEEN 1 AND 100
    OR p_entity_type IS NOT NULL AND char_length(p_entity_type) NOT BETWEEN 1 AND 80
    OR (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to) THEN
    RAISE EXCEPTION 'Invalid Super Admin audit query' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT jsonb_build_object(
    'id', a.id, 'actorId', a.actor_user_id, 'actorRole', coalesce(u.role::text, 'system'),
    'action', a.action, 'entityType', a.entity_type, 'entityId', a.entity_id,
    'correlationId', a.correlation_id, 'createdAt', a.created_at,
    'result', CASE WHEN safe.result IN ('succeeded', 'failed', 'approved', 'rejected', 'pending',
      'active', 'suspended', 'completed', 'closed', 'cancelled', 'held', 'blocked', 'revoked')
      THEN safe.result ELSE 'recorded' END,
    'before', CASE WHEN a.action = 'super_admin.settings.platform_fee.update'
      AND jsonb_typeof(a.before_data->'platformFeeBps') = 'number'
      AND a.before_data->>'revision' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$'
      THEN jsonb_build_object('platformFeeBps', a.before_data->'platformFeeBps', 'revision', a.before_data->>'revision') END,
    'after', CASE WHEN a.action = 'super_admin.settings.platform_fee.update'
      AND jsonb_typeof(a.after_data->'platformFeeBps') = 'number'
      AND a.after_data->>'revision' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$'
      THEN jsonb_build_object('platformFeeBps', a.after_data->'platformFeeBps', 'revision', a.after_data->>'revision') END
  )
  FROM public.audit_logs a
  LEFT JOIN public.users u ON u.id = a.actor_user_id
  CROSS JOIN LATERAL (SELECT coalesce(a.metadata->>'result', a.metadata->>'outcome', a.after_data->>'status') AS result) safe
  WHERE (p_actor_id IS NULL OR a.actor_user_id = p_actor_id)
    AND (p_actor_role IS NULL OR coalesce(u.role::text, 'system') = p_actor_role)
    AND (p_action IS NULL OR a.action = p_action)
    AND (p_entity_type IS NULL OR a.entity_type = p_entity_type)
    AND (p_entity_id IS NULL OR a.entity_id = p_entity_id)
    AND (p_from IS NULL OR a.created_at >= p_from)
    AND (p_to IS NULL OR a.created_at <= p_to)
  ORDER BY a.created_at DESC, a.id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.admin_audit_history(
  p_actor uuid, p_entity text, p_id uuid, p_limit integer, p_offset integer
) RETURNS TABLE(id uuid, action varchar, created_at timestamptz, actor_user_id uuid, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_entity = 'all' THEN
    RAISE EXCEPTION 'System audit requires Super Admin authorization' USING ERRCODE = '42501';
  END IF;
  IF p_entity IS NULL OR p_entity NOT IN ('users','tutor_profiles','user_identity_documents','issues')
    OR p_id IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 500000 THEN
    RAISE EXCEPTION 'Invalid history query' USING ERRCODE = '22023';
  END IF;
  IF (p_entity = 'users' AND NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = p_id AND u.role IN ('learner','tutor')))
    OR (p_entity = 'tutor_profiles' AND NOT EXISTS (
      SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id = t.user_id WHERE t.id = p_id AND u.role = 'tutor'))
    OR (p_entity = 'user_identity_documents' AND NOT EXISTS (
      SELECT 1 FROM public.user_identity_documents d JOIN public.users u ON u.id = d.user_id
      WHERE d.id = p_id AND u.role IN ('learner','tutor')))
    OR (p_entity = 'issues' AND NOT EXISTS (SELECT 1 FROM public.issues i WHERE i.id = p_id)) THEN
    RAISE EXCEPTION 'History not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY SELECT a.id, a.action, a.created_at, a.actor_user_id, a.metadata->>'reason'
  FROM public.audit_logs a WHERE a.entity_type = p_entity AND a.entity_id = p_id
  ORDER BY a.created_at DESC, a.id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.admin_set_user_status(
  p_actor uuid, p_target uuid, p_status text, p_reason text
) RETURNS TABLE(updated_id uuid, updated_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_previous text;
  v_updated uuid;
  v_reason text := btrim(p_reason);
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_target IS NULL OR p_status IS NULL OR p_status NOT IN ('active', 'suspended')
    OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'Invalid user status change' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = p_target AND u.role IN ('learner','tutor') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  v_previous := CASE WHEN p_status = 'active' THEN 'suspended' ELSE 'active' END;
  UPDATE public.users u SET status = p_status
  WHERE u.id = p_target AND u.role IN ('learner','tutor') AND u.status = v_previous
    AND (p_status <> 'active' OR NOT EXISTS (
      SELECT 1 FROM public.account_restrictions r WHERE r.user_id = p_target AND r.restriction_type = 'full_suspension'
        AND r.lifted_at IS NULL AND r.starts_at <= now() AND (r.ends_at IS NULL OR r.ends_at > now())))
  RETURNING u.id INTO v_updated;
  IF v_updated IS NULL THEN RETURN; END IF;
  INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  VALUES (p_actor, CASE WHEN p_status = 'suspended' THEN 'admin.user.suspend' ELSE 'admin.user.reactivate' END,
    'users', p_target, jsonb_build_object('status', v_previous), jsonb_build_object('status', p_status), jsonb_build_object('reason', v_reason));
  RETURN QUERY SELECT v_updated, p_status;
END;
$$;

-- The runtime needs the current fee to capture new commerce terms. Table
-- mutations, raw audit reads and system RPCs remain private to their boundary.
REVOKE ALL ON public.audit_logs, public.platform_settings FROM PUBLIC, anon, authenticated, supabase_auth_admin, tnm_backend;
REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.platform_settings FROM service_role;
GRANT SELECT (key, value) ON public.platform_settings TO tnm_backend;
ALTER POLICY tnm_backend_read ON public.platform_settings USING (key = 'platform_fee_bps');

REVOKE ALL ON FUNCTION tnm_private.enforce_platform_fee_setting(),
  tnm_private.assert_super_admin_system_session(uuid,uuid), tnm_private.platform_fee_settings_projection(integer,timestamptz),
  tnm_private.super_admin_get_settings(uuid,uuid), tnm_private.super_admin_update_settings(uuid,uuid,integer,text,text),
  tnm_private.super_admin_list_audit(uuid,uuid,uuid,text,text,text,uuid,timestamptz,timestamptz,integer,integer),
  tnm_private.admin_audit_history(uuid,text,uuid,integer,integer), tnm_private.admin_set_user_status(uuid,uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.super_admin_get_settings(uuid,uuid),
  tnm_private.super_admin_update_settings(uuid,uuid,integer,text,text),
  tnm_private.super_admin_list_audit(uuid,uuid,uuid,text,text,text,uuid,timestamptz,timestamptz,integer,integer),
  tnm_private.admin_audit_history(uuid,text,uuid,integer,integer), tnm_private.admin_set_user_status(uuid,uuid,text,text)
  TO tnm_backend;

COMMIT;
