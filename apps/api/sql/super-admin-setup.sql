-- Super Admin capability bootstrap: apply as a reviewed database-owner migration.
-- Never embed credentials or a specific person's identity in migrations.
-- The application connects as tnm_backend and receives EXECUTE only, not blanket table writes.
BEGIN;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check
  CHECK (role IN ('learner', 'tutor', 'admin', 'super_admin'));

-- This product intentionally supports exactly one Super Admin.
CREATE UNIQUE INDEX IF NOT EXISTS users_one_super_admin_uq
  ON public.users ((role)) WHERE role = 'super_admin';

CREATE OR REPLACE FUNCTION tnm_private.assert_super_admin_actor(p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL
     OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
     OR NOT EXISTS (
       SELECT 1 FROM public.users
       WHERE id = p_actor AND role = 'super_admin' AND status = 'active'
     )
  THEN
    RAISE EXCEPTION 'Super Admin actor is not authorized' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.assert_super_admin_actor(uuid) FROM PUBLIC;

-- One atomic status transition and immutable audit entry. No DELETE is ever performed.
CREATE OR REPLACE FUNCTION tnm_private.super_admin_set_status(
  p_actor uuid, p_target uuid, p_status text, p_reason text
)
RETURNS TABLE(updated_id uuid, updated_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_prior text;
  v_changed uuid;
  v_reason text := btrim(p_reason);
BEGIN
  PERFORM tnm_private.assert_super_admin_actor(p_actor);
  IF p_target = p_actor OR p_status NOT IN ('active', 'suspended')
     OR char_length(v_reason) NOT BETWEEN 10 AND 500
  THEN
    RAISE EXCEPTION 'Invalid Admin status change' USING ERRCODE = '22023';
  END IF;
  v_prior := CASE WHEN p_status = 'active' THEN 'suspended' ELSE 'active' END;
  UPDATE public.users
     SET status = p_status
   WHERE id = p_target AND role = 'admin' AND status = v_prior
   RETURNING id INTO v_changed;
  IF v_changed IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id,
    before_data, after_data, metadata
  ) VALUES (
    p_actor,
    CASE WHEN p_status = 'active' THEN 'super_admin.admin.unlock' ELSE 'super_admin.admin.lock' END,
    'users', p_target,
    jsonb_build_object('status', v_prior), jsonb_build_object('status', p_status),
    jsonb_build_object('reason', v_reason)
  );
  updated_id := v_changed;
  updated_status := p_status;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.super_admin_set_status(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.super_admin_set_status(uuid,uuid,text,text) TO tnm_backend;

-- An invitation must already have been created by Supabase Auth's trusted Admin API.
CREATE OR REPLACE FUNCTION tnm_private.super_admin_create_invited(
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
  IF p_auth_id IS NULL OR char_length(v_email) > 254 OR char_length(v_name) NOT BETWEEN 2 AND 150 THEN
    RAISE EXCEPTION 'Invalid invitation values' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_auth_id AND lower(email) = v_email) THEN
    RAISE EXCEPTION 'Supabase Auth invitation does not match' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('super-admin-invite:' || v_email, 0));
  IF EXISTS (SELECT 1 FROM public.users WHERE auth_user_id = p_auth_id OR lower(email) = v_email) THEN
    RAISE EXCEPTION 'Account already registered' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.users (auth_user_id, role, status, email, full_name, display_name)
  VALUES (p_auth_id, 'admin', 'active', v_email, v_name, v_name)
  RETURNING id INTO v_created;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, after_data, metadata)
  VALUES (
    p_actor, 'super_admin.admin.invite', 'users', v_created,
    jsonb_build_object('role', 'admin', 'status', 'active'),
    jsonb_build_object('invitationSent', true)
  );
  created_id := v_created;
  created_email := v_email;
  created_name := v_name;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.super_admin_create_invited(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tnm_private.super_admin_create_invited(uuid,uuid,text,text) TO tnm_backend;

COMMIT;
