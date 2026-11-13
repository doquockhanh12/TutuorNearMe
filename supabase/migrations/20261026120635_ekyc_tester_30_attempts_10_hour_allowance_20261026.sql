-- Staging-only, single tester: 30 new session starts during a 10-hour allowance.
-- Keep all historical sessions/evidence/audit, and restore the default policy automatically after expiry.
DO $ops$
DECLARE
  v_existing text;
  v_patched text;
  v_start timestamptz := clock_timestamp();
  v_old_start constant text := '2026-10-26 10:50:48.705931+00';
  v_old_end constant text := '2026-10-26 11:50:48.705931+00';
  v_new_start text;
  v_new_end text;
BEGIN
  v_existing := pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);
  IF md5(v_existing) <> 'cfa22f4eff071e6f0924cc9caa62c001' THEN
    RAISE EXCEPTION 'Unexpected eKYC start function; refusal to change quota';
  END IF;
  IF (length(v_existing)-length(replace(v_existing,v_old_start,'')))/length(v_old_start) <> 1
    OR (length(v_existing)-length(replace(v_existing,v_old_end,'')))/length(v_old_end) <> 3
    OR (length(v_existing)-length(replace(v_existing,'THEN 20 ELSE v_policy.max_attempts END','')))/length('THEN 20 ELSE v_policy.max_attempts END') <> 1
    OR position('65d53b6f-3af3-4221-a0f9-30dd6300c34c' IN v_existing)=0
  THEN
    RAISE EXCEPTION 'Unexpected scope/old allowance; refusal to change quota';
  END IF;
  v_new_start := to_char(v_start AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US')||'+00';
  v_new_end := to_char((v_start + interval '10 hours') AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US')||'+00';
  v_patched := replace(v_existing,v_old_start,v_new_start);
  v_patched := replace(v_patched,v_old_end,v_new_end);
  v_patched := replace(v_patched,'THEN 20 ELSE v_policy.max_attempts END','THEN 30 ELSE v_policy.max_attempts END');
  IF v_patched=v_existing THEN RAISE EXCEPTION 'No patch produced'; END IF;
  EXECUTE v_patched;
END
$ops$;
