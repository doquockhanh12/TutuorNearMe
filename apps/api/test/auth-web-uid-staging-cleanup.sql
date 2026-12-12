-- Run in the same transaction as the UID storage migration on the pinned staging project.
DO $$ BEGIN
 IF current_setting('tnm.auth_staging_cleanup_ref',true) IS DISTINCT FROM 'gxplhjprdiomwdrmjwge' THEN
   RAISE EXCEPTION 'AUTH_STAGING_CLEANUP_TARGET_REQUIRED' USING ERRCODE='42501';
 END IF;
END $$;
LOCK TABLE tnm_private.account_auth_state IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE legacy_uid_password_reset ON COMMIT DROP AS
 SELECT u.auth_user_id FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 WHERE u.role IN ('learner','tutor') GROUP BY u.auth_user_id HAVING count(DISTINCT s.password_record)>1;

UPDATE tnm_private.account_auth_state s SET password_record=NULL,
 credential_revision=s.credential_revision+1,session_epoch=s.session_epoch+1,updated_at=clock_timestamp()
FROM public.users u,legacy_uid_password_reset prior
WHERE u.auth_user_id=prior.auth_user_id AND u.role IN ('learner','tutor') AND s.account_id=u.id;

UPDATE auth.users a SET encrypted_password=NULL,updated_at=clock_timestamp()
FROM legacy_uid_password_reset prior WHERE a.id=prior.auth_user_id AND a.encrypted_password IS NOT NULL;

UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp()
FROM legacy_uid_password_reset prior WHERE b.auth_user_id=prior.auth_user_id AND b.revoked_at IS NULL;
