BEGIN;

CREATE TABLE tnm_private.learning_file_security_blocks (
  file_id uuid NOT NULL,
  storage_key text NOT NULL CHECK (pg_catalog.octet_length(storage_key) BETWEEN 1 AND 512),
  object_version text NOT NULL CHECK (pg_catalog.octet_length(object_version) BETWEEN 1 AND 256),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 6291456),
  blocked_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  PRIMARY KEY (file_id, object_version),
  UNIQUE (storage_key, object_version)
);

ALTER TABLE tnm_private.learning_file_security_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.learning_file_security_blocks FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.learning_file_is_blocked(p_file_id uuid, p_storage_key text, p_object_version text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(p_object_version, 971431));
  RETURN EXISTS (
    SELECT 1 FROM tnm_private.learning_file_security_blocks b
    WHERE b.object_version = p_object_version
      AND (b.file_id = p_file_id OR b.storage_key = p_storage_key)
  );
END;
$function$;

CREATE FUNCTION tnm_private.learning_file_block(
  p_file_id uuid, p_storage_key text, p_object_version text, p_sha256 text, p_size_bytes bigint
)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_object_version, 971431));
  INSERT INTO tnm_private.learning_file_security_blocks(file_id,storage_key,object_version,sha256,size_bytes)
  VALUES (p_file_id,p_storage_key,p_object_version,p_sha256,p_size_bytes)
  ON CONFLICT DO NOTHING;
  RETURN tnm_private.learning_file_is_blocked(p_file_id,p_storage_key,p_object_version);
END;
$function$;

REVOKE ALL ON FUNCTION tnm_private.learning_file_is_blocked(uuid,text,text),
  tnm_private.learning_file_block(uuid,text,text,text,bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION tnm_private.learning_file_is_blocked(uuid,text,text),
  tnm_private.learning_file_block(uuid,text,text,text,bigint) TO tnm_backend;

-- Operator-provisioned isolated lesson/account pairs. The API can only read.
-- Keeping the marker in DB prevents falling back to unscanned delivery when
-- scanner settings change or a Backend starts without the test fixture config.
CREATE TABLE tnm_private.learning_file_security_fixtures (
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  PRIMARY KEY (lesson_id, account_id)
);
ALTER TABLE tnm_private.learning_file_security_fixtures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.learning_file_security_fixtures FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.learning_file_fixture_scope(p_lesson uuid, p_account uuid)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM tnm_private.learning_file_security_fixtures WHERE lesson_id=p_lesson) THEN 0
    WHEN EXISTS (SELECT 1 FROM tnm_private.learning_file_security_fixtures WHERE lesson_id=p_lesson AND account_id=p_account) THEN 1
    ELSE 2 END::smallint;
$function$;
REVOKE ALL ON FUNCTION tnm_private.learning_file_fixture_scope(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION tnm_private.learning_file_fixture_scope(uuid,uuid) TO tnm_backend;

COMMIT;
