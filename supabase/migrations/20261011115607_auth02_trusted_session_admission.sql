-- PREPARED ONLY: no hook activation. Cached Auth v2.197.0 is not proof of the live binary/config.
-- Verify staging GoTrue, hook transaction visibility, Nest runtime grants/RLS and both transports first.
-- Reviewed contract: https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
-- v2.197.0 internal/tokens/service.go: IssueRefreshToken creates a new session before GenerateAccessToken;
-- token refresh retains the session ID and uses authentication_method=token_refresh.
-- v2.197.0 internal/hooks/hookspgfunc/hookspgfunc.go invokes this function in the Auth transaction.
-- Rollout: apply reviewed migrations -> verify roles -> enable hook -> controlled reauthentication
-- -> AUTH_SESSION_ADMISSION_READY=true + AUTH_SESSION_REGISTRY_MODE=enforced in Nest.
-- Existing unknown sessions must reauthenticate; never bootstrap them from a Bearer/refresh request.
-- Recovery must retain tombstones/barriers/receipts and deny revoked IDs; never reset the registry.
BEGIN;

CREATE FUNCTION public.auth02_session_admission(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $hook$
DECLARE
  owner_id uuid;
  session_key uuid;
  issued_generation bigint;
  owner_barrier bigint;
  binding public.app_session_bindings%ROWTYPE;
  method text;
BEGIN
  -- Supabase Auth is the sole caller; API clients and even a regular backend role cannot enroll.
  IF current_user <> 'supabase_auth_admin' THEN
    RAISE EXCEPTION 'Trusted Auth context required' USING ERRCODE = '42501';
  END IF;
  BEGIN
    owner_id := (event->>'user_id')::uuid;
    session_key := (event->'claims'->>'session_id')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 401, 'message', 'Invalid session identity'));
  END;
  method := event->>'authentication_method';
  IF owner_id IS NULL OR session_key IS NULL OR method IS NULL OR
    (event->'claims'->>'sub')::text IS DISTINCT FROM owner_id::text OR
    event->'claims'->>'role' IS DISTINCT FROM 'authenticated' OR
    NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = session_key AND s.user_id = owner_id
      AND (s.not_after IS NULL OR s.not_after > clock_timestamp())) THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 401, 'message', 'Invalid session ownership'));
  END IF;

  -- All admission/revocation locks follow global -> owner; revoke-one only needs the owner lock.
  SELECT generation INTO issued_generation FROM public.app_session_generation WHERE id = 1 FOR SHARE;
  IF issued_generation IS NULL THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', 'Session registry unavailable'));
  END IF;
  INSERT INTO public.app_session_user_barriers (auth_user_id) VALUES (owner_id) ON CONFLICT DO NOTHING;
  SELECT min_generation INTO owner_barrier FROM public.app_session_user_barriers
    WHERE auth_user_id = owner_id FOR UPDATE;
  IF owner_barrier IS NULL OR owner_barrier > issued_generation THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', 'Session registry unavailable'));
  END IF;
  SELECT * INTO binding FROM public.app_session_bindings WHERE session_id = session_key;
  IF FOUND THEN
    IF binding.auth_user_id <> owner_id OR binding.revoked_at IS NOT NULL OR
      binding.admission_generation IS NULL OR binding.admission_generation < owner_barrier OR
      binding.admission_generation > issued_generation THEN
      RETURN jsonb_build_object('error', jsonb_build_object('http_code', 401, 'message', 'Session revoked'));
    END IF;
  ELSE
    -- Exclude refresh, MFA upgrades, email changes and OAuth authorization of an existing session.
    -- Only these reviewed login grants create a fresh Supabase session ID; no JWT iat heuristic.
    IF method NOT IN ('password', 'oauth', 'otp', 'recovery', 'invite', 'sso/saml', 'magiclink', 'email/signup') THEN
      RETURN jsonb_build_object('error', jsonb_build_object('http_code', 401, 'message', 'Reauthentication required'));
    END IF;
    INSERT INTO public.app_session_bindings (session_id, auth_user_id, admission_generation)
      VALUES (session_key, owner_id, issued_generation);
  END IF;
  RETURN jsonb_build_object('claims', event->'claims');
END;
$hook$;

REVOKE ALL ON FUNCTION public.auth02_session_admission(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.auth02_session_admission(jsonb) TO supabase_auth_admin;
GRANT SELECT ON public.app_session_generation, public.app_session_user_barriers, public.app_session_bindings TO supabase_auth_admin;
-- Row locking needs UPDATE privilege on at least one column; counters/tombstones remain ungranted.
GRANT UPDATE (updated_at) ON public.app_session_generation, public.app_session_user_barriers TO supabase_auth_admin;
GRANT INSERT (auth_user_id) ON public.app_session_user_barriers TO supabase_auth_admin;
GRANT INSERT (session_id, auth_user_id, admission_generation) ON public.app_session_bindings TO supabase_auth_admin;

CREATE POLICY auth02_hook_generation_read ON public.app_session_generation FOR SELECT TO supabase_auth_admin USING (true);
CREATE POLICY auth02_hook_generation_lock ON public.app_session_generation FOR UPDATE TO supabase_auth_admin USING (true) WITH CHECK (true);
CREATE POLICY auth02_hook_barrier_read ON public.app_session_user_barriers FOR SELECT TO supabase_auth_admin USING (true);
CREATE POLICY auth02_hook_barrier_insert ON public.app_session_user_barriers FOR INSERT TO supabase_auth_admin WITH CHECK (true);
CREATE POLICY auth02_hook_barrier_lock ON public.app_session_user_barriers FOR UPDATE TO supabase_auth_admin USING (true) WITH CHECK (true);
CREATE POLICY auth02_hook_binding_read ON public.app_session_bindings FOR SELECT TO supabase_auth_admin USING (true);
CREATE POLICY auth02_hook_binding_insert ON public.app_session_bindings FOR INSERT TO supabase_auth_admin WITH CHECK (true);
-- No binding UPDATE/DELETE, no receipt access, no managed auth table mutation and no client EXECUTE.
-- Nest runtime role is UNKNOWN: no guessed backend grants. Verify its exact privileges before enforcement.
COMMIT;
