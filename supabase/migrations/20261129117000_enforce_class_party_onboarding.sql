BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION tnm_private.class_party_onboarding_ready(p_account uuid,p_role text,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_account AND u.role=p_role AND u.status='active')
    AND (
      (p_role='learner' AND EXISTS (
        SELECT 1 FROM tnm_private.learner_student_declaration_for_admission(p_account) d
        WHERE d.current_catalog_valid
      ))
      OR (p_role='tutor' AND EXISTS (
        SELECT 1 FROM public.tutor_profiles t
        JOIN tnm_private.tutor_occupations o ON o.tutor_id=t.id
        LEFT JOIN tnm_private.school_catalog s ON s.id=o.school_id AND s.status='active'
        WHERE t.user_id=p_account AND CASE o.kind
          WHEN 'student' THEN o.major ~ '[^[:space:]]'
            AND s.school_levels && ARRAY['UNIVERSITY','COLLEGE']
          WHEN 'university_lecturer' THEN o.expertise ~ '[^[:space:]]'
            AND 'UNIVERSITY'=ANY(s.school_levels)
          WHEN 'school_teacher' THEN cardinality(o.assigned_subjects)>0
            AND NOT EXISTS (SELECT 1 FROM unnest(o.assigned_subjects) AS a(subject)
                            WHERE subject IS NULL OR subject !~ '[^[:space:]]')
            AND s.school_levels && ARRAY['PRIMARY','LOWER_SECONDARY','UPPER_SECONDARY']
          WHEN 'other' THEN o.occupation_name ~ '[^[:space:]]' AND o.workplace_name ~ '[^[:space:]]'
          ELSE false
        END
      ))
    )
    AND (
      SELECT count(*)=2 AND count(item->>'acceptanceId')=2
      FROM jsonb_array_elements(tnm_private.class_participant_role_documents(p_account,p_role,p_at)) item
    )
$$;

CREATE FUNCTION tnm_private.assert_class_party_onboarding(p_account uuid,p_role text,p_at timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NOT tnm_private.class_party_onboarding_ready(p_account,p_role,p_at) THEN
    RAISE EXCEPTION 'Class party declarations and current role documents are required' USING ERRCODE='TE008';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.frozen_class_legal_state_valid(p_request uuid,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE r.id=p_request
      AND tnm_private.class_party_onboarding_ready(r.learner_id,'learner',p_at)
      AND tnm_private.class_party_onboarding_ready(t.user_id,'tutor',p_at)
      AND NOT EXISTS (
        SELECT 1 FROM tnm_private.class_participant_legal_snapshots s
        WHERE s.request_id=r.id AND s.participants IS DISTINCT FROM tnm_private.class_participant_legal_state(r.id,p_at)
      )
  )
$$;

CREATE FUNCTION tnm_private.guard_class_publication_onboarding()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; actor_role text; checked_at timestamptz;
BEGIN
  IF TG_TABLE_NAME='class_posts' THEN
    IF OLD.moderation_status IS NOT DISTINCT FROM NEW.moderation_status THEN RETURN NEW; END IF;
    actor:=NEW.learner_id;
    actor_role:='learner';
  ELSE
    IF TG_OP='UPDATE' AND OLD.status='active' THEN RETURN NEW; END IF;
    SELECT user_id INTO STRICT actor FROM public.tutor_profiles WHERE id=NEW.tutor_id;
    actor_role:='tutor';
  END IF;
  PERFORM 1 FROM public.users WHERE id=actor FOR UPDATE;
  PERFORM tnm_private.lock_class_legal_reference_data();
  checked_at:=clock_timestamp();
  PERFORM tnm_private.assert_class_party_onboarding(actor,actor_role,checked_at);
  RETURN NEW;
END $$;

CREATE TRIGGER class_post_publication_onboarding
  BEFORE UPDATE OF moderation_status ON public.class_posts FOR EACH ROW
  WHEN (NEW.status='open' AND NEW.moderation_status='approved')
  EXECUTE FUNCTION tnm_private.guard_class_publication_onboarding();
CREATE TRIGGER tutor_offering_publication_onboarding
  BEFORE INSERT OR UPDATE OF status ON public.tutor_offerings FOR EACH ROW
  WHEN (NEW.status='active') EXECUTE FUNCTION tnm_private.guard_class_publication_onboarding();

DO $patch$
DECLARE definition text; anchor text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.guard_tutor_new_obligation()'::regprocedure),chr(13),'');
  anchor:='  IF tutor_user IS NOT NULL THEN';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected class insertion onboarding gate';
  END IF;
  EXECUTE replace(definition,anchor,$insert$  IF TG_TABLE_NAME='class_posts' THEN
    PERFORM tnm_private.lock_class_legal_reference_data();
    PERFORM tnm_private.assert_class_party_onboarding(learner_user,'learner',clock_timestamp());
  END IF;
$insert$ || anchor);

  definition:=replace(pg_get_functiondef('tnm_private.assert_new_class_identity(uuid,uuid)'::regprocedure),chr(13),'');
  anchor:='  IF tnm_private.new_class_school_conflict(p_learner,p_tutor) THEN';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected class eligibility gate';
  END IF;
  EXECUTE replace(definition,anchor,$insert$  PERFORM tnm_private.lock_class_legal_reference_data();
  PERFORM tnm_private.assert_class_party_onboarding(p_learner,'learner',clock_timestamp());
  PERFORM tnm_private.assert_class_party_onboarding(p_tutor,'tutor',clock_timestamp());
$insert$ || anchor);
END $patch$;

REVOKE ALL ON FUNCTION tnm_private.class_party_onboarding_ready(uuid,text,timestamptz),
  tnm_private.assert_class_party_onboarding(uuid,text,timestamptz),tnm_private.guard_class_publication_onboarding()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

COMMIT;
