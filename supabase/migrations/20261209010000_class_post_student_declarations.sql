BEGIN;
SET LOCAL lock_timeout = '5s';

-- The post is assigned a server-generated ID before its create trigger checks the declaration.
ALTER TABLE public.class_posts ADD CONSTRAINT class_posts_id_learner_unique UNIQUE (id, learner_id);
CREATE TABLE tnm_private.class_post_student_declarations (
  class_post_id uuid PRIMARY KEY,
  learner_id uuid NOT NULL,
  declaration jsonb NOT NULL CHECK (jsonb_typeof(declaration) = 'object'),
  education_level_id uuid REFERENCES public.education_levels(id) ON DELETE RESTRICT,
  school_id uuid REFERENCES tnm_private.school_catalog(id) ON DELETE RESTRICT,
  registrant_name text NOT NULL CHECK (registrant_name ~ '[^[:space:]]'),
  declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (class_post_id, learner_id) REFERENCES public.class_posts(id, learner_id)
    ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE tnm_private.class_post_student_declarations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_post_student_declarations
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.validate_learner_student_declaration(p_profile jsonb)
RETURNS tnm_private.learner_student_profiles
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  draft tnm_private.learner_student_profiles;
  level_group text;
  school_levels text[];
BEGIN
  IF jsonb_typeof(p_profile) IS DISTINCT FROM 'object'
    OR p_profile - ARRAY['fullName', 'ageCategory', 'schoolAttendance', 'educationLevelId', 'schoolId',
      'authorizedToEnroll', 'voluntaryParticipation', 'guardianConsent'] <> '{}'::jsonb
    OR jsonb_typeof(p_profile->'fullName') IS DISTINCT FROM 'string'
    OR coalesce(p_profile->>'ageCategory', '') NOT IN ('adult', 'minor')
    OR coalesce(p_profile->>'schoolAttendance', '') NOT IN ('enrolled', 'not_enrolled')
    OR p_profile->'authorizedToEnroll' IS DISTINCT FROM 'true'::jsonb
    OR p_profile->'voluntaryParticipation' IS DISTINCT FROM 'true'::jsonb
    OR (p_profile->>'ageCategory' = 'minor' AND p_profile->'guardianConsent' IS DISTINCT FROM 'true'::jsonb)
    OR (p_profile->>'ageCategory' = 'adult' AND p_profile ? 'guardianConsent')
    OR (p_profile->>'schoolAttendance' = 'enrolled' AND NOT (p_profile ?& ARRAY['educationLevelId', 'schoolId']))
    OR (p_profile->>'schoolAttendance' = 'not_enrolled' AND p_profile ? 'schoolId')
  THEN RAISE EXCEPTION 'Student declarations are incomplete' USING ERRCODE = '22023'; END IF;

  draft.full_name := btrim(regexp_replace(p_profile->>'fullName', '[[:space:]]+', ' ', 'g'));
  draft.age_category := p_profile->>'ageCategory';
  draft.school_attendance := p_profile->>'schoolAttendance';
  draft.authorized_to_enroll := true;
  draft.voluntary_participation := true;
  draft.guardian_consent := (p_profile->>'guardianConsent')::boolean;
  IF char_length(draft.full_name) NOT BETWEEN 2 AND 150 THEN
    RAISE EXCEPTION 'Student name is invalid' USING ERRCODE = '22023';
  END IF;

  IF p_profile ? 'educationLevelId' THEN
    IF jsonb_typeof(p_profile->'educationLevelId') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Select an education level' USING ERRCODE = '22023';
    END IF;
    SELECT l.id, parent.code INTO draft.education_level_id, level_group
    FROM public.education_levels l LEFT JOIN public.education_levels parent ON parent.id = l.parent_id
    WHERE l.id = (p_profile->>'educationLevelId')::uuid AND l.is_active AND l.is_selectable FOR SHARE OF l;
    IF NOT FOUND THEN RAISE EXCEPTION 'Select an active education level' USING ERRCODE = '22023'; END IF;
  END IF;
  IF draft.school_attendance = 'enrolled' THEN
    IF jsonb_typeof(p_profile->'schoolId') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Select a school from the catalog' USING ERRCODE = '22023';
    END IF;
    SELECT s.id, s.school_levels INTO draft.school_id, school_levels FROM tnm_private.school_catalog s
    WHERE s.id = (p_profile->>'schoolId')::uuid AND s.status = 'active' FOR SHARE;
    IF NOT FOUND OR NOT tnm_private.student_level_matches_school(level_group, school_levels) THEN
      RAISE EXCEPTION 'Select an active school that offers the declared level' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN draft;
EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'Catalog reference is invalid' USING ERRCODE = '22023';
END $$;

CREATE OR REPLACE FUNCTION tnm_private.learner_student_profile_replace(p_actor uuid, p_profile jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  draft tnm_private.learner_student_profiles;
  saved_revision integer;
BEGIN
  PERFORM 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'learner' AND u.status = 'active' FOR UPDATE;
  IF NOT FOUND OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.learner_profiles lp WHERE lp.user_id = p_actor)
  THEN RAISE EXCEPTION 'Learner profile access denied' USING ERRCODE = '42501'; END IF;

  IF p_profile = 'null'::jsonb AND NOT EXISTS (
    SELECT 1 FROM tnm_private.learner_student_profiles p WHERE p.account_id = p_actor
  ) THEN RETURN; END IF;
  IF p_profile IS DISTINCT FROM 'null'::jsonb THEN
    draft := tnm_private.validate_learner_student_declaration(p_profile);
  END IF;

  INSERT INTO tnm_private.learner_student_profiles AS prior (
    account_id, full_name, age_category, school_attendance, education_level_id, school_id,
    authorized_to_enroll, voluntary_participation, guardian_consent
  ) VALUES (
    p_actor, draft.full_name, draft.age_category, draft.school_attendance, draft.education_level_id, draft.school_id,
    draft.authorized_to_enroll, draft.voluntary_participation, draft.guardian_consent
  ) ON CONFLICT (account_id) DO UPDATE SET
    full_name = EXCLUDED.full_name, age_category = EXCLUDED.age_category, school_attendance = EXCLUDED.school_attendance,
    education_level_id = EXCLUDED.education_level_id, school_id = EXCLUDED.school_id,
    authorized_to_enroll = EXCLUDED.authorized_to_enroll, voluntary_participation = EXCLUDED.voluntary_participation,
    guardian_consent = EXCLUDED.guardian_consent, revision = prior.revision + 1, updated_at = clock_timestamp()
  WHERE (prior.full_name, prior.age_category, prior.school_attendance, prior.education_level_id, prior.school_id,
    prior.authorized_to_enroll, prior.voluntary_participation, prior.guardian_consent)
    IS DISTINCT FROM (EXCLUDED.full_name, EXCLUDED.age_category, EXCLUDED.school_attendance, EXCLUDED.education_level_id,
      EXCLUDED.school_id, EXCLUDED.authorized_to_enroll, EXCLUDED.voluntary_participation, EXCLUDED.guardian_consent)
  RETURNING prior.revision INTO saved_revision;
  IF FOUND THEN
    INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (p_actor, 'learner.student_profile.changed', 'learner_profile', p_actor,
      jsonb_build_object('revision', saved_revision, 'cleared', draft.full_name IS NULL));
  END IF;
END $$;

CREATE FUNCTION tnm_private.prepare_class_post_student_declaration(p_actor uuid, p_post uuid, p_profile jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  registrant text;
  draft tnm_private.learner_student_profiles;
BEGIN
  IF p_actor IS NULL OR p_post IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Class post declaration access denied' USING ERRCODE = '42501'; END IF;
  SELECT u.legal_name INTO registrant FROM public.users u
  WHERE u.id = p_actor AND u.role = 'learner' AND u.status = 'active' AND u.identity_verification_status = 'verified'
    AND u.legal_name ~ '[^[:space:]]'
    AND EXISTS (SELECT 1 FROM public.learner_profiles l WHERE l.user_id = u.id)
  FOR UPDATE OF u;
  IF NOT FOUND OR tnm_private.auth_v5_role_pending(p_actor)
    THEN RAISE EXCEPTION 'Class post declaration access denied' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.class_posts WHERE id = p_post)
    THEN RAISE EXCEPTION 'Class post declaration must accompany a new post' USING ERRCODE = '23505'; END IF;

  PERFORM tnm_private.lock_class_legal_reference_data();
  draft := tnm_private.validate_learner_student_declaration(p_profile);
  INSERT INTO tnm_private.class_post_student_declarations(
    class_post_id, learner_id, declaration, education_level_id, school_id, registrant_name
  ) VALUES (
    p_post, p_actor,
    jsonb_strip_nulls(jsonb_build_object(
      'fullName', draft.full_name, 'ageCategory', draft.age_category, 'schoolAttendance', draft.school_attendance,
      'educationLevelId', draft.education_level_id, 'schoolId', draft.school_id,
      'authorizedToEnroll', draft.authorized_to_enroll, 'voluntaryParticipation', draft.voluntary_participation,
      'guardianConsent', draft.guardian_consent
    )),
    draft.education_level_id, draft.school_id, registrant
  );
END $$;

CREATE FUNCTION tnm_private.class_post_student_declaration_for_owner(p_actor uuid, p_post uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'learner' AND u.status = 'active')
  THEN RAISE EXCEPTION 'Class post declaration access denied' USING ERRCODE = '42501'; END IF;
  RETURN (
    SELECT jsonb_build_object('studentDeclaration', d.declaration, 'registrantName', d.registrant_name)
    FROM tnm_private.class_post_student_declarations d
    JOIN public.class_posts p ON p.id = d.class_post_id AND p.learner_id = d.learner_id
    WHERE d.class_post_id = p_post AND d.learner_id = p_actor
  );
END $$;

CREATE FUNCTION tnm_private.learner_student_profile_for_class(p_account uuid, p_post uuid)
RETURNS SETOF tnm_private.learner_student_profiles
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT d.learner_id, d.declaration->>'fullName', d.declaration->>'ageCategory', d.declaration->>'schoolAttendance',
    d.education_level_id, d.school_id, (d.declaration->>'authorizedToEnroll')::boolean,
    (d.declaration->>'voluntaryParticipation')::boolean, (d.declaration->>'guardianConsent')::boolean, 1, d.declared_at
  FROM tnm_private.class_post_student_declarations d WHERE d.class_post_id = p_post AND d.learner_id = p_account
  UNION ALL
  SELECT p.* FROM tnm_private.learner_student_profiles p
  WHERE p.account_id = p_account AND NOT EXISTS (
    SELECT 1 FROM tnm_private.class_post_student_declarations d WHERE d.class_post_id = p_post AND d.learner_id = p_account
  );
$$;

CREATE FUNCTION tnm_private.learner_student_declaration_for_admission(p_account uuid, p_post uuid)
RETURNS TABLE (
  declaration_revision integer, attendance text, education_level_id uuid, education_level_code text,
  submitted_school_id uuid, submitted_school_revision integer, canonical_school_id uuid,
  canonical_school_revision integer, current_catalog_valid boolean
) LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT p.revision, p.school_attendance, l.id, l.code::text, p.school_id, original.revision, s.id, s.revision,
    (p.education_level_id IS NULL OR coalesce(l.is_active AND l.is_selectable, false))
    AND (
      p.school_attendance = 'not_enrolled'
      OR (coalesce(s.status = 'active', false) AND tnm_private.student_level_matches_school(parent.code, s.school_levels))
    )
  FROM tnm_private.learner_student_profile_for_class(p_account, p_post) p
  LEFT JOIN public.education_levels l ON l.id = p.education_level_id
  LEFT JOIN public.education_levels parent ON parent.id = l.parent_id
  LEFT JOIN tnm_private.school_catalog original ON original.id = p.school_id
  LEFT JOIN tnm_private.school_catalog s ON s.id = tnm_private.school_catalog_resolve(p.school_id)
  WHERE p.full_name IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION tnm_private.learner_student_declaration_for_admission(p_account uuid)
RETURNS TABLE (
  declaration_revision integer, attendance text, education_level_id uuid, education_level_code text,
  submitted_school_id uuid, submitted_school_revision integer, canonical_school_id uuid,
  canonical_school_revision integer, current_catalog_valid boolean
) LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT * FROM tnm_private.learner_student_declaration_for_admission(p_account, NULL);
$$;

-- A renewal carries the original post through the linked requests, not through client terms.
CREATE FUNCTION tnm_private.resolve_class_post_source(p_post uuid, p_renewal uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH RECURSIVE original(id, class_post_id, renewal_proposal_id) AS (
    SELECT r.id, r.class_post_id, r.renewal_proposal_id
    FROM tnm_private.class_renewal_proposals p JOIN public.tutoring_requests r ON r.id = p.original_request_id
    WHERE p.id = p_renewal AND p_post IS NULL
    UNION
    SELECT r.id, r.class_post_id, r.renewal_proposal_id
    FROM original o JOIN tnm_private.class_renewal_proposals p ON p.id = o.renewal_proposal_id
    JOIN public.tutoring_requests r ON r.id = p.original_request_id
    WHERE o.class_post_id IS NULL
  )
  SELECT coalesce(p_post, (SELECT o.class_post_id FROM original o WHERE o.class_post_id IS NOT NULL));
$$;

CREATE FUNCTION tnm_private.request_class_post_source(p_request uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id)
  FROM public.tutoring_requests r WHERE r.id = p_request;
$$;

CREATE FUNCTION tnm_private.class_party_onboarding_prerequisites(p_account uuid, p_role text, p_at timestamptz, p_post uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_account AND u.role = p_role AND u.status = 'active')
    AND (
      (p_role = 'learner' AND EXISTS (
        SELECT 1 FROM tnm_private.learner_student_declaration_for_admission(p_account, p_post) d
        WHERE d.current_catalog_valid
      ))
      OR (p_role = 'tutor' AND EXISTS (
        SELECT 1 FROM public.tutor_profiles t
        JOIN tnm_private.tutor_occupations o ON o.tutor_id = t.id
        LEFT JOIN tnm_private.school_catalog s ON s.id = o.school_id AND s.status = 'active'
        WHERE t.user_id = p_account AND CASE o.kind
          WHEN 'student' THEN o.major ~ '[^[:space:]]' AND s.school_levels && ARRAY['UNIVERSITY', 'COLLEGE']
          WHEN 'university_lecturer' THEN o.expertise ~ '[^[:space:]]' AND 'UNIVERSITY' = ANY(s.school_levels)
          WHEN 'school_teacher' THEN cardinality(o.assigned_subjects) > 0
            AND NOT EXISTS (SELECT 1 FROM unnest(o.assigned_subjects) AS a(subject)
                            WHERE subject IS NULL OR subject !~ '[^[:space:]]')
            AND s.school_levels && ARRAY['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY']
          WHEN 'other' THEN o.occupation_name ~ '[^[:space:]]' AND o.workplace_name ~ '[^[:space:]]'
          ELSE false
        END
      ))
    )
    AND (
      SELECT count(*) = 2 AND count(item->>'acceptanceId') = 2
      FROM jsonb_array_elements(tnm_private.class_participant_role_documents(p_account, p_role, p_at)) item
    );
$$;

CREATE OR REPLACE FUNCTION tnm_private.class_party_onboarding_prerequisites(p_account uuid, p_role text, p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.class_party_onboarding_prerequisites(p_account, p_role, p_at, NULL);
$$;

CREATE FUNCTION tnm_private.class_party_onboarding_ready(p_account uuid, p_role text, p_at timestamptz, p_post uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NOT tnm_private.auth_v5_role_pending(p_account)
    AND tnm_private.class_party_onboarding_prerequisites(p_account, p_role, p_at, p_post);
$$;

CREATE FUNCTION tnm_private.assert_class_party_onboarding(p_account uuid, p_role text, p_at timestamptz, p_post uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT tnm_private.class_party_onboarding_ready(p_account, p_role, p_at, p_post) THEN
    RAISE EXCEPTION 'Class party declarations and current role documents are required' USING ERRCODE = 'TE008';
  END IF;
END $$;

CREATE FUNCTION tnm_private.new_class_school_conflict(p_learner uuid, p_tutor uuid, p_post uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tutor_profiles t
    CROSS JOIN LATERAL tnm_private.learner_student_declaration_for_admission(p_learner, p_post) s
    JOIN tnm_private.school_catalog school ON school.id = s.canonical_school_id AND school.status = 'active'
    WHERE t.user_id = p_tutor AND s.attendance = 'enrolled'
      AND (
        EXISTS (
          SELECT 1 FROM tnm_private.tutor_occupations o
          WHERE o.tutor_id = t.id AND o.kind = 'school_teacher'
            AND tnm_private.school_catalog_resolve(o.school_id) = school.id
        )
        OR EXISTS (
          SELECT 1 FROM tnm_private.tutor_school_workplace_declarations w
          WHERE w.tutor_id = t.id AND w.ended_at IS NULL
            AND tnm_private.school_catalog_resolve(w.school_id) = school.id
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION tnm_private.new_class_school_conflict(p_learner uuid, p_tutor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.new_class_school_conflict(p_learner, p_tutor, NULL);
$$;

CREATE FUNCTION tnm_private.assert_new_class_identity(p_learner uuid, p_tutor uuid, p_post uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE failure text;
BEGIN
  failure := tnm_private.new_class_identity_failure(p_learner, p_tutor);
  IF failure IS NOT NULL THEN
    RAISE EXCEPTION 'Class identity eligibility requirements were not met' USING ERRCODE = failure;
  END IF;
  -- The calling gate already holds participant account locks in their existing order.
  PERFORM tnm_private.lock_class_legal_reference_data();
  PERFORM tnm_private.assert_class_party_onboarding(p_learner, 'learner', clock_timestamp(), p_post);
  PERFORM tnm_private.assert_class_party_onboarding(p_tutor, 'tutor', clock_timestamp());
  IF tnm_private.new_class_school_conflict(p_learner, p_tutor, p_post) THEN
    RAISE EXCEPTION 'School conflict policy prevents this class' USING ERRCODE = 'TE005';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.assert_new_class_identity(p_learner uuid, p_tutor uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.assert_new_class_identity(p_learner, p_tutor, NULL);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.guard_tutor_new_obligation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE tutor_user uuid; learner_user uuid; post uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'class_posts' THEN learner_user := NEW.learner_id; post := NEW.id;
    WHEN 'commercial_offers' THEN
      tutor_user := NEW.tutor_user_id;
      learner_user := NEW.learner_user_id;
      post := NEW.class_post_id;
    WHEN 'request_tuition_reservations' THEN
      tutor_user := NEW.tutor_user_id;
      learner_user := NEW.learner_id;
      post := tnm_private.request_class_post_source(NEW.request_id);
    WHEN 'class_applications' THEN
      SELECT tp.user_id INTO STRICT tutor_user FROM public.tutor_profiles tp WHERE tp.id = NEW.tutor_id;
      SELECT cp.learner_id INTO STRICT learner_user FROM public.class_posts cp WHERE cp.id = NEW.class_post_id;
      post := NEW.class_post_id;
    WHEN 'confirmed_schedule_slots' THEN
      SELECT tp.user_id INTO STRICT tutor_user FROM public.tutor_profiles tp WHERE tp.id = NEW.tutor_id;
      learner_user := NEW.learner_id;
      post := tnm_private.request_class_post_source(NEW.request_id);
    ELSE
      SELECT tp.user_id INTO STRICT tutor_user FROM public.tutor_profiles tp WHERE tp.id = NEW.tutor_id;
      learner_user := NEW.learner_id;
      post := tnm_private.resolve_class_post_source(NEW.class_post_id, NEW.renewal_proposal_id);
  END CASE;

  PERFORM 1 FROM public.users u WHERE u.id IN (tutor_user, learner_user) ORDER BY u.id FOR UPDATE;
  IF TG_TABLE_NAME = 'class_posts' THEN
    PERFORM tnm_private.lock_class_legal_reference_data();
    PERFORM tnm_private.assert_class_party_onboarding(learner_user, 'learner', clock_timestamp(), post);
  END IF;
  IF tutor_user IS NOT NULL THEN
    PERFORM tnm_private.assert_new_class_identity(learner_user, tutor_user, post);
  END IF;
  IF tutor_user IS NOT NULL AND NOT tnm_private.tutor_new_class_allowed(tutor_user) THEN
    RAISE EXCEPTION 'Tutor cannot take new teaching obligations' USING ERRCODE = 'TE001';
  END IF;
  IF tnm_private.class_restriction_active(learner_user, TG_TABLE_NAME = 'class_posts') THEN
    RAISE EXCEPTION 'Learner cannot take this class obligation' USING ERRCODE = 'TE004';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.class_has_primary_target(p_levels uuid[], p_learner uuid, p_post uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.education_levels e
    WHERE e.code IN ('PRIMARY', 'GRADE_1', 'GRADE_2', 'GRADE_3', 'GRADE_4', 'GRADE_5')
      AND (e.id = ANY(p_levels) OR EXISTS (
        SELECT 1 FROM tnm_private.learner_student_profile_for_class(p_learner, p_post) s
        WHERE s.education_level_id = e.id
      ))
  );
$$;

CREATE OR REPLACE FUNCTION tnm_private.class_has_primary_target(p_levels uuid[], p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.class_has_primary_target(p_levels, p_learner, NULL);
$$;

CREATE FUNCTION tnm_private.class_education_failure(p_discipline uuid, p_levels uuid[], p_learner uuid, p_post uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN NOT tnm_private.class_has_primary_target(p_levels, p_learner, p_post) THEN NULL
    WHEN c.classification IS NULL THEN 'TE007'
    WHEN c.classification = 'general_curriculum' THEN 'TE006' ELSE NULL END
  FROM (SELECT 1) source LEFT JOIN tnm_private.education_content_classifications c ON c.discipline_id = p_discipline;
$$;

CREATE OR REPLACE FUNCTION tnm_private.class_education_failure(p_discipline uuid, p_levels uuid[], p_learner uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.class_education_failure(p_discipline, p_levels, p_learner, NULL);
$$;

CREATE FUNCTION tnm_private.assert_class_education_content(p_discipline uuid, p_levels uuid[], p_learner uuid, p_post uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE failure text;
BEGIN
  IF NOT tnm_private.class_has_primary_target(p_levels, p_learner, p_post) THEN RETURN; END IF;
  PERFORM 1 FROM public.disciplines WHERE id = p_discipline FOR KEY SHARE;
  failure := tnm_private.class_education_failure(p_discipline, p_levels, p_learner, p_post);
  IF failure IS NOT NULL THEN
    RAISE EXCEPTION 'Education content is unavailable for primary-school enrollment' USING ERRCODE = failure;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.assert_class_education_content(p_discipline uuid, p_levels uuid[], p_learner uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM tnm_private.assert_class_education_content(p_discipline, p_levels, p_learner, NULL);
END $$;

CREATE OR REPLACE FUNCTION tnm_private.class_request_education_failure(p_request uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT tnm_private.class_education_failure(r.discipline_id,
    ARRAY(SELECT l.education_level_id FROM public.request_levels l WHERE l.request_id = r.id),
    r.learner_id, tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id))
  FROM public.tutoring_requests r WHERE r.id = p_request;
$$;

CREATE OR REPLACE FUNCTION tnm_private.guard_class_education_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE subject uuid; learner uuid; levels uuid[]; post uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'class_posts' THEN
      subject := NEW.discipline_id; learner := NEW.learner_id; post := NEW.id;
      levels := ARRAY[NEW.education_level_id] || ARRAY(
        SELECT e.education_level_id FROM public.class_post_education_levels e WHERE e.class_post_id = NEW.id
      );
    WHEN 'class_post_education_levels' THEN
      SELECT p.discipline_id, p.learner_id INTO subject, learner FROM public.class_posts p WHERE p.id = NEW.class_post_id;
      post := NEW.class_post_id;
      levels := ARRAY[NEW.education_level_id];
    WHEN 'tutor_offerings' THEN
      subject := NEW.discipline_id;
      levels := ARRAY(SELECT e.education_level_id FROM public.tutor_offering_education_levels e WHERE e.offering_id = NEW.id);
    WHEN 'tutor_offering_education_levels' THEN
      SELECT o.discipline_id INTO subject FROM public.tutor_offerings o WHERE o.id = NEW.offering_id AND o.status = 'active';
      levels := ARRAY[NEW.education_level_id];
    WHEN 'class_applications' THEN
      SELECT p.discipline_id, p.learner_id, ARRAY[p.education_level_id] || ARRAY(
        SELECT e.education_level_id FROM public.class_post_education_levels e WHERE e.class_post_id = p.id
      ) INTO subject, learner, levels FROM public.class_posts p WHERE p.id = NEW.class_post_id;
      post := NEW.class_post_id;
    WHEN 'tutoring_requests' THEN
      subject := NEW.discipline_id; learner := NEW.learner_id;
      post := tnm_private.resolve_class_post_source(NEW.class_post_id, NEW.renewal_proposal_id);
      levels := ARRAY(SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id = NEW.id);
    WHEN 'request_levels' THEN
      SELECT r.discipline_id, r.learner_id INTO subject, learner
      FROM public.tutoring_requests r WHERE r.id = NEW.request_id AND r.status = 'pending';
      post := tnm_private.request_class_post_source(NEW.request_id);
      levels := ARRAY[NEW.education_level_id];
    WHEN 'request_tuition_reservations' THEN
      SELECT r.discipline_id, r.learner_id, ARRAY(
        SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id = r.id
      ) INTO subject, learner, levels FROM public.tutoring_requests r WHERE r.id = NEW.request_id;
      post := tnm_private.request_class_post_source(NEW.request_id);
    WHEN 'class_renewal_proposals' THEN
      SELECT r.discipline_id, r.learner_id, ARRAY(
        SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id = r.id
      ) INTO subject, learner, levels FROM public.tutoring_requests r WHERE r.id = NEW.original_request_id;
      post := tnm_private.request_class_post_source(NEW.original_request_id);
  END CASE;
  IF subject IS NOT NULL THEN
    PERFORM tnm_private.assert_class_education_content(subject, levels, learner, post);
  END IF;
  RETURN NEW;
END $$;

-- Keep the funding, scheduling and reserve logic on their current transaction paths.
CREATE FUNCTION pg_temp.patch_class_post_source(p_fn regprocedure, p_previous text, p_next text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text := replace(pg_get_functiondef(p_fn), chr(13), '');
BEGIN
  IF length(definition) - length(replace(definition, p_previous, '')) <> length(p_previous) THEN
    RAISE EXCEPTION 'Unexpected class post source gate %', p_fn;
  END IF;
  EXECUTE replace(definition, p_previous, p_next);
END $$;

SELECT pg_temp.patch_class_post_source('tnm_private.guard_class_publication_onboarding()',
  $old$PERFORM tnm_private.assert_class_party_onboarding(actor,actor_role,checked_at);$old$,
  $new$PERFORM tnm_private.assert_class_party_onboarding(actor,actor_role,checked_at,
    CASE WHEN TG_TABLE_NAME = 'class_posts' THEN NEW.id END);$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.class_participant_legal_state(uuid,timestamptz)',
  $old$LEFT JOIN tnm_private.learner_student_profiles p ON p.account_id=learner.id
  LEFT JOIN LATERAL tnm_private.learner_student_declaration_for_admission(learner.id) d ON true$old$,
  $new$LEFT JOIN LATERAL tnm_private.learner_student_profile_for_class(learner.id,
    tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id)) p ON true
  LEFT JOIN LATERAL tnm_private.learner_student_declaration_for_admission(learner.id,
    tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id)) d ON true
  LEFT JOIN tnm_private.class_post_student_declarations declared ON declared.learner_id = learner.id
    AND declared.class_post_id = tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id)$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.class_participant_legal_state(uuid,timestamptz)',
  $old$'roleDocuments', tnm_private.class_participant_role_documents(learner.id,'learner',p_at)
    ),$old$,
  $new$'roleDocuments', tnm_private.class_participant_role_documents(learner.id,'learner',p_at)
    ) || CASE WHEN declared.class_post_id IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object('registrantName', declared.registrant_name) END,$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.frozen_class_legal_state_valid(uuid,timestamptz)',
  $old$tnm_private.class_party_onboarding_ready(r.learner_id,'learner',p_at)$old$,
  $new$tnm_private.class_party_onboarding_ready(r.learner_id,'learner',p_at,
        tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id))$new$);
SELECT pg_temp.patch_class_post_source(gate,
  $old$tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id));$old$,
  $new$tnm_private.assert_new_class_identity(r.learner_id,(SELECT user_id FROM public.tutor_profiles WHERE id=r.tutor_id),
    tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id));$new$)
FROM unnest(ARRAY[
  'tnm_private.reserve_request_tuition(uuid)'::regprocedure,
  'tnm_private.assert_request_tuition_reserved(uuid)'::regprocedure
]) gate;
SELECT pg_temp.patch_class_post_source('tnm_private.enqueue_scheduling_candidate(uuid,uuid,uuid)',
  $old$tnm_private.assert_new_class_identity(r.learner_id,v_tutor_user);$old$,
  $new$tnm_private.assert_new_class_identity(r.learner_id,v_tutor_user,
    tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id));$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)',
  $old$(r.data->'tutor_profiles'->>'user_id')::uuid)$old$,
  $new$(r.data->'tutor_profiles'->>'user_id')::uuid,
          tnm_private.request_class_post_source((r.data->>'id')::uuid))$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb)',
  $old$tnm_private.assert_new_class_identity(r.learner_id,tutor_user);$old$,
  $new$tnm_private.assert_new_class_identity(r.learner_id,tutor_user,
    tnm_private.resolve_class_post_source(r.class_post_id, r.renewal_proposal_id));$new$);
SELECT pg_temp.patch_class_post_source('tnm_private.accept_renewal_proposal(uuid,uuid,uuid,uuid,boolean)',
  $old$tnm_private.assert_new_class_identity(p.learner_id,p.tutor_user_id);$old$,
  $new$tnm_private.assert_new_class_identity(p.learner_id,p.tutor_user_id,
    tnm_private.request_class_post_source(p.original_request_id));$new$);
DROP FUNCTION pg_temp.patch_class_post_source(regprocedure,text,text);

REVOKE ALL ON FUNCTION tnm_private.validate_learner_student_declaration(jsonb),
  tnm_private.prepare_class_post_student_declaration(uuid,uuid,jsonb),
  tnm_private.class_post_student_declaration_for_owner(uuid,uuid),
  tnm_private.learner_student_profile_for_class(uuid,uuid),
  tnm_private.learner_student_declaration_for_admission(uuid,uuid),
  tnm_private.resolve_class_post_source(uuid,uuid), tnm_private.request_class_post_source(uuid),
  tnm_private.class_party_onboarding_prerequisites(uuid,text,timestamptz,uuid),
  tnm_private.class_party_onboarding_ready(uuid,text,timestamptz,uuid),
  tnm_private.assert_class_party_onboarding(uuid,text,timestamptz,uuid),
  tnm_private.new_class_school_conflict(uuid,uuid,uuid), tnm_private.assert_new_class_identity(uuid,uuid,uuid),
  tnm_private.class_has_primary_target(uuid[],uuid,uuid), tnm_private.class_education_failure(uuid,uuid[],uuid,uuid),
  tnm_private.assert_class_education_content(uuid,uuid[],uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.prepare_class_post_student_declaration(uuid,uuid,jsonb),
  tnm_private.class_post_student_declaration_for_owner(uuid,uuid) TO tnm_backend;

COMMIT;
