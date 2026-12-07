BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION tnm_private.auth_v5_recovery_target(
  p_kind text, p_identifier text, p_role text
)
RETURNS TABLE(account_id uuid, auth_user_id uuid, credential_revision text, method text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.account_id, c.auth_user_id, c.credential_revision, p_kind || '_password'
  FROM tnm_private.auth_v5_primary_password_grants(p_kind || '_password', p_identifier) c
  WHERE c.role = p_role AND (c.role IN ('learner', 'tutor') OR c.password_record IS NOT NULL)

  UNION ALL

  -- An eligible customer role can recover its UID credential using a verified
  -- primary contact even when that contact has no password grant for the role.
  SELECT u.id, u.auth_user_id, s.credential_revision::text, p_kind || '_password'
  FROM auth.users a
  JOIN public.users u ON u.auth_user_id = a.id
  JOIN tnm_private.account_auth_state s ON s.account_id = u.id
  WHERE u.role::text = p_role AND u.role IN ('learner', 'tutor') AND u.status = 'active'
    AND (s.legacy_phone_exempt OR a.phone_confirmed_at IS NOT NULL)
    AND (
      (p_kind = 'email' AND a.email_confirmed_at IS NOT NULL AND lower(a.email) = lower(p_identifier))
      OR (p_kind = 'phone' AND (a.email IS NULL OR a.email_confirmed_at IS NULL)
        AND a.phone_confirmed_at IS NOT NULL AND ltrim(a.phone, '+') = ltrim(p_identifier, '+'))
    )
    AND EXISTS (
      SELECT 1 FROM tnm_private.account_login_grants g
      WHERE g.account_id = u.id AND g.enabled AND tnm_private.auth_v5_grant_eligible(g.id, false)
    )
  LIMIT 1
$$;

DO $migration$
DECLARE
  definition text := pg_get_functiondef(
    'tnm_private.auth_v5_password_reset(uuid,uuid,bigint,text,uuid,text,text,text)'::regprocedure
  );
  old_predicate CONSTANT text := $old$tnm_private.auth_v5_primary_password_grants(p_method,p_identifier) WHERE account_id=p_account AND auth_user_id=p_uid
       AND (role IN ('learner','tutor') OR password_record IS NOT NULL)$old$;
BEGIN
  IF strpos(definition, old_predicate) = 0 THEN
    RAISE EXCEPTION 'Unexpected password reset recovery eligibility predicate';
  END IF;
  EXECUTE replace(definition, old_predicate, $new$
    tnm_private.auth_v5_recovery_target(
      CASE p_method WHEN 'email_password' THEN 'email' WHEN 'phone_password' THEN 'phone' END,
      p_identifier,
      (SELECT u.role::text FROM public.users u WHERE u.id = p_account)
    ) WHERE account_id = p_account AND auth_user_id = p_uid$new$);
END
$migration$;

COMMIT;
