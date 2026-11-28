BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.class_appeal_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  lesson_id uuid REFERENCES public.lessons(id) ON DELETE RESTRICT,
  issue_kind text NOT NULL CHECK (issue_kind IN ('teaching_outcome', 'attendance', 'absence', 'learning_material',
    'exemption', 'financial_calculation', 'termination')),
  subject_id uuid NOT NULL,
  responsible_account_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  responsible_role text CHECK (responsible_role IN ('learner', 'tutor')),
  affects_class_totals boolean NOT NULL,
  queued_at timestamptz NOT NULL,
  review_deadline_at timestamptz NOT NULL CHECK (review_deadline_at = queued_at + interval '24 hours'),
  assigned_at timestamptz,
  resolved_at timestamptz,
  original_reconsideration_deadline_at timestamptz,
  reopened_at timestamptz,
  finalized_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  CHECK ((responsible_account_id IS NULL) = (responsible_role IS NULL)),
  CHECK (lesson_id IS NOT NULL OR affects_class_totals),
  CHECK ((resolved_at IS NULL) = (original_reconsideration_deadline_at IS NULL)),
  CHECK (resolved_at IS NULL OR original_reconsideration_deadline_at = resolved_at + interval '24 hours'),
  CHECK (reopened_at IS NULL OR (resolved_at IS NOT NULL AND reopened_at >= resolved_at)),
  CHECK (finalized_at IS NULL OR (resolved_at IS NOT NULL AND finalized_at >= original_reconsideration_deadline_at)),
  UNIQUE NULLS NOT DISTINCT (request_id, issue_kind, subject_id, responsible_account_id, responsible_role)
);
CREATE INDEX class_appeal_active_holds ON tnm_private.class_appeal_cases (request_id, lesson_id)
  WHERE finalized_at IS NULL;

CREATE TABLE tnm_private.class_appeal_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES tnm_private.class_appeal_cases(id) ON DELETE RESTRICT,
  actor_account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_role text NOT NULL CHECK (actor_role IN ('learner', 'tutor')),
  operation_id uuid NOT NULL,
  submission_kind text NOT NULL CHECK (submission_kind IN ('initial', 'response', 'reconsideration')),
  submitted_at timestamptz NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 10000),
  UNIQUE (actor_account_id, operation_id)
);
CREATE INDEX class_appeal_submissions_by_case ON tnm_private.class_appeal_submissions (case_id, submitted_at, id);

CREATE TABLE tnm_private.class_appeal_submission_evidence (
  submission_id uuid NOT NULL REFERENCES tnm_private.class_appeal_submissions(id) ON DELETE RESTRICT,
  evidence_id uuid NOT NULL REFERENCES tnm_private.lesson_evidence(id) ON DELETE RESTRICT,
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (submission_id, content_sha256),
  UNIQUE (submission_id, evidence_id)
);

ALTER TABLE tnm_private.class_appeal_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.class_appeal_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.class_appeal_submission_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_appeal_cases, tnm_private.class_appeal_submissions,
  tnm_private.class_appeal_submission_evidence FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

-- The posting transaction must hold the request lock shared with appeal intake and decisions.
CREATE FUNCTION tnm_private.lesson_settlement_has_appeal_hold(p_request uuid, p_lesson uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.id = p_request AND r.status = 'accepted') THEN true
    WHEN p_lesson IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM tnm_private.request_tuition_allocations a WHERE a.request_id = p_request AND a.lesson_id = p_lesson
    ) THEN true
    ELSE EXISTS (
      SELECT 1 FROM tnm_private.class_appeal_cases c WHERE c.request_id = p_request AND c.finalized_at IS NULL
        AND (p_lesson IS NULL OR c.affects_class_totals OR c.lesson_id = p_lesson)
    ) OR EXISTS (
      SELECT 1 FROM tnm_private.lesson_disputes d JOIN public.lessons l ON l.id = d.lesson_id
      WHERE l.request_id = p_request AND d.status = 'open'
    )
  END;
$$;
REVOKE ALL ON FUNCTION tnm_private.lesson_settlement_has_appeal_hold(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
