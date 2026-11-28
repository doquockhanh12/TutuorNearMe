BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.class_applications DROP CONSTRAINT class_applications_status_v3_ck;
ALTER TABLE public.class_applications ADD CONSTRAINT class_applications_status_v3_ck CHECK (
  status IN ('submitted','selected','rejected','withdrawn','expired','schedule_conflict','cancelled')
);

-- Keep the source guard's terminal-kind check in agreement with the linked request.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.guard_selected_application_source()'::regprocedure);
  marker text := $source$NEW.status IN ('schedule_conflict','expired')$source$;
BEGIN
  IF strpos(definition, marker) = 0 THEN RAISE EXCEPTION 'Unexpected application terminal guard'; END IF;
  EXECUTE replace(definition, marker, $source$NEW.status IN ('schedule_conflict','expired','cancelled')$source$);
END $migration$;

CREATE FUNCTION tnm_private.close_next_restricted_class_relationship(p_after_kind integer, p_after_id uuid)
RETURNS TABLE(kind integer, relationship_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog SET lock_timeout = '100ms' AS $$
DECLARE
  target record;
  request public.tutoring_requests;
  server_now timestamptz;
BEGIN
  PERFORM tnm_private.wallet_sandbox_ready();
  IF (p_after_kind IS NULL) <> (p_after_id IS NULL) OR p_after_kind NOT IN (0,1) THEN
    RAISE EXCEPTION 'Invalid restricted relationship scan cursor' USING ERRCODE = 'TF001';
  END IF;

  WITH restricted AS MATERIALIZED (
    SELECT DISTINCT ar.user_id FROM public.account_restrictions ar
    WHERE ar.lifted_at IS NULL AND tnm_private.class_restriction_active(ar.user_id,false)
  ), candidates AS (
    SELECT 0 AS work_kind, r.id, r.learner_id, r.tutor_id, t.user_id AS tutor_user_id,
      r.class_post_id, r.class_application_id
    FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
    WHERE r.status='pending'
      AND EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (r.learner_id,t.user_id))
    UNION ALL
    SELECT 1, a.id, c.learner_id, a.tutor_id, t.user_id, c.id, a.id
    FROM public.class_applications a
    JOIN public.class_posts c ON c.id=a.class_post_id
    JOIN public.tutor_profiles t ON t.id=a.tutor_id
    WHERE a.status IN ('submitted','selected')
      AND (a.status<>'selected' OR c.status<>'matched')
      AND NOT EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.class_application_id=a.id)
      AND EXISTS (SELECT 1 FROM restricted ar WHERE ar.user_id IN (c.learner_id,t.user_id))
  )
  SELECT c.* INTO target FROM candidates c
  WHERE p_after_id IS NULL OR (c.work_kind,c.id) > (p_after_kind,p_after_id)
  ORDER BY c.work_kind,c.id LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;

  kind:=target.work_kind;
  relationship_id:=target.id;
  outcome:='skipped';
  BEGIN
    PERFORM 1 FROM public.users u WHERE u.id IN (target.learner_id,target.tutor_user_id) ORDER BY u.id FOR UPDATE;
    PERFORM 1 FROM public.tutor_profiles t WHERE t.id=target.tutor_id AND t.user_id=target.tutor_user_id FOR UPDATE;
    IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;
    IF target.class_application_id IS NOT NULL THEN
      PERFORM 1 FROM public.class_posts c WHERE c.id=target.class_post_id AND c.learner_id=target.learner_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Invalid class application reference' USING ERRCODE='TF004'; END IF;
      PERFORM 1 FROM public.class_applications a WHERE a.id=target.class_application_id
        AND a.class_post_id=target.class_post_id AND a.tutor_id=target.tutor_id
        AND (a.status='selected' OR (kind=1 AND a.status='submitted')) FOR UPDATE;
      IF NOT FOUND THEN
        IF kind=0 AND EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.id=target.id AND r.status='pending')
        THEN RAISE EXCEPTION 'Pending request has an invalid application state' USING ERRCODE='TF004'; END IF;
        RETURN NEXT; RETURN;
      END IF;
    END IF;

    IF kind=0 THEN
      request:=tnm_private.request_tuition_lock(target.id,false);
      IF request.status<>'pending' OR
        (request.learner_id,request.tutor_id,request.class_post_id,request.class_application_id)
          IS DISTINCT FROM (target.learner_id,target.tutor_id,target.class_post_id,target.class_application_id)
      THEN RETURN NEXT; RETURN; END IF;
      IF EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations f WHERE f.request_id=request.id AND f.status='bound')
        OR EXISTS (SELECT 1 FROM tnm_private.request_tuition_allocations a WHERE a.request_id=request.id)
        OR EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=request.id)
        OR EXISTS (SELECT 1 FROM public.confirmed_schedule_slots s WHERE s.request_id=request.id)
      THEN RAISE EXCEPTION 'Pending relation has active class evidence' USING ERRCODE='TF004'; END IF;
    ELSIF EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.class_application_id=target.class_application_id) THEN
      RETURN NEXT; RETURN;
    END IF;

    IF NOT (tnm_private.class_restriction_active(target.learner_id,false)
      OR tnm_private.class_restriction_active(target.tutor_user_id,false)
    ) THEN RETURN NEXT; RETURN; END IF;
    PERFORM set_config('tnm.actor_user_id','',true);
    server_now:=clock_timestamp();
    IF kind=0 THEN
      -- The existing terminal transition releases only the unbound reservation in this transaction.
      UPDATE public.tutoring_requests r SET status='cancelled',cancelled_at=server_now WHERE r.id=request.id;
      IF EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations f WHERE f.request_id=request.id AND f.status='reserved')
      THEN RAISE EXCEPTION 'Pending restriction refund requires reconciliation' USING ERRCODE='TF004'; END IF;
    END IF;

    IF target.class_application_id IS NOT NULL THEN
      UPDATE public.class_applications a SET status='cancelled' WHERE a.id=target.class_application_id;
      UPDATE public.class_posts c SET selected_application_id=NULL
      WHERE c.id=target.class_post_id AND c.status IN ('open','awaiting_deposit') AND c.selected_application_id=target.class_application_id;
    END IF;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES (NULL,'class.restriction.pending_cancelled',
      CASE WHEN kind=0 THEN 'tutoring_requests' ELSE 'class_applications' END,relationship_id,
      jsonb_build_object('cancelledAt',server_now));
    outcome:='cancelled';
  EXCEPTION
    WHEN lock_not_available OR deadlock_detected THEN outcome:='deferred';
    WHEN SQLSTATE 'TF003' THEN outcome:='skipped';
    WHEN SQLSTATE 'TF004' OR SQLSTATE 'TF010' THEN outcome:='reconciliation_required';
  END;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION tnm_private.close_next_restricted_class_relationship(integer,uuid)
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.close_next_restricted_class_relationship(integer,uuid) TO tnm_backend;

COMMIT;
