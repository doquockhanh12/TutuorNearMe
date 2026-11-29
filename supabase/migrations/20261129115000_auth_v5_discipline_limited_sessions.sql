BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE tnm_private.account_session_contexts
  ADD COLUMN access_scope text NOT NULL DEFAULT 'business' CHECK (access_scope IN ('business','limited'));

CREATE FUNCTION tnm_private.auth_v5_discipline_bases(p_account uuid)
RETURNS TABLE(restriction_id uuid, source text, starts_at timestamptz, ends_at timestamptz, lifted_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT a.id,b.source,a.starts_at,a.ends_at,a.lifted_at
  FROM public.users u
  JOIN LATERAL (
    SELECT x.accepting_restriction_id AS id, 'class_absence'::text AS source
    FROM tnm_private.class_absence_restriction_refs x WHERE x.account_id=u.id AND x.account_role=u.role
    UNION ALL
    SELECT x.accepting_id, 'class_termination'::text
    FROM tnm_private.class_termination_discipline_refs x WHERE x.account_id=u.id AND x.account_role=u.role
  ) b ON true
  JOIN public.account_restrictions a ON a.id=b.id AND a.user_id=u.id AND a.restriction_type='cannot_accept_classes'
  WHERE u.id=p_account AND u.role IN ('learner','tutor')
$$;

CREATE FUNCTION tnm_private.auth_v5_current_access_scope(p_account uuid,p_now timestamptz)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM tnm_private.auth_v5_discipline_bases(p_account) b
    WHERE b.lifted_at IS NULL AND b.starts_at<=p_now AND (b.ends_at IS NULL OR b.ends_at>p_now)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE r.status='accepted' AND p_account IN (r.learner_id,t.user_id) AND (
      NOT EXISTS (
        SELECT 1 FROM tnm_private.class_financial_settlements s
        JOIN public.ledger_transactions x ON x.id=s.ledger_transaction_id
        WHERE s.request_id=r.id AND s.tutor_user_id=t.user_id AND x.status='posted' AND x.posted_at IS NOT NULL
          AND x.transaction_type='class_settlement' AND x.reference_type='class_financial_closeout' AND x.reference_id=r.id
      ) OR EXISTS (
        SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id=r.id AND c.finalized_at IS NULL
      )
    )
  ) THEN 'limited' ELSE 'business' END
$$;

CREATE FUNCTION tnm_private.auth_v5_limited_scope_ends(p_account uuid, p_now timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE WHEN count(*) FILTER(WHERE b.ends_at IS NULL)=0 THEN max(b.ends_at) END
  FROM tnm_private.auth_v5_discipline_bases(p_account) b
  WHERE b.lifted_at IS NULL AND b.starts_at<=p_now AND (b.ends_at IS NULL OR b.ends_at>p_now)
$$;

CREATE FUNCTION tnm_private.auth_v5_revoke_mismatched_scope(p_account uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE stamp timestamptz := clock_timestamp(); changed integer;
BEGIN
  UPDATE public.app_session_bindings b SET revoked_at=stamp
  FROM tnm_private.account_session_contexts c
  WHERE c.account_id=p_account AND c.session_id=b.session_id AND b.session_kind='account'
    AND b.revoked_at IS NULL AND c.expires_at>stamp
    AND c.access_scope<>tnm_private.auth_v5_current_access_scope(p_account,stamp);
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed>0 THEN
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_account,'auth.v5.scope_changed','account',p_account,jsonb_build_object('revokedSessions',changed));
  END IF;
END $$;

CREATE FUNCTION tnm_private.auth_v5_sync_discipline_scope() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests; party uuid; tutor_account uuid;
BEGIN
  IF TG_TABLE_NAME IN ('class_absence_restriction_refs','class_termination_discipline_refs') THEN
    PERFORM tnm_private.auth_v5_revoke_mismatched_scope(NEW.account_id);
  ELSIF TG_TABLE_NAME='account_restrictions' THEN
    IF OLD.lifted_at IS DISTINCT FROM NEW.lifted_at OR OLD.ends_at IS DISTINCT FROM NEW.ends_at
      OR OLD.starts_at IS DISTINCT FROM NEW.starts_at THEN
      PERFORM tnm_private.auth_v5_revoke_mismatched_scope(NEW.user_id);
    END IF;
  ELSE
    SELECT * INTO r FROM public.tutoring_requests WHERE id=NEW.request_id;
    SELECT user_id INTO tutor_account FROM public.tutor_profiles WHERE id=r.tutor_id;
    -- Class decisions and settlement already hold both participant locks.
    FOR party IN SELECT u.id FROM public.users u WHERE u.id IN (r.learner_id,tutor_account) ORDER BY u.id
    LOOP
      PERFORM tnm_private.auth_v5_revoke_mismatched_scope(party);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER auth_v5_discipline_absence_scope AFTER INSERT OR UPDATE OF lifted_at
  ON tnm_private.class_absence_restriction_refs FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_sync_discipline_scope();
CREATE TRIGGER auth_v5_discipline_termination_scope AFTER INSERT OR UPDATE OF accepting_id
  ON tnm_private.class_termination_discipline_refs FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_sync_discipline_scope();
CREATE TRIGGER auth_v5_discipline_restore_scope AFTER UPDATE OF lifted_at,ends_at,starts_at
  ON public.account_restrictions FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_sync_discipline_scope();
CREATE TRIGGER auth_v5_discipline_settlement_scope AFTER INSERT
  ON tnm_private.class_financial_settlements FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_sync_discipline_scope();
CREATE TRIGGER auth_v5_discipline_case_scope AFTER INSERT OR UPDATE OF finalized_at
  ON tnm_private.class_appeal_cases FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_sync_discipline_scope();

DO $contract$
DECLARE definition text; anchor text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_session_guard()'::regprocedure),E'\r\n',E'\n');
  anchor:='OR NEW.expires_at<>OLD.expires_at OR NEW.refresh_revision<>OLD.refresh_revision+1';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 scope immutability'; END IF;
  EXECUTE replace(definition,anchor,anchor || ' OR NEW.access_scope IS DISTINCT FROM OLD.access_scope');

  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_session_lookup(uuid)'::regprocedure),E'\r\n',E'\n');
  anchor:='AND u.status=''active'' AND g.enabled';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 lookup scope'; END IF;
  EXECUTE replace(definition,anchor,anchor ||
    ' AND c.access_scope=tnm_private.auth_v5_current_access_scope(u.id,clock_timestamp())');

  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_session_open(uuid,uuid,bigint,bigint,uuid,uuid,text,text)'::regprocedure),E'\r\n',E'\n');
  anchor:='generation bigint;';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 open declaration'; END IF;
  definition:=replace(definition,anchor,anchor || ' scope text; stamp timestamptz; scope_expires timestamptz;');
  anchor:='  INSERT INTO tnm_private.account_session_contexts(session_id,account_id,grant_id,context_id,credential_revision,';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 context insert'; END IF;
  definition:=replace(definition,anchor,$src$  stamp:=clock_timestamp();
  scope:=tnm_private.auth_v5_current_access_scope(u.id,stamp);
  scope_expires:=least(stamp+interval '7 days',CASE WHEN scope='limited'
    THEN tnm_private.auth_v5_limited_scope_ends(u.id,stamp) END);
  PERFORM tnm_private.auth_v5_revoke_mismatched_scope(u.id);
  INSERT INTO tnm_private.account_session_contexts(access_scope,session_id,account_id,grant_id,context_id,credential_revision,$src$);
  anchor:=$src$    VALUES(p_session,u.id,g.id,p_context,s.credential_revision,g.revision,s.session_epoch,clock_timestamp()+interval '7 days',p_refresh_hash);$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 session lifetime'; END IF;
  definition:=replace(definition,anchor,$src$    VALUES(scope,p_session,u.id,g.id,p_context,s.credential_revision,g.revision,s.session_epoch,
      scope_expires,p_refresh_hash);$src$);
  anchor:=$src$'sessionId',p_session,'context',p_context);$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 open response'; END IF;
  EXECUTE replace(definition,anchor,$src$'sessionId',p_session,'context',p_context,'accessScope',scope,'expiresAt',scope_expires);$src$);

  definition:=replace(pg_get_functiondef(
    'tnm_private.auth_v5_session_switch(uuid,uuid,uuid,bigint,bigint,uuid,uuid,text,text)'::regprocedure),E'\r\n',E'\n');
  anchor:='  result:=tnm_private.auth_v5_session_open(p_target';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 switch authorization'; END IF;
  EXECUTE replace(definition,anchor,$src$  IF tnm_private.auth_v5_current_access_scope(source_account,clock_timestamp())<>'business'
    OR tnm_private.auth_v5_current_access_scope(p_target,clock_timestamp())<>'business' THEN
    RAISE EXCEPTION 'AUTH_REAUTHENTICATION_REQUIRED' USING ERRCODE='TA001';
  END IF;
$src$ || anchor);
  definition:=replace(pg_get_functiondef(
    'tnm_private.auth_v5_switch_receipt(uuid,uuid,text)'::regprocedure),E'\r\n',E'\n');
  anchor:='WHERE c.session_id=p_source;';
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'Unexpected Auth V5 switch replay scope'; END IF;
  EXECUTE replace(definition,anchor,$src$WHERE c.session_id=p_source AND c.access_scope='business'
   AND tnm_private.auth_v5_current_access_scope(c.account_id,clock_timestamp())='business';
 IF NOT FOUND THEN RAISE EXCEPTION 'AUTH_REAUTHENTICATION_REQUIRED' USING ERRCODE='TA001'; END IF;
 IF EXISTS (SELECT 1 FROM tnm_private.account_session_contexts target
   WHERE target.session_id=r.target_session_id AND target.access_scope<>'business') THEN
   RAISE EXCEPTION 'AUTH_REAUTHENTICATION_REQUIRED' USING ERRCODE='TA001'; END IF;$src$);
END $contract$;

CREATE FUNCTION tnm_private.auth_v5_session_access_scope(p_session uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT c.access_scope FROM tnm_private.account_session_contexts c
  JOIN tnm_private.auth_v5_session_lookup(p_session) l ON l.account_id=c.account_id
  WHERE c.session_id=p_session
$$;

CREATE FUNCTION tnm_private.auth_v5_account_discipline_history(p_account uuid,p_session uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'restrictions',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',r.id,'reason',r.reason,'type',r.restriction_type,'startsAt',r.starts_at,'endsAt',r.ends_at,'liftedAt',r.lifted_at)
      ORDER BY r.starts_at DESC,r.id) FROM (
        SELECT a.* FROM public.account_restrictions a WHERE a.user_id=s.account_id
        ORDER BY a.starts_at DESC,a.id LIMIT 100
      ) r),'[]'::jsonb),
    'warnings',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',w.id,'reason',w.reason,'issuedAt',w.issued_at,'revokedAt',w.revoked_at)
      ORDER BY w.issued_at DESC,w.id) FROM (
        SELECT a.* FROM public.account_warnings a WHERE a.user_id=s.account_id
        ORDER BY a.issued_at DESC,a.id LIMIT 100
      ) w),'[]'::jsonb))
  FROM tnm_private.auth_v5_session_lookup(p_session) s
  WHERE s.account_id=p_account AND s.role IN ('learner','tutor')
$$;

REVOKE ALL ON FUNCTION tnm_private.auth_v5_discipline_bases(uuid),
  tnm_private.auth_v5_current_access_scope(uuid,timestamptz),
  tnm_private.auth_v5_limited_scope_ends(uuid,timestamptz),tnm_private.auth_v5_revoke_mismatched_scope(uuid),
  tnm_private.auth_v5_sync_discipline_scope(),tnm_private.auth_v5_session_access_scope(uuid),
  tnm_private.auth_v5_account_discipline_history(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.auth_v5_session_access_scope(uuid),
  tnm_private.auth_v5_account_discipline_history(uuid,uuid) TO tnm_backend;

-- Existing scoped sessions must be made ineligible at deployment too.
DO $initial$
DECLARE account uuid;
BEGIN
  FOR account IN
    SELECT DISTINCT c.account_id FROM tnm_private.account_session_contexts c
    JOIN public.app_session_bindings b ON b.session_id=c.session_id
    WHERE b.revoked_at IS NULL AND c.expires_at>clock_timestamp()
      AND tnm_private.auth_v5_current_access_scope(c.account_id,clock_timestamp())='limited'
    ORDER BY c.account_id
  LOOP
    PERFORM 1 FROM public.users WHERE id=account FOR UPDATE;
    PERFORM tnm_private.auth_v5_revoke_mismatched_scope(account);
  END LOOP;
END $initial$;

COMMIT;
