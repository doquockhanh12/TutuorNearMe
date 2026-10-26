-- Close the device-test allowance without deleting cases, evidence, receipts or audit history.
DO $ops$
DECLARE restored text;
BEGIN
  restored:=replace(pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure),
    '>=(CASE WHEN p_actor=''65d53b6f-3af3-4221-a0f9-30dd6300c34c''::uuid AND clock_timestamp()<timestamptz ''2026-10-25 19:49:03.972573+00'' THEN 10 ELSE v_policy.max_attempts END)',
    '>=v_policy.max_attempts');
  IF md5(restored)<>'f642cebc7e30cc51c1ef04d4b6c97bc8' THEN RAISE EXCEPTION 'Unexpected eKYC definition; refusing restoration'; END IF;
  EXECUTE restored;
END $ops$;
