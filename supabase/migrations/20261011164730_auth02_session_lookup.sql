-- Application-owned accessor: no policy or ownership changes to Supabase Auth tables.
BEGIN;

DO $$
BEGIN
  -- The definer must already have authoritative read access across Auth RLS.
  -- Missing deployment privileges are an operator blocker, never a reason to grant SUPERUSER.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres' AND NOT rolsuper AND rolbypassrls)
     OR NOT has_schema_privilege('postgres', 'auth', 'USAGE')
     OR NOT has_column_privilege('postgres', 'auth.sessions', 'id', 'SELECT')
     OR NOT has_column_privilege('postgres', 'auth.sessions', 'user_id', 'SELECT')
     OR NOT has_column_privilege('postgres', 'auth.sessions', 'not_after', 'SELECT') THEN
    RAISE EXCEPTION 'Session lookup requires the existing non-superuser postgres role with authoritative Auth read privileges';
  END IF;
END $$;

CREATE FUNCTION public.auth02_session_lookup(session_key uuid)
RETURNS TABLE (auth_user_id uuid, not_after timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT s.user_id, s.not_after
  FROM auth.sessions AS s
  WHERE s.id = session_key;
$$;

ALTER FUNCTION public.auth02_session_lookup(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.auth02_session_lookup(uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION public.auth02_session_lookup(uuid) TO tnm_backend;

COMMIT;
