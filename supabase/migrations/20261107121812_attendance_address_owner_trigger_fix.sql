BEGIN;
SET LOCAL lock_timeout='5s';
-- Table-specific records do not share learner_user_id. PostgreSQL need not
-- short-circuit AND before resolving a NEW record field; branch first.
CREATE OR REPLACE FUNCTION public.validate_private_address_owner_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE owner_id uuid; learner uuid;
BEGIN
 IF NEW.address_id IS NULL THEN RETURN NEW; END IF;
 SELECT user_id INTO owner_id FROM public.user_addresses WHERE id=NEW.address_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Address does not exist'; END IF;
 IF TG_TABLE_NAME IN ('class_posts','tutoring_requests') THEN
  learner:=NEW.learner_id;
 ELSIF TG_TABLE_NAME='commercial_offers' THEN
  learner:=NEW.learner_user_id;
 ELSE RAISE EXCEPTION 'Unsupported address owner table'; END IF;
 IF owner_id IS DISTINCT FROM learner THEN RAISE EXCEPTION 'Address must belong to the learner'; END IF;
 RETURN NEW;
END $$;
COMMIT;
