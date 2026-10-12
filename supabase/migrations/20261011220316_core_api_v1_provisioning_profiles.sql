-- Prepared local-only Core API Phase 1/2 privileges. Never applied to Cloud by this task.
BEGIN;
CREATE SCHEMA IF NOT EXISTS tnm_private;
REVOKE ALL ON SCHEMA tnm_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;

-- Supabase Auth truth is read only inside this restricted proof function, never by runtime table grants.
CREATE OR REPLACE FUNCTION tnm_private.registration_contact_matches(
  p_auth_user_id uuid, p_email text, p_email_verified_at timestamptz,
  p_phone text, p_phone_verified_at timestamptz
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $proof$
DECLARE v_auth record;
BEGIN
  SELECT email, email_confirmed_at, phone, phone_confirmed_at INTO v_auth
  FROM auth.users WHERE id = p_auth_user_id FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN
    (p_email_verified_at IS NULL OR
      (p_email IS NOT NULL AND lower(v_auth.email) IS NOT DISTINCT FROM lower(p_email)
       AND v_auth.email_confirmed_at IS NOT NULL
       AND p_email_verified_at IS NOT DISTINCT FROM v_auth.email_confirmed_at))
    AND
    (p_phone_verified_at IS NULL OR
      (p_phone IS NOT NULL AND v_auth.phone_confirmed_at IS NOT NULL
       AND ('+' || ltrim(v_auth.phone, '+')) IS NOT DISTINCT FROM p_phone
       AND p_phone_verified_at IS NOT DISTINCT FROM v_auth.phone_confirmed_at));
END;
$proof$;
REVOKE ALL ON FUNCTION tnm_private.registration_contact_matches(uuid,text,timestamptz,text,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION tnm_private.registration_contact_matches(uuid,text,timestamptz,text,timestamptz)
  TO tnm_backend;

create or replace function public.validate_user_profile_identity_v3()
returns trigger
language plpgsql
set search_path = public, auth, pg_temp
as $identity$
begin
  if new.date_of_birth is not null and new.date_of_birth >= current_date then
    raise exception 'date_of_birth must be earlier than the current date';
  end if;

  if tg_op = 'UPDATE' then
    if new.phone_e164 is distinct from old.phone_e164 then
      new.phone_verified_at := null;
    end if;

    if new.email is distinct from old.email then
      new.email_verified_at := null;
    end if;

    if old.identity_verification_status = 'verified'
       and (
         new.legal_name is distinct from old.legal_name
         or new.date_of_birth is distinct from old.date_of_birth
       ) then
      raise exception 'Verified legal identity fields require a re-verification workflow';
    end if;
  end if;

  -- Public verification timestamps may only mirror Supabase Auth truth.
  -- Only validate when the verification timestamp itself is being written/changed,
  -- so unrelated profile updates do not retroactively fail legacy rows.
  if tg_op = 'INSERT'
     or new.email_verified_at is distinct from old.email_verified_at
     or new.phone_verified_at is distinct from old.phone_verified_at then
    if not tnm_private.registration_contact_matches(
      new.auth_user_id, new.email, new.email_verified_at,
      new.phone_e164, new.phone_verified_at
    ) then
      raise exception 'Registration contacts changed; reload authenticated account'
        using errcode = '23514', constraint = 'registration_auth_contact_current';
    end if;
  end if;

  if new.identity_verification_status = 'verified' then
    if new.legal_name is null or new.date_of_birth is null or new.identity_verified_at is null then
      raise exception 'Verified identity requires legal_name, date_of_birth, and identity_verified_at';
    end if;

    if not exists (
      select 1
      from public.user_identity_documents d
      where d.user_id = new.id
        and d.verification_status = 'verified'
        and d.extracted_legal_name is not distinct from new.legal_name
        and d.extracted_date_of_birth is not distinct from new.date_of_birth
    ) then
      raise exception 'Verified public user identity must be backed by a matching verified identity document';
    end if;
  end if;

  return new;
end;
$identity$;

GRANT INSERT (auth_user_id, role, full_name, display_name, email, email_verified_at, phone_e164, phone_verified_at)
  ON public.users TO tnm_backend;
CREATE POLICY tnm_backend_user_provision ON public.users FOR INSERT TO tnm_backend WITH CHECK (
  role IN ('learner','tutor') AND status = 'active' AND identity_verification_status = 'unverified'
  AND legal_name IS NULL AND date_of_birth IS NULL AND identity_verified_at IS NULL
  AND default_address_id IS NULL
);
GRANT INSERT (user_id) ON public.learner_profiles, public.tutor_profiles TO tnm_backend;
CREATE POLICY tnm_backend_learner_provision ON public.learner_profiles FOR INSERT TO tnm_backend
  WITH CHECK (account_type = 'learner' AND EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = user_id AND u.role = 'learner' AND u.status = 'active'
  ));
CREATE POLICY tnm_backend_tutor_provision ON public.tutor_profiles FOR INSERT TO tnm_backend
  WITH CHECK (moderation_status = 'pending' AND approved_at IS NULL AND approved_by IS NULL
    AND rejected_at IS NULL AND rejected_by IS NULL AND verified_at IS NULL AND featured_at IS NULL
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.role = 'tutor' AND u.status = 'active'));

GRANT UPDATE (account_type) ON public.learner_profiles TO tnm_backend;
CREATE POLICY tnm_backend_learner_profile_update ON public.learner_profiles FOR UPDATE TO tnm_backend
  USING (true) WITH CHECK (account_type IN ('learner','parent'));
GRANT UPDATE (university, major, bio, teaching_approach, experience_months, session_minutes,
  max_travel_distance_meters) ON public.tutor_profiles TO tnm_backend;
-- Role, account state, legal identity, moderation and financial fields remain outside runtime write grants.
CREATE TABLE public.core_api_mutation_receipts (
  actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL,
  operation_kind varchar(40) NOT NULL CHECK (operation_kind IN ('learner_class','tutor_class','direct_request','class_offer')),
  payload_hash char(64) NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  response jsonb NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_user_id, operation_id)
);
ALTER TABLE public.core_api_mutation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.core_api_mutation_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.core_api_mutation_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.core_api_mutation_receipts TO tnm_backend;
GRANT INSERT (actor_user_id, operation_id, operation_kind, payload_hash, response)
  ON public.core_api_mutation_receipts TO tnm_backend;
CREATE POLICY tnm_backend_receipt_read ON public.core_api_mutation_receipts FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_receipt_insert ON public.core_api_mutation_receipts FOR INSERT TO tnm_backend WITH CHECK (true);
COMMIT;
