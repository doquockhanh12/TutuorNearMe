DO $allowance$
DECLARE
  v_definition text;
  v_issued_at timestamptz := clock_timestamp();
  v_expires_at timestamptz;
  v_old_start constant text := '2026-10-26 12:06:35.962367+00';
  v_old_end constant text := '2026-10-26 22:06:35.962367+00';
  v_new_start text;
  v_new_end text;
  v_count_start integer;
  v_count_end integer;
BEGIN
  v_expires_at := v_issued_at + interval '5 hours';
  v_definition := pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);

  v_count_start := (length(v_definition) - length(replace(v_definition, v_old_start, ''))) / length(v_old_start);
  v_count_end := (length(v_definition) - length(replace(v_definition, v_old_end, ''))) / length(v_old_end);
  IF v_count_start <> 1 OR v_count_end <> 3
     OR position('65d53b6f-3af3-4221-a0f9-30dd6300c34c' in v_definition) = 0
     OR position('THEN 30 ELSE v_policy.max_attempts END' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Existing scoped allowance does not match expected definition; refusing update';
  END IF;
  v_new_start := to_char(v_issued_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00';
  v_new_end := to_char(v_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00';

  -- Replace only the two expiry/window constants for the pre-existing single-user allowance.
  -- Preserve the rest of the function, including normal rate limits and all verification logic.
  v_definition := replace(replace(v_definition, v_old_start, v_new_start), v_old_end, v_new_end);
  EXECUTE v_definition;
END
$allowance$;
