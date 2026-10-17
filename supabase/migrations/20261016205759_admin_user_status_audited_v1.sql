-- Admin user-status transitions.
-- A normal Admin may suspend or reactivate only Learner/Tutor accounts.
-- Accounts with status disabled/deactivated are intentionally excluded.
-- Only this narrowly scoped SECURITY DEFINER function may change users.status
-- for the restricted tnm_backend connection; no blanket UPDATE/INSERT grants.
BEGIN;

CREATE OR REPLACE FUNCTION tnm_private.admin_set_user_status(
  p_actor uuid,
  p_target uuid,
  p_status text,
  p_reason text
)
RETURNS TABLE(updated_id uuid, updated_status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_previous text;
  v_updated uuid;
  v_reason text := btrim(p_reason);
BEGIN
  IF p_actor IS NULL
     OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
     OR NOT EXISTS (
       SELECT 1
       FROM public.users
       WHERE id = p_actor AND role = 'admin' AND status = 'active'
     )
  THEN
    RAISE EXCEPTION 'Active Admin authorization required' USING ERRCODE = '42501';
  END IF;

  IF p_target IS NULL OR p_target = p_actor
     OR p_status IS NULL OR p_status NOT IN ('active', 'suspended')
     OR v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 10 AND 500
  THEN
    RAISE EXCEPTION 'Invalid user status change' USING ERRCODE = '22023';
  END IF;

  v_previous := CASE p_status
    WHEN 'active' THEN 'suspended'
    ELSE 'active'
  END;

  -- Atomic conditional update: concurrent requests cannot both update
  -- the same previous state, and neither can change an Admin/Super Admin.
  UPDATE public.users
  SET status = p_status
  WHERE id = p_target
    AND role IN ('learner', 'tutor')
    AND status = v_previous
    -- Do not override an independently imposed active full suspension.
    AND (
      p_status <> 'active' OR NOT EXISTS (
        SELECT 1 FROM public.account_restrictions r
        WHERE r.user_id = p_target
          AND r.restriction_type = 'full_suspension'
          AND r.lifted_at IS NULL
          AND r.starts_at <= now()
          AND (r.ends_at IS NULL OR r.ends_at > now())
      )
    )
  RETURNING id INTO v_updated;

  IF v_updated IS NULL THEN
    RETURN;
  END IF;

  -- Any audit failure aborts the whole status update.
  INSERT INTO public.audit_logs (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    before_data,
    after_data,
    metadata
  )
  VALUES (
    p_actor,
    CASE WHEN p_status = 'suspended'
      THEN 'admin.user.suspend'
      ELSE 'admin.user.reactivate'
    END,
    'users',
    p_target,
    jsonb_build_object('status', v_previous),
    jsonb_build_object('status', p_status),
    jsonb_build_object('reason', v_reason)
  );

  updated_id := v_updated;
  updated_status := p_status;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.admin_set_user_status(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.admin_set_user_status(uuid,uuid,text,text) TO tnm_backend;

COMMIT;