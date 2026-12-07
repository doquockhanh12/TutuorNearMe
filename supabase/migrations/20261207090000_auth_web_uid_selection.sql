BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep account revisions and grants as session boundaries. A UID password is
-- represented by the same record in every role that uses it.
CREATE FUNCTION tnm_private.auth_v5_uid_password(p_uid uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('record', CASE WHEN count(DISTINCT s.password_record)=1 THEN min(s.password_record) END,
   'conflicted', count(DISTINCT s.password_record)>1)
 FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
 WHERE u.auth_user_id=p_uid AND u.role IN ('learner','tutor')
$$;

CREATE FUNCTION tnm_private.auth_v5_web_identity(p_kind text,p_value text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH matched AS MATERIALIZED (
   SELECT a.id FROM auth.users a
   WHERE ((p_kind='email' AND a.email_confirmed_at IS NOT NULL AND lower(a.email)=lower(p_value))
       OR (p_kind='phone' AND a.phone_confirmed_at IS NOT NULL AND ltrim(a.phone,'+')=ltrim(p_value,'+')))
     AND EXISTS (SELECT 1 FROM public.users u WHERE u.auth_user_id=a.id AND u.role IN ('learner','tutor'))
   UNION ALL
   SELECT u.auth_user_id FROM public.users u WHERE p_kind='username' AND lower(u.username)=lower(p_value)
     AND u.role IN ('learner','tutor')
   LIMIT 2
 )
 SELECT jsonb_build_object('uid', id, 'password', tnm_private.auth_v5_uid_password(id))
 FROM matched WHERE (SELECT count(*) FROM matched)=1
$$;

CREATE FUNCTION tnm_private.auth_v5_web_roles(p_uid uuid)
RETURNS TABLE(id uuid,role text,scope text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.role::text,CASE WHEN u.status='active'
   THEN tnm_private.auth_v5_current_access_scope(u.id,clock_timestamp()) ELSE 'unavailable' END
 FROM public.users u WHERE u.auth_user_id=p_uid AND u.role IN ('learner','tutor')
 ORDER BY CASE WHEN u.role='tutor' THEN 0 ELSE 1 END
$$;

CREATE FUNCTION tnm_private.auth_v5_share_password(p_account uuid,p_record text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 UPDATE tnm_private.account_auth_state s SET password_record=p_record,
   credential_revision=s.credential_revision+1,session_epoch=s.session_epoch+1,updated_at=clock_timestamp()
 FROM public.users target, public.users source
 WHERE source.id=p_account AND source.role IN ('learner','tutor') AND target.auth_user_id=source.auth_user_id
   AND target.role IN ('learner','tutor') AND target.id<>source.id AND s.account_id=target.id
   AND s.password_record IS DISTINCT FROM p_record;
 UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp()
 FROM tnm_private.account_session_contexts c, public.users target, public.users source,
      tnm_private.account_auth_state s
 WHERE source.id=p_account AND source.role IN ('learner','tutor') AND target.auth_user_id=source.auth_user_id
   AND target.id<>source.id AND target.id=c.account_id AND s.account_id=target.id
   AND c.credential_revision<>s.credential_revision AND c.session_id=b.session_id AND b.revoked_at IS NULL;
END $$;

DO $migration$
DECLARE definition text; anchor text; signature regprocedure;
BEGIN
 definition:=pg_get_functiondef('tnm_private.auth_v5_provision(uuid,text,text,uuid,text,uuid,uuid)'::regprocedure);
 anchor:='AND tnm_private.auth_v5_current_access_scope(account_id,clock_timestamp())=''business'') THEN';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected role provision contract'; END IF;
 definition:=replace(definition,anchor,$source$AND tnm_private.auth_v5_current_access_scope(account_id,clock_timestamp())='business')
   AND NOT EXISTS(SELECT 1 FROM tnm_private.auth_flows f WHERE f.id=p_source AND f.id=p_operation
     AND f.kind IN ('selection','oauth') AND f.auth_user_id=p_uid AND f.state='processing'
     AND f.claim_id IS NOT NULL AND f.expires_at>clock_timestamp()) THEN$source$);
 definition:=replace(definition,$old$p_method NOT IN('email_password','phone_password','google')$old$,
   $new$p_method NOT IN('email_password','phone_password','google','facebook') OR (p_method='facebook' AND p_source IS NULL)$new$);
 definition:=replace(definition,$old$p_method='google' AND NOT EXISTS(SELECT 1 FROM auth.identities WHERE id=p_identity AND user_id=p_uid AND provider='google')$old$,
   $new$p_method IN('google','facebook') AND NOT EXISTS(SELECT 1 FROM auth.identities WHERE id=p_identity AND user_id=p_uid AND provider=p_method)$new$);
 definition:=replace(definition,$old$CASE WHEN p_method='google' THEN p_identity END$old$,
   $new$CASE WHEN p_method IN('google','facebook') THEN p_identity END$new$);
 anchor:=' name:=''tnm_''';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected role credential contract'; END IF;
 EXECUTE replace(definition,anchor,$source$ IF p_source IS NOT NULL AND p_method IN ('email_password','phone_password') AND
   (tnm_private.auth_v5_uid_password(p_uid)->>'record') IS DISTINCT FROM p_password THEN
   RAISE EXCEPTION 'AUTH_UID_PASSWORD_CHANGED' USING ERRCODE='TA409'; END IF;
$source$ || anchor);

 FOREACH signature IN ARRAY ARRAY[
   'tnm_private.auth_v5_password_change(uuid,uuid,bigint,text,uuid,text)'::regprocedure,
   'tnm_private.auth_v5_password_reset(uuid,uuid,bigint,text,uuid,text,text,text)'::regprocedure
 ] LOOP
   definition:=pg_get_functiondef(signature);
   anchor:='PERFORM 1 FROM public.users WHERE id=p_account';
   IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected password lock contract in %', signature; END IF;
   definition:=replace(definition,anchor,$source$PERFORM pg_advisory_xact_lock(hashtextextended(u.auth_user_id::text,5))
     FROM public.users u WHERE u.id=p_account;
   $source$ || anchor);
   anchor:='UPDATE tnm_private.account_auth_state SET password_record=p_record';
   IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected UID credential mutation in %', signature; END IF;
   definition:=replace(definition,anchor,$source$IF EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_account
     AND (tnm_private.auth_v5_uid_password(u.auth_user_id)->>'conflicted')::boolean) THEN
     RAISE EXCEPTION 'AUTH_UID_PASSWORD_CONFLICT' USING ERRCODE='TA409'; END IF;
   $source$ || anchor);
   anchor:='UPDATE public.app_session_bindings b SET revoked_at=clock_timestamp()';
   IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected password revocation contract in %', signature; END IF;
   EXECUTE replace(definition,anchor,$source$PERFORM tnm_private.auth_v5_share_password(p_account,p_record);
   $source$ || anchor);
 END LOOP;

 definition:=pg_get_functiondef('tnm_private.auth_v5_grant_link(uuid,text,uuid,text,uuid,text)'::regprocedure);
 anchor:=' PERFORM 1 FROM public.users WHERE id=l.account_id';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected link lock contract'; END IF;
 definition:=replace(definition,anchor,$source$ PERFORM pg_advisory_xact_lock(hashtextextended(u.auth_user_id::text,5))
   FROM public.users u WHERE u.id=l.account_id;
$source$ || anchor);
 anchor:='  IF s.password_record IS NULL THEN';
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'Unexpected link password contract'; END IF;
 definition:=replace(definition,anchor,$source$  IF l.role IN ('learner','tutor') THEN
   IF (tnm_private.auth_v5_uid_password(l.auth_user_id)->>'conflicted')::boolean THEN
     RAISE EXCEPTION 'AUTH_UID_PASSWORD_CONFLICT' USING ERRCODE='TA409'; END IF;
   p_password:=coalesce(tnm_private.auth_v5_uid_password(l.auth_user_id)->>'record',p_password);
  END IF;
$source$ || anchor);
 EXECUTE definition;
END $migration$;

REVOKE ALL ON FUNCTION tnm_private.auth_v5_uid_password(uuid),tnm_private.auth_v5_web_identity(text,text),
  tnm_private.auth_v5_web_roles(uuid),tnm_private.auth_v5_share_password(uuid,text)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_uid_password(uuid),tnm_private.auth_v5_web_identity(text,text),
  tnm_private.auth_v5_web_roles(uuid) TO tnm_backend;
COMMIT;
