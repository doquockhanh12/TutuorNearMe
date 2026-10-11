BEGIN;
-- In flows connecting a tutor offering to a learner-created class, the target
-- learner-created class determines the price; tutor's separate offering price
-- is not a second price authority for the same application.
CREATE OR REPLACE FUNCTION public.enforce_fixed_commercial_offer_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE creator_fee bigint; creator_iso char(3);
BEGIN
  IF NEW.class_post_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO creator_fee,creator_iso
    FROM public.class_listing_prices WHERE class_post_id = NEW.class_post_id;
  ELSIF NEW.offering_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO creator_fee,creator_iso
    FROM public.class_listing_prices WHERE tutor_offering_id = NEW.offering_id;
  ELSE
    RAISE EXCEPTION 'Commercial offer must reference a creator-priced class';
  END IF;
  IF creator_fee IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM creator_fee
      OR NEW.currency IS DISTINCT FROM creator_iso THEN
    RAISE EXCEPTION 'Commercial offer must use the creating class owner fee';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_fixed_commercial_offer_fee() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_fixed_request_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE creator_fee bigint; creator_iso char(3);
BEGIN
  IF NEW.class_post_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO creator_fee,creator_iso
    FROM public.class_listing_prices WHERE class_post_id = NEW.class_post_id;
  ELSIF NEW.offering_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO creator_fee,creator_iso
    FROM public.class_listing_prices WHERE tutor_offering_id = NEW.offering_id;
  ELSE
    RAISE EXCEPTION 'Tutoring request must reference a creator-priced class';
  END IF;
  IF creator_fee IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM creator_fee
      OR NEW.currency IS DISTINCT FROM creator_iso THEN
    RAISE EXCEPTION 'Tutoring request must use the creating class owner fee';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_fixed_request_fee() FROM PUBLIC, anon, authenticated, service_role;
COMMIT;;
