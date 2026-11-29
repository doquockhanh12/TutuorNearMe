BEGIN;

CREATE TABLE tnm_private.scheduling_outcome_outbox (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('schedule_conflict','expired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.scheduling_outcome_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.scheduling_outcome_outbox
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE FUNCTION tnm_private.notify_unsuccessful_scheduling() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- The durable event and its in-app deliveries commit with the terminal
  -- request, reservation release and selection update.
  INSERT INTO tnm_private.scheduling_outcome_outbox(request_id,outcome)
  SELECT NEW.id,NEW.status
  WHERE EXISTS (SELECT 1 FROM tnm_private.scheduling_candidates c WHERE c.request_id=NEW.id)
  ON CONFLICT (request_id) DO NOTHING;
  IF NOT FOUND THEN RETURN NEW; END IF;

  INSERT INTO public.notifications(recipient_id,type,title,body)
  SELECT recipient_id,'class_registration_unsuccessful','Đăng ký không thành công',
    'Yêu cầu đăng ký lớp không được xác nhận. Bạn có thể xem kết quả trong lịch sử yêu cầu.'
  FROM (
    SELECT NEW.learner_id AS recipient_id
    UNION
    SELECT t.user_id FROM public.tutor_profiles t WHERE t.id=NEW.tutor_id
  ) AS recipients;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION tnm_private.notify_unsuccessful_scheduling()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

CREATE TRIGGER scheduling_outcome_notification
AFTER UPDATE OF status ON public.tutoring_requests
FOR EACH ROW WHEN (OLD.status='pending' AND NEW.status IN ('schedule_conflict','expired'))
EXECUTE FUNCTION tnm_private.notify_unsuccessful_scheduling();

COMMIT;
