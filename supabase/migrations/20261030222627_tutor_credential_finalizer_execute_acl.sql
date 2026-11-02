BEGIN;
SET LOCAL search_path=pg_catalog,public,tnm_private;

-- Supabase's postgres is not a superuser: revoke an owned function's ACL as its actual owner.
DO $$ BEGIN
  IF (SELECT pg_get_userbyid(proowner) FROM pg_proc
    WHERE oid='tnm_private.tutor_credential_delete_row(uuid)'::regprocedure)<>'tnm_credential_finalizer' THEN
    RAISE EXCEPTION 'Unexpected credential finalizer function owner';
  END IF;
END $$;
GRANT tnm_credential_finalizer TO postgres WITH SET TRUE, INHERIT FALSE;
SET LOCAL ROLE tnm_credential_finalizer;
REVOKE ALL ON FUNCTION tnm_private.tutor_credential_delete_row(uuid)
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_credential_delete_row(uuid) TO postgres;
RESET ROLE;
GRANT tnm_credential_finalizer TO postgres WITH SET FALSE, INHERIT FALSE;

DO $$
DECLARE v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon','authenticated','service_role','tnm_backend'] LOOP
    IF has_function_privilege(v_role,'tnm_private.tutor_credential_delete_row(uuid)','EXECUTE') THEN
      RAISE EXCEPTION 'Credential DELETE helper still executable by %',v_role;
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='tnm_private.tutor_credential_delete_row(uuid)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
    RAISE EXCEPTION 'Credential DELETE helper still executable by PUBLIC';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles member_role ON member_role.oid=m.member
    WHERE r.rolname='tnm_credential_finalizer' AND member_role.rolname='postgres' AND (m.set_option OR m.inherit_option)) THEN
    RAISE EXCEPTION 'Temporary credential finalizer privileges were not restored';
  END IF;
  IF NOT has_function_privilege('postgres','tnm_private.tutor_credential_delete_row(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Trusted credential cleanup function owner cannot execute DELETE helper';
  END IF;
END $$;
COMMIT;
