BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.class_appeal_sla_warnings (
  case_id uuid PRIMARY KEY REFERENCES tnm_private.class_appeal_cases(id) ON DELETE RESTRICT,
  sent_at timestamptz NOT NULL
);
ALTER TABLE tnm_private.class_appeal_sla_warnings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.class_appeal_sla_warnings FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE INDEX class_appeal_unresolved_sla_idx ON tnm_private.class_appeal_cases (review_deadline_at,id)
  WHERE resolved_at IS NULL AND finalized_at IS NULL;

CREATE FUNCTION tnm_private.send_due_class_appeal_sla_warnings()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE sent integer;
BEGIN
  WITH recipients AS MATERIALIZED (
    SELECT u.id FROM public.users u WHERE u.role='admin' AND u.status='active'
  ), candidates AS MATERIALIZED (
    SELECT c.id FROM tnm_private.class_appeal_cases c
    WHERE c.resolved_at IS NULL AND c.finalized_at IS NULL AND c.review_deadline_at<=statement_timestamp()
      AND EXISTS (SELECT 1 FROM recipients)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_appeal_sla_warnings w WHERE w.case_id=c.id)
    ORDER BY c.review_deadline_at,c.id LIMIT 20
  ), warned AS (
    INSERT INTO tnm_private.class_appeal_sla_warnings(case_id,sent_at)
    SELECT id,statement_timestamp() FROM candidates
    ON CONFLICT (case_id) DO NOTHING RETURNING case_id
  ), notified AS (
    INSERT INTO public.notifications(recipient_id,type,title,body)
    SELECT r.id,'class_appeal_sla_overdue','Khiếu nại lớp học đã quá hạn xử lý',
      'Mở hàng đợi khiếu nại để xem hồ sơ cần xử lý.'
    FROM warned CROSS JOIN recipients r
    RETURNING id
  )
  SELECT count(*)::int INTO sent FROM warned;
  RETURN sent;
END $$;
REVOKE ALL ON FUNCTION tnm_private.send_due_class_appeal_sla_warnings()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.send_due_class_appeal_sla_warnings() TO tnm_backend;

COMMIT;
