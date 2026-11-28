BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.class_absence_warning_refs (
  warning_id uuid PRIMARY KEY REFERENCES public.account_warnings(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  account_role text NOT NULL CHECK (account_role IN ('learner','tutor')),
  lesson_ids uuid[] NOT NULL CHECK (cardinality(lesson_ids)>=3),
  closed_at timestamptz
);
CREATE UNIQUE INDEX class_absence_warning_one_active
  ON tnm_private.class_absence_warning_refs(request_id,account_id,account_role) WHERE closed_at IS NULL;
ALTER TABLE tnm_private.class_absence_warning_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_absence_warning_refs
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.class_absence_discipline_counts(p_request uuid)
RETURNS TABLE(account_id uuid,account_role text,violation_count integer,lock_eligible_count integer,
  weight_half_units integer,verified_lesson_ids uuid[])
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT p.account_id,p.role,count(v.lesson_id)::integer,
    (count(v.lesson_id) FILTER (WHERE v.weight_half_units=2))::integer,
    coalesce(sum(v.weight_half_units),0)::integer,
    coalesce(array_agg(v.lesson_id ORDER BY v.lesson_id) FILTER (WHERE v.lesson_id IS NOT NULL),'{}'::uuid[])
  FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
  CROSS JOIN LATERAL (VALUES ('learner',r.learner_id),('tutor',t.user_id)) p(role,account_id)
  LEFT JOIN tnm_private.class_absence_liability_rows(r.id) v ON v.actor_role=p.role
    AND v.state='verified' AND v.weight_half_units IN (1,2)
  WHERE r.id=p_request AND r.status='accepted'
  GROUP BY p.account_id,p.role;
$$;

CREATE FUNCTION tnm_private.reconcile_class_absence_warnings(p_request uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  summary record;
  active_warning uuid;
  observed_at timestamptz;
BEGIN
  r:=tnm_private.request_tuition_lock(p_request,false);
  IF r.id IS NULL OR r.status<>'accepted' THEN RETURN; END IF;
  observed_at:=clock_timestamp();
  FOR summary IN SELECT * FROM tnm_private.class_absence_discipline_counts(p_request) LOOP
    SELECT link.warning_id INTO active_warning FROM tnm_private.class_absence_warning_refs link
      WHERE link.request_id=p_request AND link.account_id=summary.account_id AND link.account_role=summary.account_role
        AND link.closed_at IS NULL FOR UPDATE;

    IF summary.violation_count>=3 AND active_warning IS NULL THEN
      INSERT INTO public.account_warnings(user_id,reason,issued_at)
      VALUES(summary.account_id,'Có ít nhất ba buổi vắng vi phạm đã xác minh trong cùng lớp.',observed_at)
      RETURNING id INTO active_warning;
      INSERT INTO tnm_private.class_absence_warning_refs(warning_id,request_id,account_id,account_role,lesson_ids)
      VALUES(active_warning,p_request,summary.account_id,summary.account_role,summary.verified_lesson_ids);
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(NULL,'class.absence.warning.issued','account_warning',active_warning,jsonb_build_object(
        'requestId',p_request,'accountId',summary.account_id,'role',summary.account_role,
        'violationCount',summary.violation_count,'lessonIds',summary.verified_lesson_ids));
      INSERT INTO public.notifications(recipient_id,type,title,body)
      VALUES(summary.account_id,'class_absence_warning','Cảnh cáo vắng mặt',
        'Bạn có ít nhất ba buổi vắng vi phạm đã xác minh trong cùng lớp.');
    ELSIF summary.violation_count<3 AND active_warning IS NOT NULL THEN
      UPDATE tnm_private.class_absence_warning_refs SET closed_at=observed_at WHERE warning_id=active_warning;
      UPDATE public.account_warnings SET revoked_at=observed_at,
        revoke_reason='Tính lại sau khi căn cứ vắng mặt thay đổi. Tổng số buổi vi phạm còn dưới ba.'
      WHERE id=active_warning AND revoked_at IS NULL;
      IF FOUND THEN
        INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
        VALUES(NULL,'class.absence.warning.revoked','account_warning',active_warning,jsonb_build_object(
          'requestId',p_request,'accountId',summary.account_id,'role',summary.account_role,
          'violationCount',summary.violation_count,'lessonIds',summary.verified_lesson_ids));
        INSERT INTO public.notifications(recipient_id,type,title,body)
        VALUES(summary.account_id,'class_absence_warning_revoked','Đã gỡ cảnh cáo vắng mặt',
          'Sau khi xác minh lại, số buổi vắng vi phạm của bạn trong lớp này còn dưới ba.');
      END IF;
    END IF;
  END LOOP;
END $$;

-- The original review and the canonical final decision already serialize with
-- closeout on the request. A derived warning never changes account sessions.
CREATE FUNCTION tnm_private.reconcile_class_absence_warnings_from_lesson() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  request_id uuid;
BEGIN
  SELECT l.request_id INTO request_id FROM public.lessons l WHERE l.id=NEW.lesson_id;
  IF request_id IS NOT NULL THEN PERFORM tnm_private.reconcile_class_absence_warnings(request_id); END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.reconcile_class_absence_warnings_from_appeal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.reconcile_class_absence_warnings(NEW.request_id);
  RETURN NEW;
END $$;

CREATE TRIGGER class_absence_warning_on_original_review AFTER INSERT ON tnm_private.lesson_absence_resolutions
  FOR EACH ROW EXECUTE FUNCTION tnm_private.reconcile_class_absence_warnings_from_lesson();
CREATE TRIGGER class_absence_warning_on_appeal_final AFTER UPDATE OF finalized_at ON tnm_private.class_appeal_cases
  FOR EACH ROW WHEN (NEW.finalized_at IS NOT NULL AND OLD.finalized_at IS NULL AND NEW.issue_kind IN ('absence','teaching_outcome'))
  EXECUTE FUNCTION tnm_private.reconcile_class_absence_warnings_from_appeal();
CREATE TRIGGER class_absence_warning_on_teaching_outcome AFTER INSERT OR UPDATE OF outcome ON tnm_private.lesson_teaching_outcomes
  FOR EACH ROW EXECUTE FUNCTION tnm_private.reconcile_class_absence_warnings_from_lesson();

REVOKE ALL ON FUNCTION tnm_private.class_absence_discipline_counts(uuid), tnm_private.reconcile_class_absence_warnings(uuid),
  tnm_private.reconcile_class_absence_warnings_from_lesson(), tnm_private.reconcile_class_absence_warnings_from_appeal()
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

COMMIT;
