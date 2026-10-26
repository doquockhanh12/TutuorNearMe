BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Serialize new obligations with append-only no-show adjudication on participant users.
CREATE FUNCTION tnm_private.guard_tutor_new_obligation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tutor_user uuid; learner_user uuid;
BEGIN
 IF TG_TABLE_NAME='commercial_offers' THEN
  tutor_user:=NEW.tutor_user_id; learner_user:=NEW.learner_user_id;
 ELSE
  SELECT user_id INTO STRICT tutor_user FROM public.tutor_profiles WHERE id=NEW.tutor_id;
  IF TG_TABLE_NAME='class_applications' THEN
   SELECT learner_id INTO STRICT learner_user FROM public.class_posts WHERE id=NEW.class_post_id;
  ELSE learner_user:=NEW.learner_id; END IF;
 END IF;
 PERFORM 1 FROM public.users WHERE id IN(tutor_user,learner_user) ORDER BY id FOR UPDATE;
 IF NOT tnm_private.tutor_new_class_allowed(tutor_user) THEN
  RAISE EXCEPTION 'Tutor cannot take new teaching obligations' USING ERRCODE='TE001';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION tnm_private.guard_tutor_new_obligation() FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE TRIGGER aa_tutor_new_obligation BEFORE INSERT ON public.tutoring_requests
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();
CREATE TRIGGER aa_tutor_new_obligation BEFORE INSERT ON public.class_applications
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();
CREATE TRIGGER aa_tutor_new_obligation BEFORE INSERT ON public.commercial_offers
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();
CREATE TRIGGER aa_tutor_new_obligation BEFORE INSERT ON public.confirmed_schedule_slots
 FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();

COMMIT;
