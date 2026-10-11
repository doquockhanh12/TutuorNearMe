-- AUTH-01 persistence only. DO NOT activate registry enforcement before integration.
-- Auth hook is intentionally omitted: cached v2.197.0 metadata does not prove installed compatibility.
-- Future trusted admission: global FOR SHARE -> owner FOR UPDATE, insert generation once.
-- Known IDs must keep owner/generation/tombstone; unknown refresh cannot enroll.
-- Revoke-all linearizes at commit: later fresh admission may use the new generation.
-- Runtime role is UNKNOWN. Grant exact column privileges/RLS to the verified nonowner role
-- in a separately reviewed integration migration before using these tables. Never grant clients access.
-- No cleanup is authorized: tombstones, barriers and idempotency receipts must remain durable.

BEGIN;

CREATE TABLE public.app_session_generation (
  id smallint NOT NULL,
  generation bigint NOT NULL DEFAULT 0,
  updated_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT app_session_generation_pkey PRIMARY KEY (id),
  CONSTRAINT app_session_generation_singleton_check CHECK (id = 1),
  CONSTRAINT app_session_generation_nonnegative_check CHECK (generation >= 0)
);

INSERT INTO public.app_session_generation (id, generation) VALUES (1, 0);

CREATE TABLE public.app_session_user_barriers (
  auth_user_id uuid NOT NULL,
  min_generation bigint NOT NULL DEFAULT 0,
  updated_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT app_session_user_barriers_pkey PRIMARY KEY (auth_user_id),
  CONSTRAINT app_session_user_barriers_nonnegative_check CHECK (min_generation >= 0)
);

CREATE TABLE public.app_session_bindings (
  session_id uuid NOT NULL,
  auth_user_id uuid NOT NULL,
  admission_generation bigint,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at timestamptz(6),
  CONSTRAINT app_session_bindings_pkey PRIMARY KEY (session_id),
  CONSTRAINT app_session_bindings_auth_user_id_fkey FOREIGN KEY (auth_user_id)
    REFERENCES public.app_session_user_barriers (auth_user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT app_session_bindings_nonnegative_check CHECK (admission_generation IS NULL OR admission_generation >= 0),
  CONSTRAINT app_session_bindings_admitted_or_revoked_check CHECK (admission_generation IS NOT NULL OR revoked_at IS NOT NULL)
);

CREATE INDEX app_session_bindings_owner_generation_idx
  ON public.app_session_bindings (auth_user_id, admission_generation);

CREATE TABLE public.app_session_revoke_all_operations (
  auth_user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  resulting_generation bigint NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT app_session_revoke_all_operations_pkey PRIMARY KEY (auth_user_id, operation_id),
  CONSTRAINT app_session_revoke_all_operations_auth_user_id_fkey FOREIGN KEY (auth_user_id)
    REFERENCES public.app_session_user_barriers (auth_user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT app_session_revoke_all_operations_positive_check CHECK (resulting_generation > 0)
);

CREATE FUNCTION public.auth01_guard_session_persistence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $guard$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'AUTH-01 security state cannot be removed' USING ERRCODE = '55000';
  END IF;

  IF TG_TABLE_NAME = 'app_session_generation' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.generation < OLD.generation THEN
      RAISE EXCEPTION 'AUTH-01 generation cannot decrease or change identity' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'app_session_user_barriers' THEN
    IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id OR NEW.min_generation < OLD.min_generation THEN
      RAISE EXCEPTION 'AUTH-01 owner barrier cannot decrease or change identity' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'app_session_bindings' THEN
    IF NEW.session_id IS DISTINCT FROM OLD.session_id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.admission_generation IS DISTINCT FROM OLD.admission_generation
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
      RAISE EXCEPTION 'AUTH-01 binding and committed revocation are immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'app_session_revoke_all_operations' THEN
    RAISE EXCEPTION 'AUTH-01 revocation receipt is immutable' USING ERRCODE = '23514';
  ELSE
    RAISE EXCEPTION 'Unexpected AUTH-01 trigger target' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$guard$;

CREATE TRIGGER app_session_generation_immutable
  BEFORE UPDATE OR DELETE ON public.app_session_generation
  FOR EACH ROW EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_user_barriers_immutable
  BEFORE UPDATE OR DELETE ON public.app_session_user_barriers
  FOR EACH ROW EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_bindings_immutable
  BEFORE UPDATE OR DELETE ON public.app_session_bindings
  FOR EACH ROW EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_revoke_all_operations_immutable
  BEFORE UPDATE OR DELETE ON public.app_session_revoke_all_operations
  FOR EACH ROW EXECUTE FUNCTION public.auth01_guard_session_persistence();

CREATE TRIGGER app_session_generation_no_truncate
  BEFORE TRUNCATE ON public.app_session_generation
  FOR EACH STATEMENT EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_user_barriers_no_truncate
  BEFORE TRUNCATE ON public.app_session_user_barriers
  FOR EACH STATEMENT EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_bindings_no_truncate
  BEFORE TRUNCATE ON public.app_session_bindings
  FOR EACH STATEMENT EXECUTE FUNCTION public.auth01_guard_session_persistence();
CREATE TRIGGER app_session_revoke_all_operations_no_truncate
  BEFORE TRUNCATE ON public.app_session_revoke_all_operations
  FOR EACH STATEMENT EXECUTE FUNCTION public.auth01_guard_session_persistence();

ALTER TABLE public.app_session_generation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_generation FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_user_barriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_user_barriers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_bindings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_revoke_all_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_session_revoke_all_operations FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_session_generation, public.app_session_user_barriers,
  public.app_session_bindings, public.app_session_revoke_all_operations
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
REVOKE ALL ON FUNCTION public.auth01_guard_session_persistence()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;

COMMIT;
