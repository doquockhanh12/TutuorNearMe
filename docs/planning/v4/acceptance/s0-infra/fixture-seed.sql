-- Synthetic fixtures loaded only by the loopback S0 harness.
WITH fixtures AS MATERIALIZED (
  SELECT app_role, sequence,
    md5('tnm-s0-auth-' || app_role || '-' || sequence)::uuid AS auth_id,
    md5('tnm-s0-account-' || app_role || '-' || sequence)::uuid AS account_id,
    's0_' || app_role || '_' || sequence AS username,
    's0-' || app_role || '-' || sequence || '@example.invalid' AS email
  FROM unnest(ARRAY['learner', 'tutor', 'admin', 'super_admin']::text[]) AS roles(app_role)
  CROSS JOIN generate_series(1, 2) AS numbers(sequence)
  WHERE app_role <> 'super_admin' OR sequence = 1
), imported AS (
  INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
  SELECT auth_id, 'authenticated', 'authenticated', email, '2030-01-05T00:00:00Z',
    '2030-01-05T00:00:00Z', '2030-01-05T00:00:00Z'
  FROM fixtures
  RETURNING id
)
INSERT INTO public.users (id, auth_user_id, username, email, full_name, display_name, role, status,
                          email_verified_at, created_at, updated_at)
SELECT account_id, auth_id, username, email, 'S0 fixture ' || app_role || ' ' || sequence,
  'S0 fixture ' || app_role || ' ' || sequence,
  app_role, 'active', '2030-01-05T00:00:00Z', '2030-01-05T00:00:00Z', '2030-01-05T00:00:00Z'
FROM fixtures INNER JOIN imported ON imported.id = fixtures.auth_id;
