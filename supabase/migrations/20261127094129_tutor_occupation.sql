BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.tutor_occupations (
  tutor_id uuid PRIMARY KEY REFERENCES public.tutor_profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('student', 'university_lecturer', 'school_teacher', 'other')),
  school_id uuid REFERENCES tnm_private.school_catalog(id) ON DELETE RESTRICT,
  school_name varchar(250),
  school_revision integer CHECK (school_revision > 0),
  school_type text CHECK (school_type IN ('PUBLIC', 'PRIVATE')),
  major varchar(200),
  expertise varchar(200),
  assigned_subjects text[],
  occupation_name varchar(200),
  workplace_name varchar(250),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  CONSTRAINT tutor_occupations_school_reference CHECK (
    (school_id IS NULL AND school_name IS NULL AND school_revision IS NULL AND school_type IS NULL)
    OR (school_id IS NOT NULL AND school_name IS NOT NULL AND school_revision IS NOT NULL AND school_type IS NOT NULL)
  ),
  CONSTRAINT tutor_occupations_branch_fields CHECK (
    (kind = 'other' AND school_id IS NULL AND major IS NULL AND expertise IS NULL AND assigned_subjects IS NULL)
    OR (occupation_name IS NULL AND workplace_name IS NULL AND (
      (kind = 'student' AND expertise IS NULL AND assigned_subjects IS NULL)
      OR (kind = 'university_lecturer' AND major IS NULL AND assigned_subjects IS NULL)
      OR (kind = 'school_teacher' AND major IS NULL AND expertise IS NULL)
    ))
  )
);

CREATE INDEX tutor_occupations_school ON tnm_private.tutor_occupations (school_id) WHERE school_id IS NOT NULL;

ALTER TABLE tnm_private.tutor_occupations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.tutor_occupations FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.tutor_occupation_for_owner(p_actor uuid, p_tutor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (
      SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id = t.user_id
      WHERE t.id = p_tutor AND u.id = p_actor AND u.role = 'tutor' AND u.status = 'active'
    ) THEN
    RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'kind', o.kind, 'revision', o.revision,
      'source', CASE WHEN o.kind = 'other' THEN 'self_declared' ELSE 'catalog' END,
      'schoolId', o.school_id, 'schoolName', o.school_name, 'schoolCatalogRevision', o.school_revision,
      'schoolType', CASE WHEN o.kind = 'school_teacher' THEN o.school_type END,
      'major', o.major, 'expertise', o.expertise, 'assignedSubjects', o.assigned_subjects,
      'occupationName', o.occupation_name, 'workplaceName', o.workplace_name
    )) FROM tnm_private.tutor_occupations o WHERE o.tutor_id = p_tutor
  );
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_occupation_for_owner(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_occupation_for_owner(uuid, uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.tutor_occupation_patch(p_actor uuid, p_tutor uuid, p_patch jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  old_occupation tnm_private.tutor_occupations;
  new_occupation tnm_private.tutor_occupations;
  school tnm_private.school_catalog;
  new_kind text;
  allowed text[];
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users WHERE id = p_actor AND role = 'tutor' AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.tutor_profiles WHERE id = p_tutor AND user_id = p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501'; END IF;

  IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object' OR p_patch = '{}'::jsonb
    OR (p_patch ? 'kind' AND jsonb_typeof(p_patch->'kind') IS DISTINCT FROM 'string') THEN
    RAISE EXCEPTION 'Invalid occupation input' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO old_occupation FROM tnm_private.tutor_occupations WHERE tutor_id = p_tutor FOR UPDATE;
  new_kind := coalesce(p_patch->>'kind', old_occupation.kind);
  allowed := CASE new_kind
    WHEN 'student' THEN ARRAY['kind', 'schoolId', 'major']
    WHEN 'university_lecturer' THEN ARRAY['kind', 'schoolId', 'expertise']
    WHEN 'school_teacher' THEN ARRAY['kind', 'schoolId', 'assignedSubjects']
    WHEN 'other' THEN ARRAY['kind', 'occupationName', 'workplaceName']
  END;
  IF allowed IS NULL OR (p_patch - allowed) <> '{}'::jsonb OR EXISTS (
    SELECT 1 FROM jsonb_each(p_patch) AS field(key, value)
    WHERE key <> 'assignedSubjects' AND jsonb_typeof(value) NOT IN ('string', 'null')
  ) THEN
    RAISE EXCEPTION 'Occupation fields do not match selected branch' USING ERRCODE = '22023';
  END IF;

  IF p_patch ? 'assignedSubjects' AND p_patch->'assignedSubjects' <> 'null'::jsonb THEN
    IF jsonb_typeof(p_patch->'assignedSubjects') <> 'array' THEN
      RAISE EXCEPTION 'Assigned subjects must be an array' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_patch->'assignedSubjects') > 30 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_patch->'assignedSubjects') AS subject(value)
      WHERE jsonb_typeof(value) <> 'string' OR length(btrim(value #>> '{}')) NOT BETWEEN 1 AND 120
    ) THEN
      RAISE EXCEPTION 'Invalid assigned subjects' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF new_kind = old_occupation.kind THEN new_occupation := old_occupation; END IF;
  new_occupation.tutor_id := p_tutor;
  new_occupation.kind := new_kind;

  BEGIN
    IF p_patch ? 'schoolId' THEN
      IF p_patch->>'schoolId' IS NOT NULL THEN
        SELECT * INTO school FROM tnm_private.school_catalog
        WHERE id = (p_patch->>'schoolId')::uuid AND status = 'active' AND (
          (new_kind = 'student' AND school_levels && ARRAY['UNIVERSITY', 'COLLEGE'])
          OR (new_kind = 'university_lecturer' AND 'UNIVERSITY' = ANY(school_levels))
          OR (new_kind = 'school_teacher' AND school_levels && ARRAY['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY'])
        ) FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'School cannot be selected for this branch' USING ERRCODE = '22023'; END IF;
      END IF;
      new_occupation.school_id := school.id;
      new_occupation.school_name := school.school_name;
      new_occupation.school_type := school.school_type;
      new_occupation.school_revision := school.revision;
    END IF;
    IF p_patch ? 'major' THEN new_occupation.major := nullif(btrim(p_patch->>'major'), ''); END IF;
    IF p_patch ? 'expertise' THEN new_occupation.expertise := nullif(btrim(p_patch->>'expertise'), ''); END IF;
    IF p_patch ? 'occupationName' THEN new_occupation.occupation_name := nullif(btrim(p_patch->>'occupationName'), ''); END IF;
    IF p_patch ? 'workplaceName' THEN new_occupation.workplace_name := nullif(btrim(p_patch->>'workplaceName'), ''); END IF;
    IF p_patch ? 'assignedSubjects' THEN
      new_occupation.assigned_subjects := CASE WHEN p_patch->>'assignedSubjects' IS NULL THEN NULL ELSE ARRAY(
        SELECT btrim(value) FROM jsonb_array_elements_text(p_patch->'assignedSubjects') AS subject(value)
      ) END;
    END IF;

    new_occupation.revision := old_occupation.revision;
    IF new_occupation IS NOT DISTINCT FROM old_occupation THEN RETURN; END IF;
    INSERT INTO tnm_private.tutor_occupations (tutor_id, kind, school_id, school_name, school_revision, school_type,
      major, expertise, assigned_subjects, occupation_name, workplace_name, revision)
    VALUES (p_tutor, new_kind, new_occupation.school_id, new_occupation.school_name, new_occupation.school_revision,
      new_occupation.school_type, new_occupation.major, new_occupation.expertise, new_occupation.assigned_subjects,
      new_occupation.occupation_name, new_occupation.workplace_name, coalesce(old_occupation.revision, 0) + 1)
    ON CONFLICT (tutor_id) DO UPDATE SET kind = EXCLUDED.kind, school_id = EXCLUDED.school_id,
      school_name = EXCLUDED.school_name, school_revision = EXCLUDED.school_revision, school_type = EXCLUDED.school_type,
      major = EXCLUDED.major, expertise = EXCLUDED.expertise, assigned_subjects = EXCLUDED.assigned_subjects,
      occupation_name = EXCLUDED.occupation_name, workplace_name = EXCLUDED.workplace_name, revision = EXCLUDED.revision;
  EXCEPTION WHEN invalid_text_representation OR check_violation OR not_null_violation OR string_data_right_truncation THEN
    RAISE EXCEPTION 'Invalid occupation details' USING ERRCODE = '22023';
  END;
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_occupation_patch(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_occupation_patch(uuid, uuid, jsonb) TO tnm_backend;

COMMIT;
