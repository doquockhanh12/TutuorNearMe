BEGIN;
CREATE TABLE public.class_listing_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_post_id uuid UNIQUE REFERENCES public.class_posts(id) ON DELETE RESTRICT,
  tutor_offering_id uuid UNIQUE REFERENCES public.tutor_offerings(id) ON DELETE RESTRICT,
  fee_per_session_minor bigint NOT NULL CHECK (fee_per_session_minor > 0),
  currency char(3) NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT class_listing_prices_exactly_one_owner_ck CHECK (
    (class_post_id IS NOT NULL) <> (tutor_offering_id IS NOT NULL)
  )
);
COMMENT ON TABLE public.class_listing_prices IS
  'Canonical immutable listed tuition for learner-created class_posts and tutor-created tutor_offerings. Financial transaction fee snapshots remain separate.';
CREATE FUNCTION public.guard_class_listing_price_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Listed class tuition is immutable; create a new listing to change tuition';
END;
$$;
CREATE TRIGGER class_listing_prices_immutable_trg
BEFORE UPDATE OR DELETE ON public.class_listing_prices
FOR EACH ROW EXECUTE FUNCTION public.guard_class_listing_price_immutable();
CREATE FUNCTION public.guard_class_listing_price_truncate()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Canonical class tuition cannot be truncated';
END;
$$;
CREATE TRIGGER class_listing_prices_truncate_trg
BEFORE TRUNCATE ON public.class_listing_prices
FOR EACH STATEMENT EXECUTE FUNCTION public.guard_class_listing_price_truncate();
ALTER TABLE public.class_listing_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_listing_prices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.class_listing_prices FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_class_listing_price_immutable() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.guard_class_listing_price_truncate() FROM PUBLIC, anon, authenticated, service_role;
COMMIT;;
