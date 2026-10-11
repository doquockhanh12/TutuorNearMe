BEGIN;
-- Learner-created class: one fixed fee, never negotiable.
ALTER TABLE public.class_posts
  ADD CONSTRAINT class_posts_creator_fixed_fee_only_ck
  CHECK (budget_mode = 'fixed' AND budget_min_minor IS NOT NULL
         AND budget_min_minor > 0 AND budget_max_minor = budget_min_minor
         AND allow_negotiation = false);

CREATE FUNCTION public.enforce_creator_class_price()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE listed_fee bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.class_listing_prices
      (class_post_id, fee_per_session_minor, currency)
    VALUES (NEW.id, NEW.budget_min_minor, NEW.currency);
    RETURN NEW;
  END IF;
  IF ROW(NEW.budget_mode, NEW.budget_min_minor, NEW.budget_max_minor,
         NEW.allow_negotiation, NEW.currency, NEW.learner_id)
     IS DISTINCT FROM
     ROW(OLD.budget_mode, OLD.budget_min_minor, OLD.budget_max_minor,
         OLD.allow_negotiation, OLD.currency, OLD.learner_id) THEN
     RAISE EXCEPTION 'Published class creator/fee/currency is immutable';
  END IF;
  SELECT fee_per_session_minor INTO listed_fee
  FROM public.class_listing_prices WHERE class_post_id = NEW.id;
  IF listed_fee IS DISTINCT FROM NEW.budget_min_minor THEN
    RAISE EXCEPTION 'Class fee must match the creator-owned price';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_creator_class_price() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER class_posts_creator_price_insert_trg
AFTER INSERT ON public.class_posts
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_class_price();
CREATE TRIGGER class_posts_creator_price_update_trg
BEFORE UPDATE ON public.class_posts
FOR EACH ROW EXECUTE FUNCTION public.enforce_creator_class_price();

-- Tutor-created offerings: draft is allowed, but publishing without its own price is not.
CREATE FUNCTION public.require_tutor_class_price_on_publish()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE listed_fee bigint;
BEGIN
  IF NEW.status = 'active' THEN
    SELECT p.fee_per_session_minor INTO listed_fee
    FROM public.class_listing_prices p
    WHERE p.tutor_offering_id = NEW.id;
    IF listed_fee IS NULL THEN
      RAISE EXCEPTION 'Tutor-created class requires a fixed creator-set fee before activation';
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.require_tutor_class_price_on_publish() FROM PUBLIC, anon, authenticated, service_role;
CREATE CONSTRAINT TRIGGER tutor_offerings_publish_requires_price_trg
AFTER INSERT OR UPDATE OF status ON public.tutor_offerings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.require_tutor_class_price_on_publish();

-- A tutor applying to a learner-created class cannot propose a different tuition.
CREATE FUNCTION public.enforce_fixed_class_application_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE price bigint; iso char(3);
BEGIN
  SELECT fee_per_session_minor, currency INTO price, iso
  FROM public.class_listing_prices WHERE class_post_id = NEW.class_post_id;
  IF price IS NULL
     OR NEW.proposed_fee_minor IS DISTINCT FROM price
     OR NEW.currency IS DISTINCT FROM iso THEN
    RAISE EXCEPTION 'Application must accept the exact fee set by class creator';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_fixed_class_application_fee() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER class_applications_fixed_creator_fee_trg
BEFORE INSERT OR UPDATE OF class_post_id, proposed_fee_minor, currency
ON public.class_applications
FOR EACH ROW EXECUTE FUNCTION public.enforce_fixed_class_application_fee();

-- Chat commercial offers must use an existing creator-defined class fee.
CREATE FUNCTION public.enforce_fixed_commercial_offer_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE price bigint; iso char(3);
BEGIN
  IF (NEW.class_post_id IS NOT NULL) = (NEW.offering_id IS NOT NULL) THEN
    -- Existing flows can reference both, only if their immutable prices agree.
    IF NEW.class_post_id IS NULL THEN
      RAISE EXCEPTION 'Commercial offers require a creator-priced class';
    END IF;
    PERFORM 1 FROM public.class_listing_prices
    WHERE class_post_id = NEW.class_post_id
      AND fee_per_session_minor = NEW.fee_per_session_minor
      AND currency = NEW.currency;
    IF NOT FOUND THEN RAISE EXCEPTION 'Offer fee differs from learner class price'; END IF;
    PERFORM 1 FROM public.class_listing_prices
    WHERE tutor_offering_id = NEW.offering_id
      AND fee_per_session_minor = NEW.fee_per_session_minor
      AND currency = NEW.currency;
    IF NOT FOUND THEN RAISE EXCEPTION 'Offer fee differs from tutor class price'; END IF;
  ELSIF NEW.class_post_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO price,iso
    FROM public.class_listing_prices WHERE class_post_id = NEW.class_post_id;
    IF price IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM price OR NEW.currency IS DISTINCT FROM iso THEN
      RAISE EXCEPTION 'Offer must use learner creator fee';
    END IF;
  ELSE
    SELECT fee_per_session_minor,currency INTO price,iso
    FROM public.class_listing_prices WHERE tutor_offering_id = NEW.offering_id;
    IF price IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM price OR NEW.currency IS DISTINCT FROM iso THEN
      RAISE EXCEPTION 'Offer must use tutor creator fee';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_fixed_commercial_offer_fee() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER commercial_offers_fixed_creator_fee_trg
BEFORE INSERT OR UPDATE OF class_post_id, offering_id, fee_per_session_minor, currency
ON public.commercial_offers
FOR EACH ROW EXECUTE FUNCTION public.enforce_fixed_commercial_offer_fee();

-- Requests must match the fee of a source class, never client-supplied independent pricing.
CREATE FUNCTION public.enforce_fixed_request_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE learner_fee bigint; tutor_fee bigint; learner_iso char(3); tutor_iso char(3);
BEGIN
  IF NEW.class_post_id IS NULL AND NEW.offering_id IS NULL THEN
    RAISE EXCEPTION 'Tutoring request must reference a creator-priced class';
  END IF;
  IF NEW.class_post_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO learner_fee,learner_iso
    FROM public.class_listing_prices WHERE class_post_id=NEW.class_post_id;
    IF learner_fee IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM learner_fee OR NEW.currency IS DISTINCT FROM learner_iso THEN
      RAISE EXCEPTION 'Request fee must equal learner creator fee';
    END IF;
  END IF;
  IF NEW.offering_id IS NOT NULL THEN
    SELECT fee_per_session_minor,currency INTO tutor_fee,tutor_iso
    FROM public.class_listing_prices WHERE tutor_offering_id=NEW.offering_id;
    IF tutor_fee IS NULL OR NEW.fee_per_session_minor IS DISTINCT FROM tutor_fee OR NEW.currency IS DISTINCT FROM tutor_iso THEN
      RAISE EXCEPTION 'Request fee must equal tutor creator fee';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_fixed_request_fee() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER tutoring_requests_fixed_creator_fee_trg
BEFORE INSERT OR UPDATE OF class_post_id, offering_id, fee_per_session_minor, currency
ON public.tutoring_requests
FOR EACH ROW EXECUTE FUNCTION public.enforce_fixed_request_fee();

COMMIT;;
