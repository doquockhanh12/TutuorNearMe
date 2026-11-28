BEGIN;

CREATE FUNCTION tnm_private.tutor_occupation_for_publication(p_actor uuid, p_tutor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  occupation tnm_private.tutor_occupations;
  school tnm_private.school_catalog;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT EXISTS (
      SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id = t.user_id
      WHERE t.id = p_tutor AND u.id = p_actor AND u.role = 'tutor' AND u.status = 'active'
    ) THEN
    RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO occupation FROM tnm_private.tutor_occupations WHERE tutor_id = p_tutor FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF NOT coalesce(CASE occupation.kind
    WHEN 'student' THEN occupation.major ~ '[^[:space:]]'
    WHEN 'university_lecturer' THEN occupation.expertise ~ '[^[:space:]]'
    WHEN 'school_teacher' THEN cardinality(occupation.assigned_subjects) > 0 AND NOT EXISTS (
      SELECT 1 FROM unnest(occupation.assigned_subjects) AS assigned(subject)
      WHERE subject IS NULL OR subject !~ '[^[:space:]]'
    )
    WHEN 'other' THEN occupation.occupation_name ~ '[^[:space:]]' AND occupation.workplace_name ~ '[^[:space:]]'
  END, false) THEN RETURN NULL; END IF;

  IF occupation.kind <> 'other' THEN
    SELECT * INTO school FROM tnm_private.school_catalog
    WHERE id = occupation.school_id AND status = 'active' AND (
      (occupation.kind = 'student' AND school_levels && ARRAY['UNIVERSITY', 'COLLEGE'])
      OR (occupation.kind = 'university_lecturer' AND 'UNIVERSITY' = ANY(school_levels))
      OR (occupation.kind = 'school_teacher' AND school_levels && ARRAY['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY'])
    ) FOR SHARE;
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;

  RETURN jsonb_strip_nulls(jsonb_build_object(
    'kind', occupation.kind, 'revision', occupation.revision,
    'source', CASE WHEN occupation.kind = 'other' THEN 'self_declared' ELSE 'catalog' END,
    'schoolId', school.id, 'schoolName', school.school_name, 'schoolCatalogRevision', school.revision,
    'schoolType', CASE WHEN occupation.kind = 'school_teacher' THEN school.school_type END,
    'major', occupation.major, 'expertise', occupation.expertise, 'assignedSubjects', occupation.assigned_subjects,
    'occupationName', occupation.occupation_name, 'workplaceName', occupation.workplace_name
  ));
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_occupation_for_publication(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_occupation_for_publication(uuid, uuid) TO tnm_backend;

COMMIT;
