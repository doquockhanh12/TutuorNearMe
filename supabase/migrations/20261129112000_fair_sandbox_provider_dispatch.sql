BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE tnm_private.wallet_sandbox_operations ADD COLUMN provider_retry_after timestamptz;

CREATE INDEX wallet_sandbox_due_provider_dispatch ON tnm_private.wallet_sandbox_operations
  (coalesce(provider_retry_after,created_at),created_at,id)
  WHERE status='pending' AND kind IN ('deposit','payout');

-- Claim a bounded set without holding locks across HTTP delivery. The lease
-- also delays a retry after network loss or a stopped worker. An unchanged
-- operation ID continues to identify the signed callback and Ledger posting.
CREATE OR REPLACE FUNCTION tnm_private.wallet_sandbox_pending()
RETURNS TABLE(id uuid,amount text,currency text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH observed AS MATERIALIZED (SELECT clock_timestamp() AS at),
  due AS MATERIALIZED (
    SELECT o.id,coalesce(o.provider_retry_after,o.created_at) AS due_at,o.created_at
    FROM tnm_private.wallet_sandbox_operations o CROSS JOIN observed m
    WHERE o.status='pending' AND o.kind IN ('deposit','payout')
      AND o.created_at<m.at-interval '2 seconds' AND coalesce(o.provider_retry_after,o.created_at)<=m.at
      AND EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_config WHERE enabled)
    ORDER BY due_at,o.created_at,o.id LIMIT 10 FOR UPDATE OF o SKIP LOCKED
  ), claimed AS (
    UPDATE tnm_private.wallet_sandbox_operations o SET provider_retry_after=m.at+interval '60 seconds'
    FROM due d CROSS JOIN observed m WHERE o.id=d.id RETURNING o.id,o.amount_minor,o.currency
  )
  SELECT c.id,c.amount_minor::text,c.currency::text FROM claimed c JOIN due d ON d.id=c.id
  ORDER BY d.due_at,d.created_at,d.id;
$$;

REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_pending()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.wallet_sandbox_pending() TO tnm_backend;

COMMIT;
