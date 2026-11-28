BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.class_absence_restriction_refs (
  request_id uuid NOT NULL REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  account_role text NOT NULL CHECK (account_role IN ('learner','tutor')),
  accepting_restriction_id uuid PRIMARY KEY REFERENCES public.account_restrictions(id) ON DELETE RESTRICT,
  posting_restriction_id uuid NOT NULL UNIQUE REFERENCES public.account_restrictions(id) ON DELETE RESTRICT,
  lesson_ids uuid[] NOT NULL CHECK (cardinality(lesson_ids)>=5),
  lifted_at timestamptz
);
CREATE UNIQUE INDEX class_absence_one_active_restriction
  ON tnm_private.class_absence_restriction_refs(request_id,account_id,account_role) WHERE lifted_at IS NULL;
ALTER TABLE tnm_private.class_absence_restriction_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_absence_restriction_refs
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

-- Immediately stop new obligations. Accepted lessons, payment, and appeals
-- continue under the existing policy. The linked refs identify exactly the
-- restrictions that a successful correction in this class can lift.
CREATE FUNCTION tnm_private.reconcile_class_absence_admission_restrictions(p_request uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  r public.tutoring_requests;
  party record;
  prior tnm_private.class_absence_restriction_refs;
  accepting_id uuid;
  posting_id uuid;
  stamp timestamptz;
BEGIN
  r:=tnm_private.request_tuition_lock(p_request,false);
  IF r.status IS DISTINCT FROM 'accepted' THEN RETURN; END IF;
  stamp:=clock_timestamp();
  FOR party IN
    SELECT p.account_id,p.role,coalesce(array_agg(DISTINCT v.lesson_id ORDER BY v.lesson_id)
      FILTER (WHERE v.lesson_id IS NOT NULL),'{}'::uuid[]) AS lesson_ids
    FROM public.tutor_profiles t
    CROSS JOIN LATERAL (VALUES (r.learner_id,'learner'),(t.user_id,'tutor')) p(account_id,role)
    LEFT JOIN tnm_private.class_absence_liability_rows(p_request) v ON v.actor_role=p.role
      AND v.state='verified' AND v.weight_half_units=2
    WHERE t.id=r.tutor_id
    GROUP BY p.account_id,p.role
  LOOP
    SELECT * INTO prior FROM tnm_private.class_absence_restriction_refs ref
      WHERE ref.request_id=p_request AND ref.account_id=party.account_id AND ref.account_role=party.role
        AND ref.lifted_at IS NULL FOR UPDATE;

    IF cardinality(party.lesson_ids)>=5 AND prior.accepting_restriction_id IS NULL THEN
      INSERT INTO public.account_restrictions(user_id,restriction_type,reason,starts_at)
      VALUES(party.account_id,'cannot_accept_classes','Đủ năm buổi vắng vi phạm trong cùng lớp.',stamp)
      RETURNING id INTO accepting_id;
      INSERT INTO public.account_restrictions(user_id,restriction_type,reason,starts_at)
      VALUES(party.account_id,'cannot_post_classes','Đủ năm buổi vắng vi phạm trong cùng lớp.',stamp)
      RETURNING id INTO posting_id;
      INSERT INTO tnm_private.class_absence_restriction_refs
        (request_id,account_id,account_role,accepting_restriction_id,posting_restriction_id,lesson_ids)
      VALUES(p_request,party.account_id,party.role,accepting_id,posting_id,party.lesson_ids);
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(NULL,'class.absence.restriction.issued','tutoring_requests',p_request,
        jsonb_build_object('accountId',party.account_id,'role',party.role,'lessonIds',party.lesson_ids,
          'restrictionIds',jsonb_build_array(accepting_id,posting_id)));
      INSERT INTO public.notifications(recipient_id,type,title,body)
      VALUES(party.account_id,'class_absence_restriction','Tạm ngừng nhận và đăng lớp mới',
        'Đã xác minh đủ năm buổi vắng vi phạm trong cùng lớp. Bạn vẫn tiếp tục thực hiện các nghĩa vụ của lớp đang có.');
    ELSIF cardinality(party.lesson_ids)<5 AND prior.accepting_restriction_id IS NOT NULL THEN
      UPDATE public.account_restrictions a SET lifted_at=stamp
      WHERE a.id IN (prior.accepting_restriction_id,prior.posting_restriction_id) AND a.user_id=party.account_id AND a.lifted_at IS NULL;
      UPDATE tnm_private.class_absence_restriction_refs ref SET lifted_at=stamp
      WHERE ref.accepting_restriction_id=prior.accepting_restriction_id;
      INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(NULL,'class.absence.restriction.lifted','tutoring_requests',p_request,
        jsonb_build_object('accountId',party.account_id,'role',party.role,'lessonIds',party.lesson_ids,
          'restrictionIds',jsonb_build_array(prior.accepting_restriction_id,prior.posting_restriction_id)));
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.reconcile_class_absence_warnings_from_lesson() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE request_id uuid;
BEGIN
  SELECT l.request_id INTO request_id FROM public.lessons l WHERE l.id=NEW.lesson_id;
  IF request_id IS NOT NULL THEN
    PERFORM tnm_private.reconcile_class_absence_warnings(request_id);
    PERFORM tnm_private.reconcile_class_absence_admission_restrictions(request_id);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.reconcile_class_absence_warnings_from_appeal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM tnm_private.reconcile_class_absence_warnings(NEW.request_id);
  PERFORM tnm_private.reconcile_class_absence_admission_restrictions(NEW.request_id);
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION tnm_private.reconcile_class_absence_admission_restrictions(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
COMMIT;
