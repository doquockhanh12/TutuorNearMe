CREATE FUNCTION tnm_private.homework_storage_cleanup_overdue()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM tnm_private.homework_storage_cleanup q
    WHERE q.completed_at IS NULL AND q.queued_at <= statement_timestamp() - interval '6 minutes'
  );
$$;

REVOKE ALL ON FUNCTION tnm_private.homework_storage_cleanup_overdue()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.homework_storage_cleanup_overdue() TO tnm_backend;
