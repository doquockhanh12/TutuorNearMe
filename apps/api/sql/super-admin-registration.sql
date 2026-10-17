-- Replaces invitation provisioning with direct Admin account registration.
-- Run as the trusted database migration owner. No passwords enter this database function.
BEGIN;

CREATE OR REPLACE FUNCTION tnm_private.super_admin_create_registered(
  p_actor uuid, p_auth_id uuid, p_email text, p_name text
)
RETURNS TABLE(created_id uuid, created_email text, created_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_created uuid;
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_name);
BEGIN
  PERFORM tnm_private.assert_super_admin_actor(p_actor);

  IF p_auth_id IS NULL OR v_email IS NULL OR v_name IS NULL
     OR char_length(v_email) > 254
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     OR char_length(v_name) NOT BETWEEN 2 AND 150 THEN
    RAISE EXCEPTION 'Invalid Admin registration data' USING ERRCODE = '22023';
  END IF;

  -- The Auth account must already have been provisioned by the trusted
  -- Supabase Auth Admin API with the same email.
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_auth_id
      AND lower(email) = v_email
      AND email_confirmed_at IS NOT NULL
      AND is_anonymous = false
  ) THEN
    RAISE EXCEPTION 'Authenticated Admin identity does not match'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('super-admin-register:' || v_email, 0));
  IF EXISTS (
    SELECT 1 FROM public.users
    WHERE auth_user_id = p_auth_id OR lower(email) = v_email
  ) THEN
    RAISE EXCEPTION 'Account already registered' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.users (
    auth_user_id, role, status, email, full_name, display_name
  ) VALUES (
    p_auth_id, 'admin', 'active', v_email, v_name, v_name
  ) RETURNING id INTO v_created;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, after_data, metadata
  ) VALUES (
    p_actor, 'super_admin.admin.create', 'users', v_created,
    jsonb_build_object('role', 'admin', 'status', 'active'),
    jsonb_build_object('method', 'direct_registration')
  );

  created_id := v_created;
  created_email := v_email;
  created_name := v_name;
  RETURN NEXT;
END;
$$;

-- Keep the old function for migration compatibility, but remove runtime
-- permission for the superseded invitation workflow.
REVOKE ALL ON FUNCTION tnm_private.super_admin_create_registered(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.super_admin_create_registered(uuid,uuid,text,text) TO tnm_backend;
REVOKE EXECUTE ON FUNCTION tnm_private.super_admin_create_invited(uuid,uuid,text,text) FROM tnm_backend;

COMMIT;
