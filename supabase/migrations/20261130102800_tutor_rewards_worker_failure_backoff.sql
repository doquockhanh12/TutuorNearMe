BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rewards_defer_failed_sweep(p_tutor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT tnm_private.tutor_rewards_sandbox_enabled() THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM tnm_private.wallet_sandbox_users WHERE user_id=p_tutor) THEN RETURN false; END IF;
  PERFORM tnm_private.tutor_rewards_lock(p_tutor,'tutor_of_the_year_reward');

  -- A failed tick rolls its original sweep back. Record the attempt separately
  -- without replacing a fresh sweep already committed by another worker.
  INSERT INTO tnm_private.tutor_rewards_worker_sweeps(tutor_account_id,swept_at)
  VALUES (p_tutor,clock_timestamp())
  ON CONFLICT (tutor_account_id) DO UPDATE SET swept_at=excluded.swept_at
    WHERE tutor_rewards_worker_sweeps.swept_at<=excluded.swept_at-interval '45 seconds';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_defer_failed_sweep(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_rewards_defer_failed_sweep(uuid) TO tnm_backend;

COMMIT;
