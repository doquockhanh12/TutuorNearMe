-- NestJS is a trusted server principal: HTTP ownership remains enforced by its services.
-- These policies are not browser/user policies. No password, deployment or connection change here.
-- Cloud operator must verify CREATEROLE and grant authority separately, then provision credentials out of band.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tnm_backend') THEN
    RAISE EXCEPTION 'tnm_backend already exists; inspect its ownership, membership and grants before adoption';
  END IF;
  CREATE ROLE tnm_backend LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO tnm_backend', current_database());
END $$;
GRANT USAGE ON SCHEMA public, auth TO tnm_backend;
-- NO schema CREATE, role membership, default grants, sequence or managed Auth mutation grants.
-- All current application insert IDs are UUIDs; no application sequence is consumed.
-- IdentityService's identity_verification_sessions is absent from schema/migrations and
-- IdentityModule is not mounted by AppModule: no guessed table or future KYC write grant.

-- UsersService, LearnersService, TutorsService and trigger role/identity validation.
GRANT SELECT (id, auth_user_id, username, full_name, display_name, email, phone_e164,
  role, status, timezone, default_address_id, email_verified_at, phone_verified_at,
  created_at, updated_at, legal_name, date_of_birth, identity_verification_status,
  identity_verified_at) ON public.users TO tnm_backend;
GRANT UPDATE (display_name, default_address_id, date_of_birth) ON public.users TO tnm_backend;
GRANT SELECT (id, user_id, verification_status, extracted_legal_name, extracted_date_of_birth)
  ON public.user_identity_documents TO tnm_backend;

-- Exact read dependencies of the implemented modules and their invoker triggers.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'user_identity_documents', 'learner_profiles', 'user_addresses',
    'tutor_profiles', 'tutor_formats', 'tutor_subjects', 'tutor_levels',
    'subjects', 'education_levels', 'disciplines', 'skill_levels',
    'tutor_availability_slots', 'tutor_offerings', 'tutor_offering_formats',
    'class_posts', 'class_post_schedule_slots', 'class_applications', 'class_listing_prices',
    'tutoring_requests', 'request_schedule_slots', 'request_formats', 'request_subjects', 'request_levels',
    'confirmed_schedule_slots', 'lessons', 'commercial_offers', 'offer_session_slots',
    'messages', 'conversations', 'conversation_participants', 'escrows', 'platform_settings',
    'financial_accounts', 'ledger_entries', 'ledger_transactions', 'notifications',
    'user_identity_correction_requests'
  ] LOOP
    EXECUTE format('CREATE POLICY tnm_backend_read ON public.%I FOR SELECT TO tnm_backend USING (true)', t);
    IF t NOT IN ('users', 'user_identity_documents') THEN
      EXECUTE format('GRANT SELECT ON public.%I TO tnm_backend', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT ON public.financial_account_balances TO tnm_backend;

-- Only operations already present in NestJS; financial/approval/identity truth is read-only.
-- Prisma CREATE explicitly emits DEFAULT for omitted columns, requiring table INSERT
-- on these exact tables. UPDATE stays column-scoped; RLS restricts initial business states.
GRANT INSERT ON public.user_addresses, public.tutor_availability_slots, public.tutor_offerings,
  public.tutor_offering_formats, public.class_posts, public.class_post_schedule_slots,
  public.class_applications, public.tutoring_requests, public.request_formats,
  public.request_schedule_slots, public.confirmed_schedule_slots, public.lessons,
  public.commercial_offers, public.offer_session_slots TO tnm_backend;
GRANT UPDATE (base_address_id, availability_revision, updated_at) ON public.tutor_profiles TO tnm_backend;
GRANT INSERT (tutor_id, subject_id) ON public.tutor_subjects TO tnm_backend;
GRANT DELETE ON public.tutor_subjects TO tnm_backend;
GRANT UPDATE (status, invalidated_at, invalidated_reason, invalidated_by_request_id, updated_at)
  ON public.tutor_availability_slots TO tnm_backend;
GRANT INSERT (tutor_offering_id, fee_per_session_minor, currency)
  ON public.class_listing_prices TO tnm_backend;
GRANT UPDATE (status, selected_application_id, updated_at) ON public.class_posts TO tnm_backend;
GRANT UPDATE (status, selected_at, updated_at) ON public.class_applications TO tnm_backend;
GRANT UPDATE (status, accepted_at, updated_at) ON public.tutoring_requests TO tnm_backend;
GRANT UPDATE (status, accepted_at, updated_at) ON public.commercial_offers TO tnm_backend;
GRANT INSERT (user_id, requested_legal_name, requested_date_of_birth, reason)
  ON public.user_identity_correction_requests TO tnm_backend;

DO $$
DECLARE t text; initial_state text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'user_addresses', 'tutor_subjects', 'tutor_availability_slots', 'tutor_offerings',
    'tutor_offering_formats', 'class_listing_prices', 'class_posts', 'class_post_schedule_slots',
    'class_applications', 'tutoring_requests', 'request_formats', 'request_schedule_slots',
    'confirmed_schedule_slots', 'lessons', 'commercial_offers', 'offer_session_slots',
    'user_identity_correction_requests'
  ] LOOP
    initial_state := CASE t
      WHEN 'class_posts' THEN 'status = ''open'' AND moderation_status = ''pending'' AND moderated_by IS NULL AND moderated_at IS NULL AND selected_application_id IS NULL'
      WHEN 'class_applications' THEN 'status = ''submitted'' AND selected_at IS NULL AND withdrawn_at IS NULL'
      WHEN 'tutoring_requests' THEN 'status = ''pending'' AND accepted_at IS NULL AND rejected_at IS NULL AND cancelled_at IS NULL'
      WHEN 'tutor_availability_slots' THEN 'status = ''available'' AND invalidated_at IS NULL AND invalidated_by_request_id IS NULL'
      WHEN 'lessons' THEN 'status = ''scheduled'' AND completed_at IS NULL'
      WHEN 'commercial_offers' THEN 'status = ''pending'' AND accepted_at IS NULL AND declined_at IS NULL'
      ELSE 'true'
    END;
    EXECUTE format('CREATE POLICY tnm_backend_insert ON public.%I FOR INSERT TO tnm_backend WITH CHECK (%s)', t, initial_state);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['users', 'tutor_profiles', 'tutor_availability_slots', 'class_posts',
    'class_applications', 'tutoring_requests', 'commercial_offers'] LOOP
    EXECUTE format('CREATE POLICY tnm_backend_update ON public.%I FOR UPDATE TO tnm_backend USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
CREATE POLICY tnm_backend_subject_delete ON public.tutor_subjects FOR DELETE TO tnm_backend USING (true);
-- Trigger bodies run automatically; only this nested invoker helper needs direct EXECUTE.
GRANT EXECUTE ON FUNCTION public.class_schedule_fits_tutor_availability_v3(uuid, uuid) TO tnm_backend;

-- Registry SELECT/row locks and monotonic counter writes. Admission stays Auth-owned.
GRANT SELECT ON public.app_session_generation, public.app_session_user_barriers,
  public.app_session_bindings, public.app_session_revoke_all_operations TO tnm_backend;
GRANT UPDATE (generation, updated_at) ON public.app_session_generation TO tnm_backend;
GRANT INSERT (auth_user_id, min_generation) ON public.app_session_user_barriers TO tnm_backend;
GRANT UPDATE (min_generation, updated_at) ON public.app_session_user_barriers TO tnm_backend;
GRANT INSERT (session_id, auth_user_id, admission_generation, revoked_at)
  ON public.app_session_bindings TO tnm_backend;
GRANT UPDATE (revoked_at) ON public.app_session_bindings TO tnm_backend;
GRANT INSERT (auth_user_id, operation_id, resulting_generation)
  ON public.app_session_revoke_all_operations TO tnm_backend;
CREATE POLICY tnm_backend_generation_read ON public.app_session_generation FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_generation_update ON public.app_session_generation FOR UPDATE TO tnm_backend USING (true) WITH CHECK (true);
CREATE POLICY tnm_backend_barrier_read ON public.app_session_user_barriers FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_barrier_insert ON public.app_session_user_barriers FOR INSERT TO tnm_backend WITH CHECK (min_generation = 0);
CREATE POLICY tnm_backend_barrier_update ON public.app_session_user_barriers FOR UPDATE TO tnm_backend USING (true) WITH CHECK (true);
CREATE POLICY tnm_backend_binding_read ON public.app_session_bindings FOR SELECT TO tnm_backend USING (true);
-- The INSERT side of UPSERT may create ONLY a revoked tombstone, never a live admission.
CREATE POLICY tnm_backend_binding_insert ON public.app_session_bindings FOR INSERT TO tnm_backend
  WITH CHECK (admission_generation IS NULL AND revoked_at IS NOT NULL);
CREATE POLICY tnm_backend_binding_revoke ON public.app_session_bindings FOR UPDATE TO tnm_backend
  USING (true) WITH CHECK (revoked_at IS NOT NULL);
CREATE POLICY tnm_backend_receipt_read ON public.app_session_revoke_all_operations FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_receipt_insert ON public.app_session_revoke_all_operations FOR INSERT TO tnm_backend WITH CHECK (true);
REVOKE EXECUTE ON FUNCTION public.auth02_session_admission(jsonb) FROM tnm_backend;
-- Existing immutable triggers and FORCE RLS remain untouched. No registry DELETE/TRUNCATE grants.
COMMIT;
