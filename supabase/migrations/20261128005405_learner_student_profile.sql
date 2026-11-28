BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.learner_student_profiles (
  account_id uuid PRIMARY KEY REFERENCES public.learner_profiles(user_id) ON DELETE CASCADE,
  full_name text,
  age_category text CHECK (age_category IN ('adult', 'minor')),
  school_attendance text CHECK (school_attendance IN ('enrolled', 'not_enrolled')),
  education_level_id uuid REFERENCES public.education_levels(id) ON DELETE RESTRICT,
  school_id uuid REFERENCES tnm_private.school_catalog(id) ON DELETE RESTRICT,
  authorized_to_enroll boolean,
  voluntary_participation boolean,
  guardian_consent boolean,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (full_name IS NULL AND age_category IS NULL AND school_attendance IS NULL AND education_level_id IS NULL
      AND school_id IS NULL AND authorized_to_enroll IS NULL AND voluntary_participation IS NULL AND guardian_consent IS NULL)
    OR (full_name IS NOT NULL AND char_length(full_name) BETWEEN 2 AND 150 AND age_category IS NOT NULL
      AND school_attendance IS NOT NULL AND authorized_to_enroll IS TRUE AND voluntary_participation IS TRUE
      AND ((school_attendance = 'enrolled' AND school_id IS NOT NULL AND education_level_id IS NOT NULL)
        OR (school_attendance = 'not_enrolled' AND school_id IS NULL))
      AND ((age_category = 'minor' AND guardian_consent IS TRUE) OR (age_category = 'adult' AND guardian_consent IS NULL)))
  )
);

ALTER TABLE tnm_private.learner_student_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.learner_student_profiles
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.student_level_matches_school(p_level_group text, p_school_levels text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(CASE p_level_group
    WHEN 'PRIMARY' THEN 'PRIMARY' = ANY(p_school_levels)
    WHEN 'MIDDLE' THEN 'LOWER_SECONDARY' = ANY(p_school_levels)
    WHEN 'HIGH' THEN 'UPPER_SECONDARY' = ANY(p_school_levels)
    WHEN 'UNIVERSITY' THEN p_school_levels && ARRAY['UNIVERSITY', 'COLLEGE']
    ELSE false END, false);
$$;

CREATE FUNCTION tnm_private.learner_student_profile_for_owner(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'learner' AND u.status = 'active')
  THEN RAISE EXCEPTION 'Learner profile access denied' USING ERRCODE = '42501'; END IF;

  RETURN (
    SELECT jsonb_build_object(
      'fullName', p.full_name, 'ageCategory', p.age_category, 'schoolAttendance', p.school_attendance,
      'educationLevelId', l.id, 'educationLevelName', l.name, 'schoolId', s.id, 'schoolName', s.school_name,
      'schoolStatus', s.status, 'schoolCatalogRevision', s.revision, 'authorizedToEnroll', p.authorized_to_enroll,
      'voluntaryParticipation', p.voluntary_participation, 'guardianConsent', p.guardian_consent, 'revision', p.revision
    )
    FROM tnm_private.learner_student_profiles p
    LEFT JOIN public.education_levels l ON l.id = p.education_level_id
    LEFT JOIN tnm_private.school_catalog s ON s.id = p.school_id
    WHERE p.account_id = p_actor AND p.full_name IS NOT NULL
  );
END $$;

CREATE FUNCTION tnm_private.learner_student_profile_replace(p_actor uuid, p_profile jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  draft tnm_private.learner_student_profiles;
  level_group text;
  school_levels text[];
  saved_revision integer;
BEGIN
  PERFORM 1 FROM public.users u WHERE u.id = p_actor AND u.role = 'learner' AND u.status = 'active' FOR UPDATE;
  IF NOT FOUND OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (SELECT 1 FROM public.learner_profiles lp WHERE lp.user_id = p_actor)
  THEN RAISE EXCEPTION 'Learner profile access denied' USING ERRCODE = '42501'; END IF;
  draft.account_id := p_actor;
  IF p_profile = 'null'::jsonb AND NOT EXISTS (
    SELECT 1 FROM tnm_private.learner_student_profiles p WHERE p.account_id = p_actor
  ) THEN RETURN; END IF;

  IF p_profile IS DISTINCT FROM 'null'::jsonb THEN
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
  END IF;

  INSERT INTO tnm_private.learner_student_profiles AS prior (
    account_id, full_name, age_category, school_attendance, education_level_id, school_id,
    authorized_to_enroll, voluntary_participation, guardian_consent
  ) VALUES (
    draft.account_id, draft.full_name, draft.age_category, draft.school_attendance, draft.education_level_id, draft.school_id,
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
EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'Catalog reference is invalid' USING ERRCODE = '22023';
END $$;

-- Internal projection for obligations. It contains no student name or guardian details.
CREATE FUNCTION tnm_private.learner_student_declaration_for_admission(p_account uuid)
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
  FROM tnm_private.learner_student_profiles p
  LEFT JOIN public.education_levels l ON l.id = p.education_level_id
  LEFT JOIN public.education_levels parent ON parent.id = l.parent_id
  LEFT JOIN tnm_private.school_catalog original ON original.id = p.school_id
  LEFT JOIN tnm_private.school_catalog s ON s.id = tnm_private.school_catalog_resolve(p.school_id)
  WHERE p.account_id = p_account AND p.full_name IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION tnm_private.learner_student_profile_for_owner(uuid),
  tnm_private.learner_student_profile_replace(uuid,jsonb), tnm_private.student_level_matches_school(text,text[]),
  tnm_private.learner_student_declaration_for_admission(uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.learner_student_profile_for_owner(uuid),
  tnm_private.learner_student_profile_replace(uuid,jsonb) TO tnm_backend;

COMMIT;
