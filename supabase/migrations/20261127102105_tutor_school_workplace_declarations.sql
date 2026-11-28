BEGIN;

CREATE TABLE tnm_private.tutor_school_workplace_declarations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES tnm_private.school_catalog(id) ON DELETE RESTRICT,
  school_name varchar(250) NOT NULL,
  school_revision int NOT NULL CHECK (school_revision > 0),
  declared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_at timestamptz CHECK (ended_at >= declared_at)
);

CREATE UNIQUE INDEX tutor_school_workplace_current ON tnm_private.tutor_school_workplace_declarations (tutor_id, school_id)
  WHERE ended_at IS NULL;
CREATE INDEX tutor_school_workplace_tutor_history ON tnm_private.tutor_school_workplace_declarations (tutor_id);
CREATE INDEX tutor_school_workplace_school ON tnm_private.tutor_school_workplace_declarations (school_id);

ALTER TABLE tnm_private.tutor_school_workplace_declarations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.tutor_school_workplace_declarations FROM PUBLIC, anon, authenticated, tnm_backend;

CREATE FUNCTION tnm_private.tutor_school_workplaces_for_owner(p_actor uuid, p_tutor uuid) RETURNS jsonb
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
    SELECT coalesce(jsonb_agg(jsonb_build_object('schoolId', d.school_id, 'schoolName', d.school_name,
      'schoolCatalogRevision', d.school_revision, 'source', 'self_declared') ORDER BY d.school_id), '[]'::jsonb)
    FROM tnm_private.tutor_school_workplace_declarations d WHERE d.tutor_id = p_tutor AND d.ended_at IS NULL
  );
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_school_workplaces_for_owner(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_school_workplaces_for_owner(uuid, uuid) TO tnm_backend;

CREATE FUNCTION tnm_private.tutor_school_workplaces_patch(p_actor uuid, p_tutor uuid, p_school_ids uuid[], p_occupation_school uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.users WHERE id = p_actor AND role = 'tutor' AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.tutor_profiles WHERE id = p_tutor AND user_id = p_actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tutor profile access denied' USING ERRCODE = '42501'; END IF;

  IF p_school_ids IS NULL OR array_position(p_school_ids, NULL) IS NOT NULL OR cardinality(p_school_ids) <> (
    SELECT count(DISTINCT id) FROM unnest(p_school_ids) AS input(id)
  ) THEN
    RAISE EXCEPTION 'Workplace schools must have unique identifiers' USING ERRCODE = '22023';
  END IF;

  -- Use the catalog's UUID lock order even when the same PATCH selects an occupation school.
  PERFORM 1 FROM tnm_private.school_catalog
  WHERE id = ANY(p_school_ids) OR id = p_occupation_school ORDER BY id FOR SHARE;

  IF EXISTS (
    SELECT 1 FROM unnest(p_school_ids) AS input(id)
    WHERE NOT EXISTS (
      SELECT 1 FROM tnm_private.tutor_school_workplace_declarations d
      WHERE d.tutor_id = p_tutor AND d.school_id = input.id AND d.ended_at IS NULL
    ) AND NOT EXISTS (
      SELECT 1 FROM tnm_private.school_catalog s WHERE s.id = input.id AND s.status = 'active'
        AND s.school_levels && ARRAY['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY']
    )
  ) THEN
    RAISE EXCEPTION 'A new workplace must be an active K–12 school' USING ERRCODE = '22023';
  END IF;

  UPDATE tnm_private.tutor_school_workplace_declarations
  SET ended_at = greatest(clock_timestamp(), declared_at)
  WHERE tutor_id = p_tutor AND ended_at IS NULL AND NOT (school_id = ANY(p_school_ids));

  INSERT INTO tnm_private.tutor_school_workplace_declarations (tutor_id, school_id, school_name, school_revision)
  SELECT p_tutor, s.id, s.school_name, s.revision FROM tnm_private.school_catalog s
  WHERE s.id = ANY(p_school_ids) AND NOT EXISTS (
    SELECT 1 FROM tnm_private.tutor_school_workplace_declarations d
    WHERE d.tutor_id = p_tutor AND d.school_id = s.id AND d.ended_at IS NULL
  );

  RETURN tnm_private.tutor_school_workplaces_for_owner(p_actor, p_tutor);
END $$;

REVOKE ALL ON FUNCTION tnm_private.tutor_school_workplaces_patch(uuid, uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_school_workplaces_patch(uuid, uuid, uuid[], uuid) TO tnm_backend;

COMMIT;
