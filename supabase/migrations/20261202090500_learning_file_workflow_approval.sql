BEGIN;
SET LOCAL lock_timeout='5s';

-- Empty by default. Only the database operator may approve this existing
-- attachment workflow for a specific environment and Storage origin.
CREATE TABLE tnm_private.learning_file_workflow_approval (
  policy_revision text PRIMARY KEY CHECK (policy_revision='lesson-attachment-v1'),
  release_environment text NOT NULL CHECK (release_environment IN ('staging','production')),
  storage_origin text NOT NULL CHECK (storage_origin ~ '^https://[a-z0-9]+([.-][a-z0-9]+)+$'),
  approved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.learning_file_workflow_approval ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.learning_file_workflow_approval
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.learning_file_workflow_scope(p_lesson uuid,p_account uuid)
RETURNS TABLE(scope smallint,release_environment text,storage_origin text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT CASE WHEN a.policy_revision IS NOT NULL THEN 3::smallint ELSE f.scope END,
    a.release_environment, a.storage_origin
  FROM (SELECT tnm_private.learning_file_fixture_scope(p_lesson,p_account) AS scope) f
  LEFT JOIN tnm_private.learning_file_workflow_approval a ON f.scope=0
$$;
REVOKE ALL ON FUNCTION tnm_private.learning_file_workflow_scope(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.learning_file_workflow_scope(uuid,uuid) TO tnm_backend;

-- Both original RPCs already call this fence. Existing fixture restrictions
-- take precedence, and approved use requires the new protocol revision.
CREATE OR REPLACE FUNCTION tnm_private.learning_file_require_protocol(p_lesson uuid,p_actor uuid,p_action text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE
  file_scope smallint;
BEGIN
  IF p_action NOT IN ('intent','replace-intent','complete','discard','download','download-check') THEN RETURN; END IF;
  SELECT s.scope INTO STRICT file_scope FROM tnm_private.learning_file_workflow_scope(p_lesson,p_actor) s;
  IF file_scope=2 THEN RAISE EXCEPTION 'Lesson material access denied' USING ERRCODE='LM002'; END IF;
  IF file_scope IN (1,3) AND (
      current_setting('tnm.learning_file_protocol_lesson',true) IS DISTINCT FROM p_lesson::text
      OR (file_scope=3 AND current_setting('tnm.learning_file_protocol_revision',true) IS DISTINCT FROM 'lesson-attachment-v1')
  ) THEN
    RAISE EXCEPTION 'Lesson file scan protocol required' USING ERRCODE='TF006';
  END IF;
END $$;
REVOKE ALL ON FUNCTION tnm_private.learning_file_require_protocol(uuid,uuid,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
COMMIT;
