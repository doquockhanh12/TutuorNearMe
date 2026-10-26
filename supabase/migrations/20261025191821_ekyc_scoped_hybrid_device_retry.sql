-- Owner-authorized, single-tester Staging allowance; all identity proofs and cooldowns remain required.
DO $ops$
DECLARE original text; patched text;
BEGIN
  original:=pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);
  IF md5(original)<>'f642cebc7e30cc51c1ef04d4b6c97bc8' THEN RAISE EXCEPTION 'Unexpected eKYC definition'; END IF;
  patched:=replace(original,'>=v_policy.max_attempts','>=(CASE WHEN p_actor=''65d53b6f-3af3-4221-a0f9-30dd6300c34c''::uuid AND clock_timestamp()<timestamptz ''2026-10-25 19:49:03.972573+00'' THEN 10 ELSE v_policy.max_attempts END)');
  IF patched=original THEN RAISE EXCEPTION 'Retry-limit target missing'; END IF;
  EXECUTE patched;
END $ops$;
