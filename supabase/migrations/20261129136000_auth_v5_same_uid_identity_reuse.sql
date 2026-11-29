BEGIN;
SET LOCAL lock_timeout='5s';

-- A role can reference an existing result without creating another KYC document.
CREATE TABLE tnm_private.auth_v5_reused_identity (
  account_id uuid PRIMARY KEY REFERENCES public.users(id),
  source_document_id uuid NOT NULL REFERENCES public.user_identity_documents(id),
  reused_at timestamptz NOT NULL,
  invalidated_at timestamptz,
  CHECK (invalidated_at IS NULL OR invalidated_at >= reused_at)
);
CREATE INDEX auth_v5_reused_identity_source_idx
  ON tnm_private.auth_v5_reused_identity(source_document_id) WHERE invalidated_at IS NULL;
ALTER TABLE tnm_private.auth_v5_reused_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.auth_v5_reused_identity FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.auth_v5_reused_identity
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.auth_v5_reused_identity_document(p_account uuid,p_uid uuid,p_at timestamptz)
RETURNS TABLE(document_number_hash bytea,extracted_legal_name text,extracted_date_of_birth date,verified_at timestamptz)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT d.document_number_hash,d.extracted_legal_name::text,d.extracted_date_of_birth,d.verified_at
  FROM tnm_private.auth_v5_reused_identity r
  JOIN public.user_identity_documents d ON d.id=r.source_document_id AND d.user_id<>r.account_id
  JOIN public.users source ON source.id=d.user_id AND source.auth_user_id=p_uid
  JOIN public.user_identity_fingerprints f ON f.document_number_hash=d.document_number_hash AND f.auth_user_id=p_uid
  WHERE r.account_id=p_account AND r.invalidated_at IS NULL
    AND source.role IN ('learner','tutor') AND d.verification_status='verified'
    AND d.verified_at<=p_at
    AND (d.expires_at IS NULL OR d.expires_at>=(p_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
$$;

-- Preserve direct-document validation and accept an exact, server-created citation as well.
DO $contract$
DECLARE definition text; anchor text;
BEGIN
  definition:=replace(pg_get_functiondef('public.validate_user_profile_identity_v3()'::regprocedure),chr(13),'');
  anchor:=$src$    ) then
      raise exception 'Verified public user identity must be backed by a matching verified identity document';$src$;
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected verified profile identity contract';
  END IF;
  EXECUTE replace(definition,anchor,$src$    ) and not exists (
      select 1
      from tnm_private.auth_v5_reused_identity_document(new.id,new.auth_user_id,clock_timestamp()) d
      where d.extracted_legal_name = new.legal_name
        and d.extracted_date_of_birth = new.date_of_birth
        and d.verified_at = new.identity_verified_at
    ) then
      raise exception 'Verified public user identity must be backed by a matching verified identity document';$src$);
END $contract$;
ALTER FUNCTION public.validate_user_profile_identity_v3() SECURITY DEFINER SET search_path TO pg_catalog;

CREATE FUNCTION tnm_private.auth_v5_reuse_sibling_identity(p_account uuid,p_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE proof record;
BEGIN
  SELECT d.id,d.extracted_legal_name,d.extracted_date_of_birth,d.verified_at INTO STRICT proof
  FROM public.users target
  JOIN public.users source ON source.auth_user_id=target.auth_user_id AND source.id<>target.id
    AND source.role IN ('learner','tutor') AND source.role<>target.role AND source.status='active'
    AND source.identity_verification_status='verified'
  JOIN public.user_identity_documents d ON d.user_id=source.id AND d.verification_status='verified'
    AND d.extracted_legal_name=source.legal_name AND d.extracted_date_of_birth=source.date_of_birth
    AND d.verified_at=source.identity_verified_at
  JOIN public.user_identity_fingerprints f ON f.document_number_hash=d.document_number_hash
    AND f.auth_user_id=target.auth_user_id
  WHERE target.id=p_account AND target.role IN ('learner','tutor') AND target.status='active'
    AND target.identity_verification_status='unverified'
    AND d.verified_at<=p_at
    AND extract(year FROM age((p_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,d.extracted_date_of_birth))>=18
    AND (d.expires_at IS NULL OR d.expires_at >= (p_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_identity_documents own WHERE own.user_id=target.id
        AND own.verification_status IN ('pending','verified')
    )
  FOR SHARE OF d NOWAIT;

  INSERT INTO tnm_private.auth_v5_reused_identity(account_id,source_document_id,reused_at)
  VALUES(p_account,proof.id,p_at);
  UPDATE public.users SET legal_name=proof.extracted_legal_name,date_of_birth=proof.extracted_date_of_birth,
    identity_verification_status='verified',identity_verified_at=proof.verified_at,updated_at=p_at
  WHERE id=p_account;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id)
  VALUES(p_account,'auth.v5.identity_reused','account',p_account);
  RETURN true;
EXCEPTION WHEN no_data_found OR too_many_rows THEN
  RETURN false;
END $$;

DO $contract$
DECLARE definition text;
BEGIN
  definition:=replace(pg_get_functiondef('tnm_private.auth_v5_activate_role(uuid,uuid,uuid)'::regprocedure),chr(13),'');
  IF strpos(definition,'  IF actor.identity_verification_status')=0 OR
     strpos(definition,'    OR NOT tnm_private.class_party_onboarding_prerequisites')=0 THEN
    RAISE EXCEPTION 'Unexpected Auth V5 activation identity contract';
  END IF;
  definition:=replace(definition,'  IF actor.identity_verification_status',$src$  IF NOT tnm_private.class_party_onboarding_prerequisites(actor.id,actor.role::text,stamp) THEN
    RAISE EXCEPTION 'AUTH_ONBOARDING_INCOMPLETE' USING ERRCODE='TA428';
  END IF;

  IF (actor.identity_verification_status$src$);
  definition:=replace(definition,$src$    OR NOT tnm_private.class_party_onboarding_prerequisites(actor.id,actor.role::text,stamp) THEN$src$,
    $src$    ) AND NOT tnm_private.auth_v5_reuse_sibling_identity(actor.id,stamp) THEN$src$);
  EXECUTE definition;
END $contract$;

CREATE FUNCTION tnm_private.auth_v5_class_identity_fingerprints(p_account uuid,p_at timestamptz)
RETURNS TABLE(document_number_hash bytea)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT d.document_number_hash
  FROM public.users u
  JOIN public.user_identity_documents d ON d.user_id=u.id AND d.extracted_date_of_birth=u.date_of_birth
  JOIN public.user_identity_fingerprints f ON f.document_number_hash=d.document_number_hash AND f.auth_user_id=u.auth_user_id
  WHERE u.id=p_account AND d.verification_status='verified'
  UNION
  SELECT d.document_number_hash
  FROM public.users u
  CROSS JOIN LATERAL tnm_private.auth_v5_reused_identity_document(u.id,u.auth_user_id,p_at) d
  WHERE u.id=p_account AND d.extracted_date_of_birth=u.date_of_birth AND d.extracted_legal_name=u.legal_name
    AND d.verified_at=u.identity_verified_at
$$;

CREATE OR REPLACE FUNCTION tnm_private.new_class_identity_failure(p_learner uuid,p_tutor uuid) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE
    WHEN learner.auth_user_id=tutor.auth_user_id THEN 'TE002'
    WHEN learner.auth_user_id IS NULL OR tutor.auth_user_id IS NULL
      OR learner.role IS DISTINCT FROM 'learner' OR tutor.role IS DISTINCT FROM 'tutor'
      OR learner.status IS DISTINCT FROM 'active' OR tutor.status IS DISTINCT FROM 'active'
      OR learner.identity_verification_status IS DISTINCT FROM 'verified'
      OR tutor.identity_verification_status IS DISTINCT FROM 'verified'
      OR learner.date_of_birth IS NULL OR tutor.date_of_birth IS NULL
      OR extract(year FROM age((stamp.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,learner.date_of_birth))<18
      OR extract(year FROM age((stamp.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,tutor.date_of_birth))<18
      OR NOT (
        SELECT count(*)=2 AND count(DISTINCT party.account_id)=2 AND count(DISTINCT proof.document_number_hash)=2
        FROM (VALUES (p_learner),(p_tutor)) party(account_id)
        CROSS JOIN LATERAL tnm_private.auth_v5_class_identity_fingerprints(party.account_id,stamp.at) proof
      ) THEN 'TE003'
  END
  FROM (SELECT clock_timestamp() AS at) stamp
  LEFT JOIN public.users learner ON learner.id=p_learner
  LEFT JOIN public.users tutor ON tutor.id=p_tutor
$$;

CREATE FUNCTION tnm_private.auth_v5_invalidate_reused_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF OLD.verification_status<>'verified' OR NEW.verification_status='verified' THEN RETURN NEW; END IF;

  WITH invalidated AS (
    UPDATE tnm_private.auth_v5_reused_identity
    SET invalidated_at=clock_timestamp()
    WHERE source_document_id=NEW.id AND invalidated_at IS NULL
    RETURNING account_id
  )
  UPDATE public.users u
  SET identity_verification_status=CASE WHEN EXISTS (
      SELECT 1 FROM public.user_identity_documents d WHERE d.user_id=u.id AND d.verification_status='pending'
    ) THEN 'pending' ELSE 'unverified' END,
    identity_verified_at=NULL,updated_at=clock_timestamp()
  FROM invalidated r
  WHERE u.id=r.account_id AND u.identity_verification_status='verified'
    AND u.identity_verified_at=OLD.verified_at
    AND NOT EXISTS (
      SELECT 1 FROM public.user_identity_documents d WHERE d.user_id=u.id AND d.verification_status='verified'
        AND d.extracted_legal_name=u.legal_name AND d.extracted_date_of_birth=u.date_of_birth
        AND d.verified_at=u.identity_verified_at
    );
  RETURN NEW;
END $$;

CREATE TRIGGER auth_v5_invalidate_reused_identity
AFTER UPDATE OF verification_status ON public.user_identity_documents
FOR EACH ROW EXECUTE FUNCTION tnm_private.auth_v5_invalidate_reused_identity();

REVOKE ALL ON FUNCTION tnm_private.auth_v5_reused_identity_document(uuid,uuid,timestamptz),
  tnm_private.auth_v5_reuse_sibling_identity(uuid,timestamptz),
  tnm_private.auth_v5_class_identity_fingerprints(uuid,timestamptz),
  tnm_private.auth_v5_invalidate_reused_identity()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
