BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.school_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_code varchar(80) CHECK (school_code <> '' AND school_code = btrim(school_code)),
  school_name varchar(250) NOT NULL CHECK (school_name <> '' AND school_name = btrim(school_name)),
  school_levels text[] NOT NULL,
  school_type text NOT NULL CHECK (school_type IN ('PUBLIC', 'PRIVATE')),
  administrative_area varchar(160) NOT NULL CHECK (administrative_area <> '' AND administrative_area = btrim(administrative_area)),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  source_ref varchar(2048) NOT NULL CHECK (source_ref ~ '^https://[^[:space:]/]+[^[:space:]]*$'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  aliases text[] NOT NULL DEFAULT '{}' CHECK (array_position(aliases, NULL) IS NULL),
  successor_id uuid REFERENCES tnm_private.school_catalog(id) ON DELETE RESTRICT,
  CONSTRAINT school_catalog_levels_valid CHECK (
    school_levels = ARRAY['UNIVERSITY'] OR school_levels = ARRAY['COLLEGE'] OR (
      school_levels <@ ARRAY['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY']
      AND array_position(school_levels, NULL) IS NULL
      AND cardinality(school_levels) BETWEEN 1 AND 3
      AND cardinality(school_levels) =
        ('PRIMARY' = ANY(school_levels))::int + ('LOWER_SECONDARY' = ANY(school_levels))::int
        + ('UPPER_SECONDARY' = ANY(school_levels))::int
    )
  ),
  CONSTRAINT school_catalog_successor_archived CHECK (
    successor_id IS NULL OR (status = 'archived' AND successor_id <> id)
  )
);

CREATE INDEX school_catalog_active_browse ON tnm_private.school_catalog (school_name, id) WHERE status = 'active';
CREATE INDEX school_catalog_successor ON tnm_private.school_catalog (successor_id) WHERE successor_id IS NOT NULL;

ALTER TABLE tnm_private.school_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.school_catalog FROM PUBLIC, anon, authenticated, tnm_backend;
GRANT SELECT ON TABLE tnm_private.school_catalog TO tnm_backend;
CREATE POLICY school_catalog_active_read ON tnm_private.school_catalog
  FOR SELECT TO tnm_backend USING (status = 'active');
CREATE POLICY school_catalog_admin_read ON tnm_private.school_catalog
  FOR SELECT TO tnm_backend USING (tnm_private.admin_actor_ready());

DO $$
DECLARE predicate text;
BEGIN
  SELECT pg_get_expr(conbin, conrelid) INTO STRICT predicate FROM pg_constraint
  WHERE conrelid = 'public.core_api_mutation_receipts'::regclass AND conname = 'core_api_mutation_receipts_operation_kind_check';
  ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
  EXECUTE format(
    'ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind IN (%L, %L, %L))',
    predicate, 'admin.catalog.schools.create', 'admin.catalog.schools.update', 'admin.catalog.schools.archive'
  );
END $$;

CREATE FUNCTION tnm_private.school_catalog_create(
  p_actor uuid, p_operation uuid, p_reason text, p_code text, p_name text,
  p_levels text[], p_type text, p_area text, p_source text
) RETURNS tnm_private.school_catalog
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE school tnm_private.school_catalog;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_operation IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'School operation information is required' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO tnm_private.school_catalog (school_code, school_name, school_levels, school_type, administrative_area, source_ref)
    VALUES (btrim(p_code), btrim(p_name), p_levels, p_type, btrim(p_area), btrim(p_source))
    RETURNING * INTO school;
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation THEN
    RAISE EXCEPTION 'Invalid school details' USING ERRCODE = '22023';
  END;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, after_data, metadata)
  VALUES (p_actor, 'admin.catalog.schools.create', 'school_catalog', school.id, to_jsonb(school),
    jsonb_build_object('reason', btrim(p_reason), 'operationId', p_operation));
  RETURN school;
END $$;

REVOKE ALL ON FUNCTION tnm_private.school_catalog_create(uuid, uuid, text, text, text, text[], text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.school_catalog_create(uuid, uuid, text, text, text, text[], text, text, text)
  TO tnm_backend;

CREATE FUNCTION tnm_private.school_catalog_update(
  p_actor uuid, p_operation uuid, p_reason text, p_id uuid, p_expected_revision int,
  p_set_code boolean, p_code text, p_name text, p_levels text[], p_type text, p_area text, p_source text
) RETURNS tnm_private.school_catalog
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE before_school tnm_private.school_catalog;
DECLARE after_school tnm_private.school_catalog;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_operation IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    OR p_expected_revision IS NULL OR p_expected_revision < 1
    OR NOT (coalesce(p_set_code, false) OR p_name IS NOT NULL OR p_levels IS NOT NULL
      OR p_type IS NOT NULL OR p_area IS NOT NULL OR p_source IS NOT NULL) THEN
    RAISE EXCEPTION 'School edit information is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO before_school FROM tnm_private.school_catalog WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'School not found' USING ERRCODE = 'P0002';
  END IF;
  IF before_school.revision <> p_expected_revision OR before_school.status <> 'active' THEN
    RAISE EXCEPTION 'School catalog revision or status changed' USING ERRCODE = '40001';
  END IF;

  BEGIN
    after_school := before_school;
    IF p_set_code THEN after_school.school_code := btrim(p_code); END IF;
    after_school.school_name := coalesce(btrim(p_name), before_school.school_name);
    after_school.school_levels := coalesce(p_levels, before_school.school_levels);
    after_school.school_type := coalesce(p_type, before_school.school_type);
    after_school.administrative_area := coalesce(btrim(p_area), before_school.administrative_area);
    after_school.source_ref := coalesce(btrim(p_source), before_school.source_ref);
    IF after_school IS NOT DISTINCT FROM before_school THEN RETURN before_school; END IF;

    IF after_school.school_name <> before_school.school_name
      AND NOT (before_school.school_name = ANY(before_school.aliases)) THEN
      after_school.aliases := array_append(before_school.aliases, before_school.school_name::text);
    END IF;

    UPDATE tnm_private.school_catalog
    SET school_code = after_school.school_code, school_name = after_school.school_name,
      school_levels = after_school.school_levels, school_type = after_school.school_type,
      administrative_area = after_school.administrative_area, source_ref = after_school.source_ref,
      aliases = after_school.aliases, revision = before_school.revision + 1
    WHERE id = p_id RETURNING * INTO after_school;
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation THEN
    RAISE EXCEPTION 'Invalid school details' USING ERRCODE = '22023';
  END;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  VALUES (p_actor, 'admin.catalog.schools.update', 'school_catalog', p_id, to_jsonb(before_school), to_jsonb(after_school),
    jsonb_build_object('reason', btrim(p_reason), 'operationId', p_operation));
  RETURN after_school;
END $$;

REVOKE ALL ON FUNCTION tnm_private.school_catalog_update(uuid, uuid, text, uuid, int, boolean, text, text, text[], text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.school_catalog_update(uuid, uuid, text, uuid, int, boolean, text, text, text[], text, text, text)
  TO tnm_backend;

CREATE FUNCTION tnm_private.school_catalog_archive(
  p_actor uuid, p_operation uuid, p_reason text, p_id uuid, p_expected_revision int, p_successor uuid, p_source text
) RETURNS tnm_private.school_catalog
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  before_school tnm_private.school_catalog;
  after_school tnm_private.school_catalog;
  before_successor tnm_private.school_catalog;
  after_successor tnm_private.school_catalog;
  successor_aliases text[];
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text
    OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE = '42501';
  END IF;
  IF p_operation IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    OR p_expected_revision IS NULL OR p_expected_revision < 1 OR p_successor = p_id
    OR (p_successor IS NOT NULL AND p_source IS NULL) THEN
    RAISE EXCEPTION 'School archive information is invalid' USING ERRCODE = '22023';
  END IF;

  -- Both sides of a merge lock in UUID order, including inverse requests.
  PERFORM 1 FROM tnm_private.school_catalog WHERE id IN (p_id, p_successor) ORDER BY id FOR UPDATE;
  SELECT * INTO before_school FROM tnm_private.school_catalog WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'School not found' USING ERRCODE = 'P0002'; END IF;
  IF before_school.revision <> p_expected_revision OR before_school.successor_id IS NOT NULL THEN
    RAISE EXCEPTION 'School catalog revision or status changed' USING ERRCODE = '40001';
  END IF;
  IF before_school.status = 'archived' AND p_successor IS NULL THEN RETURN before_school; END IF;

  IF p_successor IS NOT NULL THEN
    SELECT * INTO before_successor FROM tnm_private.school_catalog WHERE id = p_successor;
    IF NOT FOUND OR before_successor.status <> 'active' THEN
      RAISE EXCEPTION 'Successor school is unavailable' USING ERRCODE = '22023';
    END IF;
  END IF;

  BEGIN
    UPDATE tnm_private.school_catalog
    SET status = 'archived', successor_id = p_successor, source_ref = coalesce(btrim(p_source), source_ref),
      revision = revision + 1
    WHERE id = p_id RETURNING * INTO after_school;
  EXCEPTION WHEN check_violation OR string_data_right_truncation THEN
    RAISE EXCEPTION 'Invalid school archive details' USING ERRCODE = '22023';
  END;

  IF p_successor IS NOT NULL THEN
    -- Keep retired canonical and former names discoverable on the active school.
    SELECT ARRAY(SELECT DISTINCT name FROM unnest(before_successor.aliases
      || before_school.aliases || before_school.school_name::text) AS entries(name)
      WHERE name <> before_successor.school_name ORDER BY name) INTO successor_aliases;
    IF successor_aliases IS DISTINCT FROM before_successor.aliases THEN
      UPDATE tnm_private.school_catalog SET aliases = successor_aliases, revision = revision + 1
      WHERE id = p_successor RETURNING * INTO after_successor;
      INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
      VALUES (p_actor, 'admin.catalog.schools.merge_aliases', 'school_catalog', p_successor,
        to_jsonb(before_successor), to_jsonb(after_successor),
        jsonb_build_object('reason', btrim(p_reason), 'operationId', p_operation, 'predecessorId', p_id));
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, before_data, after_data, metadata)
  VALUES (p_actor, 'admin.catalog.schools.archive', 'school_catalog', p_id, to_jsonb(before_school), to_jsonb(after_school),
    jsonb_build_object('reason', btrim(p_reason), 'operationId', p_operation));
  RETURN after_school;
END $$;

CREATE FUNCTION tnm_private.school_catalog_resolve(p_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH RECURSIVE lineage AS (
    SELECT id, successor_id FROM tnm_private.school_catalog WHERE id = p_id
    UNION
    SELECT s.id, s.successor_id FROM tnm_private.school_catalog s JOIN lineage l ON s.id = l.successor_id
  )
  SELECT id FROM lineage WHERE successor_id IS NULL
$$;

REVOKE ALL ON FUNCTION tnm_private.school_catalog_archive(uuid, uuid, text, uuid, int, uuid, text),
  tnm_private.school_catalog_resolve(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.school_catalog_archive(uuid, uuid, text, uuid, int, uuid, text),
  tnm_private.school_catalog_resolve(uuid) TO tnm_backend;

COMMIT;
