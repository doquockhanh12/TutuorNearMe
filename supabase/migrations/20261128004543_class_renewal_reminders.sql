BEGIN;
SET LOCAL lock_timeout='5s';

-- Original local start + four calendar weeks; all original lessons and slots
-- remain part of the course even if an individual future Lesson was cancelled.
CREATE FUNCTION tnm_private.class_renewal_cycle_end(p_request uuid)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  WITH contract AS (
    SELECT r.id,r.learner_id,r.tutor_id,f.session_count
    FROM public.tutoring_requests r JOIN tnm_private.request_tuition_reservations f ON f.request_id=r.id
    JOIN public.tutor_profiles t ON t.id=r.tutor_id AND t.user_id=f.tutor_user_id
    WHERE r.id=p_request AND r.status='accepted' AND f.status='bound' AND f.session_count>=4
      AND f.session_count%4=0 AND f.learner_id=r.learner_id AND t.user_id<>r.learner_id
      AND f.slots_snapshot=tnm_private.request_tuition_slots(r.id)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k WHERE k.request_id=r.id AND k.effective_at IS NOT NULL)
  ), original AS (
    SELECT l.id,l.request_schedule_slot_id,l.starts_at,l.ends_at,
      l.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS local_start
    FROM public.lessons l JOIN contract r ON r.id=l.request_id
    JOIN public.request_schedule_slots s ON s.id=l.request_schedule_slot_id AND s.request_id=r.id
      AND s.starts_at=l.starts_at AND s.ends_at=l.ends_at
    WHERE l.learner_id=r.learner_id AND l.tutor_id=r.tutor_id
  ), weekly AS (
    SELECT extract(isodow FROM local_start) AS weekday,local_start::time AS start_time,
      count(*)=4 AND count(DISTINCT local_start)=4
        AND max(local_start)-min(local_start)=interval '21 days'
        AND count(DISTINCT (ends_at-starts_at))=1 AND min(ends_at-starts_at)>interval '0 seconds' AS valid
    FROM original GROUP BY extract(isodow FROM local_start),local_start::time
  )
  SELECT (min(o.local_start)+interval '28 days') AT TIME ZONE 'Asia/Ho_Chi_Minh'
  FROM contract r JOIN original o ON true GROUP BY r.id,r.session_count
  HAVING count(*)=r.session_count AND count(DISTINCT o.request_schedule_slot_id)=r.session_count
    AND (SELECT count(*) FROM public.lessons WHERE request_id=r.id)=r.session_count
    AND (SELECT count(*) FROM public.request_schedule_slots WHERE request_id=r.id)=r.session_count
    AND coalesce((SELECT bool_and(valid) FROM weekly),false)
    AND max(o.local_start)<min(o.local_start)+interval '28 days';
$$;
REVOKE ALL ON FUNCTION tnm_private.class_renewal_cycle_end(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE TABLE tnm_private.class_renewal_reminder_events (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  cycle_end_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE tnm_private.class_renewal_reminder_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_renewal_reminder_events FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

-- Exactly one request per transaction and no contract/funding mutation.
CREATE FUNCTION tnm_private.notify_due_class_renewal() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE candidate uuid; r public.tutoring_requests; learner_user uuid; tutor_user uuid; cycle_end timestamptz; stamp timestamptz; inserted uuid;
BEGIN
  stamp:=clock_timestamp();
  SELECT q.id INTO candidate FROM public.tutoring_requests q
  CROSS JOIN LATERAL (SELECT tnm_private.class_renewal_cycle_end(q.id) AS ends_at) cycle
  WHERE q.status='accepted' AND cycle.ends_at>stamp AND cycle.ends_at<=stamp+interval '48 hours'
    AND NOT EXISTS(SELECT 1 FROM tnm_private.class_renewal_reminder_events e WHERE e.request_id=q.id)
  ORDER BY cycle.ends_at,q.id LIMIT 1;
  IF candidate IS NULL THEN RETURN 0; END IF;
  SELECT * INTO r FROM public.tutoring_requests WHERE id=candidate;
  learner_user:=r.learner_id;
  SELECT user_id INTO tutor_user FROM public.tutor_profiles WHERE id=r.tutor_id;
  IF tutor_user IS NULL OR tutor_user=r.learner_id THEN RETURN 0; END IF;
  PERFORM 1 FROM public.users WHERE id IN(r.learner_id,tutor_user) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.tutor_profiles WHERE id=r.tutor_id FOR UPDATE;
  SELECT * INTO r FROM public.tutoring_requests WHERE id=candidate FOR UPDATE;
  IF NOT FOUND OR r.learner_id IS DISTINCT FROM learner_user
    OR NOT EXISTS(SELECT 1 FROM public.tutor_profiles WHERE id=r.tutor_id AND user_id=tutor_user) THEN RETURN 0; END IF;
  stamp:=clock_timestamp();
  cycle_end:=tnm_private.class_renewal_cycle_end(candidate);
  IF cycle_end IS NULL OR cycle_end<=stamp OR cycle_end>stamp+interval '48 hours' THEN RETURN 0; END IF;
  INSERT INTO tnm_private.class_renewal_reminder_events(request_id,cycle_end_at)
    VALUES(candidate,cycle_end) ON CONFLICT DO NOTHING RETURNING request_id INTO inserted;
  IF inserted IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.notifications(recipient_id,type,title,body) VALUES
    (r.learner_id,'class_renewal_reminder','Chu kỳ lớp học sắp kết thúc','Chu kỳ lớp học hiện tại sẽ kết thúc trong vòng 48 giờ. Bạn có thể xem xét yêu cầu gia hạn.'),
    (tutor_user,'class_renewal_reminder','Chu kỳ lớp học sắp kết thúc','Chu kỳ lớp học hiện tại sẽ kết thúc trong vòng 48 giờ. Bạn có thể xem xét yêu cầu gia hạn.');
  RETURN 1;
END $$;
REVOKE ALL ON FUNCTION tnm_private.notify_due_class_renewal() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.notify_due_class_renewal() TO tnm_backend;
COMMIT;
