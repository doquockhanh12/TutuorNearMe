BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rewards_review_at(p_qualified_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT min(day::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
  FROM (SELECT extract(year FROM p_qualified_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS review_year) base
  CROSS JOIN LATERAL (
    VALUES (make_date(base.review_year, 1, 1)), (make_date(base.review_year, 3, 1)),
           (make_date(base.review_year, 6, 1)), (make_date(base.review_year, 9, 1)),
           (make_date(base.review_year + 1, 1, 1))
  ) review(day)
  WHERE day::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' >= p_qualified_at;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_allocation(p_fee numeric, p_rate_bps integer)
RETURNS TABLE(reward_hundredths numeric, donation_hundredths numeric, retained_hundredths numeric)
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF p_fee IS NULL OR p_fee IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) OR p_fee < 0 OR p_fee <> trunc(p_fee)
     OR (p_fee > 0 AND p_rate_bps IS NULL) OR p_rate_bps NOT BETWEEN 3000 AND 8000 THEN
    RAISE EXCEPTION 'Invalid Rewards V2 fee or rate' USING ERRCODE = '22023';
  END IF;
  reward_hundredths := least(round(p_fee * coalesce(p_rate_bps, 0) / 10000), 4000000000);
  donation_hundredths := round(p_fee * greatest(0, 5000 - coalesce(p_rate_bps, 5000)) / 10000);
  retained_hundredths := p_fee - reward_hundredths - donation_hundredths;
  RETURN NEXT;
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_max_exposure(p_fee numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  -- The upper tier has zero donation. Check the lower tier too: the cap and
  -- independent half-up rounding can make reward plus donation exceed that tier.
  SELECT max(reward_hundredths + donation_hundredths)
  FROM generate_series(3000, 4999) rate(bps)
  CROSS JOIN LATERAL tnm_private.tutor_rewards_allocation(p_fee, rate.bps)
  UNION ALL
  SELECT reward_hundredths + donation_hundredths
  FROM tnm_private.tutor_rewards_allocation(p_fee, 8000)
  ORDER BY 1 DESC LIMIT 1;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_uniform(p_size integer)
RETURNS integer LANGUAGE plpgsql VOLATILE STRICT SET search_path = pg_catalog AS $$
DECLARE bytes bytea; sample integer; upper_bound integer;
BEGIN
  IF p_size NOT BETWEEN 1 AND 65536 THEN
    RAISE EXCEPTION 'Invalid Rewards V2 draw range' USING ERRCODE = '22023';
  END IF;
  upper_bound := 65536 - mod(65536, p_size);
  LOOP
    -- The first two bytes of a random version-4 UUID are random; the version
    -- and variant bits are elsewhere. Rejection sampling avoids modulo bias.
    bytes := uuid_send(gen_random_uuid());
    sample := get_byte(bytes, 0) * 256 + get_byte(bytes, 1);
    EXIT WHEN sample < upper_bound;
  END LOOP;
  RETURN mod(sample, p_size);
END;
$$;

CREATE FUNCTION tnm_private.tutor_rewards_random_rate()
RETURNS TABLE(draw_group text, rate_bps integer) LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog AS $$
BEGIN
  IF tnm_private.tutor_rewards_uniform(100) < 95 THEN
    draw_group := 'standard';
    rate_bps := 3000 + tnm_private.tutor_rewards_uniform(2000);
  ELSE
    draw_group := 'high';
    rate_bps := 5000 + tnm_private.tutor_rewards_uniform(3001);
  END IF;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_rewards_review_at(timestamptz),
  tnm_private.tutor_rewards_allocation(numeric,integer), tnm_private.tutor_rewards_max_exposure(numeric),
  tnm_private.tutor_rewards_uniform(integer), tnm_private.tutor_rewards_random_rate()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
