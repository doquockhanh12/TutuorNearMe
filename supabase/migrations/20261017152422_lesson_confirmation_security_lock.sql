BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN PERFORM tnm_private.wallet_sandbox_ready(); END $$;
-- Keep the previous implementation for controlled delegation, never direct runtime access.
ALTER FUNCTION tnm_private.wallet_sandbox_command(uuid,text,jsonb) RENAME TO wallet_sandbox_legacy_command;
REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_legacy_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,tnm_backend;
CREATE FUNCTION tnm_private.wallet_sandbox_command(p_actor uuid,p_action text,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.wallet_sandbox_authorize(p_actor);
  IF p_action IN ('settle','payout') THEN
    RAISE EXCEPTION 'Confirmed earnings workflow required' USING ERRCODE='TF004';
  END IF;
  RETURN tnm_private.wallet_sandbox_legacy_command(p_actor,p_action,p_body);
END $$;
REVOKE ALL ON FUNCTION tnm_private.wallet_sandbox_command(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.wallet_sandbox_command(uuid,text,jsonb) TO tnm_backend;
COMMIT;
