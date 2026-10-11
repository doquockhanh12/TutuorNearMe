-- Prepared only. No client access, no identity status updates, no provider credentials/PII.
BEGIN;
CREATE TABLE public.identity_verification_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  provider text NOT NULL DEFAULT 'regula' CHECK (provider = 'regula'),
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'submitted', 'expired', 'cancelled')),
  current_step text NOT NULL DEFAULT 'front'
    CHECK (current_step IN ('front', 'back', 'nfc', 'face', 'finish')),
  challenge_nonce uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, user_id),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '24 hours'),
  CHECK (updated_at >= created_at),
  CHECK (status <> 'submitted' OR current_step = 'finish')
);
CREATE UNIQUE INDEX identity_one_open_session ON public.identity_verification_sessions(user_id)
  WHERE status IN ('in_progress', 'submitted');
CREATE INDEX identity_owner_history ON public.identity_verification_sessions(user_id, created_at DESC, id DESC);

-- Retain closed operation bindings; deleting them would permit start replay.
CREATE TABLE public.identity_verification_start_operations (
  user_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  session_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, operation_id),
  FOREIGN KEY (session_id, user_id) REFERENCES public.identity_verification_sessions(id, user_id) ON DELETE RESTRICT
);

-- Server-only replay ledger for future authenticated provider evidence ingestion.
CREATE TABLE public.identity_verification_evidence_receipts (
  provider text NOT NULL CHECK (provider = 'regula'),
  provider_event_id text NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 200),
  session_id uuid NOT NULL,
  user_id uuid NOT NULL,
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (provider, provider_event_id),
  UNIQUE (evidence_sha256),
  UNIQUE (session_id),
  FOREIGN KEY (session_id, user_id) REFERENCES public.identity_verification_sessions(id, user_id) ON DELETE RESTRICT
);
ALTER TABLE public.identity_verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verification_start_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verification_evidence_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.identity_verification_sessions,
  public.identity_verification_start_operations, public.identity_verification_evidence_receipts
  FROM PUBLIC, anon, authenticated, service_role;
-- Runtime privileges are an explicit integration step for the existing trusted API DB role.
COMMIT;