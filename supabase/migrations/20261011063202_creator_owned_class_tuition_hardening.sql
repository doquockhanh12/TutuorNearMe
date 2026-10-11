BEGIN;

-- Preconditions: the three reviewed cloud tuition migrations must already exist.
DO $$
BEGIN
  IF to_regclass('public.class_listing_prices') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.class_posts'::regclass
                    AND conname = 'class_posts_creator_fixed_fee_only_ck') THEN
    RAISE EXCEPTION 'Apply the reviewed creator-owned tuition prerequisites first; do not replace them';
  END IF;
END;
$$;

-- Preserve historical values, but they are no longer a price authority.
ALTER TABLE public.tutor_subjects ALTER COLUMN fee_per_session_minor DROP NOT NULL;
COMMENT ON COLUMN public.tutor_subjects.fee_per_session_minor IS
  'Legacy only. New teaching subject registrations have no price; class_listing_prices is authoritative.';

CREATE FUNCTION public.guard_retired_subject_tuition()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.fee_per_session_minor IS NOT NULL THEN
      RAISE EXCEPTION 'Subjects do not define tuition';
    END IF;
  ELSIF NEW.fee_per_session_minor IS DISTINCT FROM OLD.fee_per_session_minor THEN
    RAISE EXCEPTION 'Historical subject tuition is read-only and has no pricing authority';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tutor_subjects_retired_tuition_trg BEFORE INSERT OR UPDATE ON public.tutor_subjects
FOR EACH ROW EXECUTE FUNCTION public.guard_retired_subject_tuition();

-- The owner cannot be swapped to circumvent an immutable listed fee.
CREATE FUNCTION public.guard_tutor_class_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.tutor_id IS DISTINCT FROM OLD.tutor_id OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Tutor class creator/currency is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tutor_offerings_creator_guard_trg BEFORE UPDATE ON public.tutor_offerings
FOR EACH ROW EXECUTE FUNCTION public.guard_tutor_class_owner();

CREATE FUNCTION public.validate_creator_price_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE owner_currency char(3); owner_fee bigint;
BEGIN
  IF NEW.class_post_id IS NOT NULL THEN
    SELECT currency, budget_min_minor INTO owner_currency, owner_fee
      FROM public.class_posts WHERE id = NEW.class_post_id FOR UPDATE;
    IF NOT FOUND OR owner_fee IS DISTINCT FROM NEW.fee_per_session_minor THEN
      RAISE EXCEPTION 'Canonical learner tuition must match the creator listing';
    END IF;
  ELSE
    SELECT currency INTO owner_currency FROM public.tutor_offerings
      WHERE id = NEW.tutor_offering_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tutor class does not exist'; END IF;
  END IF;
  IF owner_currency IS DISTINCT FROM NEW.currency THEN RAISE EXCEPTION 'Class currency mismatch'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER class_listing_prices_owner_validation_trg BEFORE INSERT ON public.class_listing_prices
FOR EACH ROW EXECUTE FUNCTION public.validate_creator_price_insert();

-- Read current state at deferred execution, rather than a stale intermediate NEW row.
CREATE OR REPLACE FUNCTION public.require_tutor_class_price_on_publish()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.tutor_offerings o WHERE o.id = NEW.id AND o.status = 'active')
     AND NOT EXISTS (SELECT 1 FROM public.class_listing_prices p WHERE p.tutor_offering_id = NEW.id) THEN
    RAISE EXCEPTION 'Tutor-created class requires a fixed creator-set fee before activation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION public.guard_class_price_snapshots()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_TABLE_NAME = 'tutoring_requests' THEN
    IF ROW(NEW.fee_per_session_minor, NEW.currency, NEW.learner_id, NEW.tutor_id, NEW.source_type,
           NEW.class_post_id, NEW.offering_id, NEW.class_application_id, NEW.commercial_offer_id)
       IS DISTINCT FROM
       ROW(OLD.fee_per_session_minor, OLD.currency, OLD.learner_id, OLD.tutor_id, OLD.source_type,
           OLD.class_post_id, OLD.offering_id, OLD.class_application_id, OLD.commercial_offer_id) THEN
      RAISE EXCEPTION 'Request financial/source snapshot is immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'class_applications' THEN
    IF ROW(NEW.class_post_id, NEW.tutor_id, NEW.proposed_fee_minor, NEW.currency, NEW.platform_fee_bps_snapshot, NEW.offering_id)
       IS DISTINCT FROM ROW(OLD.class_post_id, OLD.tutor_id, OLD.proposed_fee_minor, OLD.currency, OLD.platform_fee_bps_snapshot, OLD.offering_id) THEN
      RAISE EXCEPTION 'Application accepts a fixed class; it cannot counteroffer';
    END IF;
  ELSIF TG_TABLE_NAME = 'commercial_offers' THEN
    IF ROW(NEW.class_post_id, NEW.offering_id, NEW.fee_per_session_minor, NEW.currency,
           NEW.tutor_user_id, NEW.learner_user_id, NEW.source_message_id, NEW.conversation_id)
       IS DISTINCT FROM ROW(OLD.class_post_id, OLD.offering_id, OLD.fee_per_session_minor, OLD.currency,
           OLD.tutor_user_id, OLD.learner_user_id, OLD.source_message_id, OLD.conversation_id) THEN
      RAISE EXCEPTION 'Commercial invitation cannot change its class/price/participants';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER tutoring_requests_price_snapshot_trg BEFORE UPDATE ON public.tutoring_requests
FOR EACH ROW EXECUTE FUNCTION public.guard_class_price_snapshots();
CREATE TRIGGER class_applications_price_snapshot_trg BEFORE UPDATE ON public.class_applications
FOR EACH ROW EXECUTE FUNCTION public.guard_class_price_snapshots();
CREATE TRIGGER commercial_offers_price_snapshot_trg BEFORE UPDATE ON public.commercial_offers
FOR EACH ROW EXECUTE FUNCTION public.guard_class_price_snapshots();

CREATE FUNCTION public.guard_lesson_price_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE request_fee bigint; request_currency char(3);
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT fee_per_session_minor, currency INTO request_fee, request_currency
    FROM public.tutoring_requests WHERE id = NEW.request_id;
    IF NOT FOUND OR ROW(NEW.fee_per_session_minor, NEW.currency)
       IS DISTINCT FROM ROW(request_fee, request_currency) THEN
      RAISE EXCEPTION 'Lesson must snapshot the exact accepted request tuition';
    END IF;
  ELSIF ROW(NEW.request_id, NEW.learner_id, NEW.tutor_id, NEW.fee_per_session_minor, NEW.currency)
        IS DISTINCT FROM ROW(OLD.request_id, OLD.learner_id, OLD.tutor_id, OLD.fee_per_session_minor, OLD.currency) THEN
    RAISE EXCEPTION 'Lesson financial snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lessons_price_snapshot_trg BEFORE INSERT OR UPDATE ON public.lessons
FOR EACH ROW EXECUTE FUNCTION public.guard_lesson_price_snapshot();

-- No new PostgREST access, backend role or RLS bypass is granted by this migration.
REVOKE ALL ON FUNCTION public.guard_retired_subject_tuition(), public.guard_tutor_class_owner(),
  public.validate_creator_price_insert(), public.require_tutor_class_price_on_publish(),
  public.guard_class_price_snapshots(), public.guard_lesson_price_snapshot()
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
