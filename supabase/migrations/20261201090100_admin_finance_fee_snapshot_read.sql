BEGIN;
SET LOCAL lock_timeout = '5s';

-- The existing RPC checks the Admin session and selects the requested page.
-- Attach the frozen fee only to rows it has returned, preserving its order.
CREATE FUNCTION tnm_private.admin_class_reconciliation_with_fee(
  p_actor uuid, p_session uuid, p_from timestamptz, p_to timestamptz,
  p_order text, p_limit integer, p_offset integer
) RETURNS TABLE(request_id uuid, failure_count integer, updated_at timestamptz, platform_fee_bps_snapshot integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT r.request_id, r.failure_count, r.updated_at, f.platform_fee_bps
  FROM tnm_private.admin_class_settlement_reconciliation(
    p_actor, p_session, p_from, p_to, p_order, p_limit, p_offset
  ) WITH ORDINALITY AS r(request_id, failure_count, updated_at, ordinal)
  LEFT JOIN tnm_private.class_fee_snapshots f ON f.request_id = r.request_id
  ORDER BY r.ordinal;
$$;

REVOKE ALL ON FUNCTION tnm_private.admin_class_reconciliation_with_fee(uuid,uuid,timestamptz,timestamptz,text,integer,integer)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.admin_class_reconciliation_with_fee(uuid,uuid,timestamptz,timestamptz,text,integer,integer)
  TO tnm_backend;

COMMIT;
