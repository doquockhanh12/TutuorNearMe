-- Trusted NestJS role only. Ownership is resolved by AuthGuard/IdentityService,
-- never by client-supplied IDs or a browser Data API policy.
BEGIN;

ALTER TABLE public.identity_verification_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verification_start_operations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verification_evidence_receipts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.identity_verification_sessions,
  public.identity_verification_start_operations, public.identity_verification_evidence_receipts
  FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT (id, user_id, provider, status, current_step, expires_at, created_at)
  ON public.identity_verification_sessions TO tnm_backend;
GRANT INSERT (id, user_id, provider, status, current_step, expires_at)
  ON public.identity_verification_sessions TO tnm_backend;
-- Start/resume only expires elapsed sessions; it cannot advance evidence steps or review state.
GRANT UPDATE (status, updated_at) ON public.identity_verification_sessions TO tnm_backend;
CREATE POLICY tnm_backend_identity_session_read
  ON public.identity_verification_sessions FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_identity_session_start
  ON public.identity_verification_sessions FOR INSERT TO tnm_backend
  WITH CHECK (provider = 'regula' AND status = 'in_progress' AND current_step = 'front');
CREATE POLICY tnm_backend_identity_session_expire
  ON public.identity_verification_sessions FOR UPDATE TO tnm_backend
  USING (status = 'in_progress' AND expires_at <= clock_timestamp())
  WITH CHECK (status = 'expired' AND expires_at <= clock_timestamp());

GRANT SELECT (user_id, operation_id, session_id)
  ON public.identity_verification_start_operations TO tnm_backend;
GRANT INSERT (user_id, operation_id, session_id)
  ON public.identity_verification_start_operations TO tnm_backend;
CREATE POLICY tnm_backend_identity_operation_read
  ON public.identity_verification_start_operations FOR SELECT TO tnm_backend USING (true);
CREATE POLICY tnm_backend_identity_operation_bind
  ON public.identity_verification_start_operations FOR INSERT TO tnm_backend
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.identity_verification_sessions s
    WHERE s.id = identity_verification_start_operations.session_id
      AND s.user_id = identity_verification_start_operations.user_id
      AND s.status = 'in_progress'
  ));

-- No evidence read/write, challenge/deadline edits, DELETE/TRUNCATE or verified-account grants.
-- Existing unique indexes, owner FK and replay receipts remain intact.
COMMIT;
