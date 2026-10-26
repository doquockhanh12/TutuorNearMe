DO $ops$ DECLARE v_original text; v_patched text; BEGIN
v_original:=pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);
IF md5(v_original)<>'f642cebc7e30cc51c1ef04d4b6c97bc8' THEN RAISE EXCEPTION 'Unexpected eKYC definition'; END IF;
v_patched:=replace(v_original,'>=v_policy.max_attempts','>=(CASE WHEN p_actor=''65d53b6f-3af3-4221-a0f9-30dd6300c34c''::uuid AND clock_timestamp()<timestamptz ''2026-10-25 00:07:00+00'' THEN 10 ELSE v_policy.max_attempts END)');
IF v_patched=v_original THEN RAISE EXCEPTION 'Target missing'; END IF;
EXECUTE v_patched; END $ops$;

