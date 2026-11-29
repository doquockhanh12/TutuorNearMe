BEGIN;
SET LOCAL lock_timeout = '5s';

-- A contradiction can prevent the closeout marker itself. Keep it in the
-- existing Admin queue without inventing a marker or starting its appeal clock.
ALTER TABLE tnm_private.class_settlement_worker_retries
  DROP CONSTRAINT class_settlement_worker_retries_request_id_fkey,
  ADD CONSTRAINT class_settlement_worker_retries_request_id_fkey
    FOREIGN KEY (request_id) REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT;

CREATE FUNCTION pg_temp.patch_class_reconciliation(p_fn regprocedure,p_old text,p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_fn),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_old,''))<>length(p_old) THEN
    RAISE EXCEPTION 'Unexpected class reconciliation contract for %',p_fn;
  END IF;
  EXECUTE replace(definition,p_old,p_new);
END $$;

SELECT pg_temp.patch_class_reconciliation('tnm_private.class_absence_liability_rows(uuid)',
  $old$  SELECT id, role, CASE WHEN units IS NULL THEN 'pending' WHEN units=0 THEN 'clear' ELSE 'verified' END, units::smallint$old$,
  $new$  SELECT id, role, CASE
    WHEN units IS NULL AND decision='verified_absence' AND outcome='completed'
      AND NOT absence_cancelled AND agreed IS DISTINCT FROM true THEN 'conflict'
    WHEN units IS NULL THEN 'pending' WHEN units=0 THEN 'clear' ELSE 'verified' END, units::smallint$new$);

CREATE FUNCTION tnm_private.class_verified_absence_conflicts(p_request uuid)
RETURNS uuid[] LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT ARRAY(SELECT DISTINCT lesson_id FROM tnm_private.class_absence_liability_rows(p_request)
    WHERE state='conflict' ORDER BY lesson_id);
$$;

CREATE FUNCTION tnm_private.record_class_absence_reconciliation(p_request uuid,p_lessons uuid[])
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF coalesce(cardinality(p_lessons),0)=0 THEN RETURN; END IF;
  INSERT INTO tnm_private.class_settlement_worker_retries AS retry
    (request_id,failure_count,retry_at,reconciliation_required,last_sqlstate,updated_at)
  VALUES(p_request,1,NULL,true,'TF018',clock_timestamp())
  ON CONFLICT (request_id) DO UPDATE SET retry_at=NULL,reconciliation_required=true,
    last_sqlstate='TF018',updated_at=EXCLUDED.updated_at
  WHERE NOT retry.reconciliation_required;
  IF NOT FOUND THEN RETURN; END IF;

  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(NULL,'class.settlement.reconciliation_required','tutoring_requests',p_request,
    jsonb_build_object('databaseCode','TF018','reason','verified_absence_conflicts_with_completed_teaching','lessonIds',p_lessons));
  INSERT INTO public.notifications(recipient_id,type,title,body)
  SELECT u.id,'class_settlement_reconciliation','Lớp học cần đối soát',
    'Kết quả hoàn thành và quyết định xác minh vắng mặt mâu thuẫn. Xem danh sách đối soát tài chính.'
  FROM public.users u WHERE u.role='admin' AND u.status='active';
END $$;
REVOKE ALL ON FUNCTION tnm_private.class_verified_absence_conflicts(uuid),
  tnm_private.record_class_absence_reconciliation(uuid,uuid[])
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

SELECT pg_temp.patch_class_reconciliation('tnm_private.class_financial_closeout_try(uuid)',
  $old$  observed_at := clock_timestamp();$old$,
  $new$  observed_at := clock_timestamp();
  IF cardinality(tnm_private.class_verified_absence_conflicts(p_request))>0 THEN
    IF NOT coalesce(tnm_private.lesson_settlement_has_appeal_hold(p_request,NULL),true) THEN
      PERFORM tnm_private.record_class_absence_reconciliation(p_request,tnm_private.class_verified_absence_conflicts(p_request));
    END IF;
    RETURN false;
  END IF;$new$);
SELECT pg_temp.patch_class_reconciliation('tnm_private.class_financial_closeout_try(uuid)',
  $old$  INSERT INTO tnm_private.class_financial_closeouts(request_id, closed_at)$old$,
  $new$  DELETE FROM tnm_private.class_settlement_worker_retries retry WHERE retry.request_id=p_request AND retry.last_sqlstate='TF018';
  INSERT INTO tnm_private.class_financial_closeouts(request_id, closed_at)$new$);

SELECT pg_temp.patch_class_reconciliation('tnm_private.finalize_due_class_closeout_marker()',
  $old$    AND NOT EXISTS (
      SELECT 1 FROM public.lessons l CROSS JOIN (VALUES ('learner'), ('tutor')) p(actor_role)
      WHERE l.request_id = r.id AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id) a
        WHERE a.lesson_id = l.id AND a.actor_role = p.actor_role
          AND ((a.state = 'clear' AND a.weight_half_units = 0)
            OR (a.state = 'verified' AND a.weight_half_units IN (1, 2)))) <> 1
    )$old$,
  $new$    AND (NOT EXISTS (
      SELECT 1 FROM public.lessons l CROSS JOIN (VALUES ('learner'), ('tutor')) p(actor_role)
      WHERE l.request_id = r.id AND (SELECT count(*) FROM tnm_private.class_absence_liability_rows(r.id) a
        WHERE a.lesson_id = l.id AND a.actor_role = p.actor_role
          AND ((a.state = 'clear' AND a.weight_half_units = 0)
            OR (a.state = 'verified' AND a.weight_half_units IN (1, 2)))) <> 1
    ) OR (cardinality(tnm_private.class_verified_absence_conflicts(r.id))>0
      AND NOT coalesce(tnm_private.lesson_settlement_has_appeal_hold(r.id,NULL),true)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_settlement_worker_retries retry
        WHERE retry.request_id=r.id AND retry.reconciliation_required)))$new$);

SELECT pg_temp.patch_class_reconciliation('tnm_private.class_settlement_post_clean(uuid)',
  $old$  SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id = p_request FOR UPDATE;$old$,
  $new$  SELECT * INTO f FROM tnm_private.request_tuition_reservations WHERE request_id = p_request FOR UPDATE;
  IF FOUND AND r.status='accepted' AND f.status='bound'
    AND coalesce(tnm_private.canonical_bound_funding_valid(p_request),false)
    AND NOT coalesce(tnm_private.lesson_settlement_has_appeal_hold(p_request,NULL),true)
    AND cardinality(tnm_private.class_verified_absence_conflicts(p_request))>0 THEN
    PERFORM tnm_private.record_class_absence_reconciliation(p_request,tnm_private.class_verified_absence_conflicts(p_request));
    RETURN NULL;
  END IF;$new$);

-- A source correction can re-enable posting for this reason alone. Technical
-- reconciliation rows keep their existing operator-only behavior.
SELECT pg_temp.patch_class_reconciliation('tnm_private.try_settle_next_sandbox_class(uuid)',
  $old$    AND (retry.request_id IS NULL OR (NOT retry.reconciliation_required AND retry.retry_at<=v_observed))$old$,
  $new$    AND (retry.request_id IS NULL OR (NOT retry.reconciliation_required AND retry.retry_at<=v_observed)
      OR (retry.last_sqlstate='TF018' AND cardinality(tnm_private.class_verified_absence_conflicts(c.request_id))=0))$new$);
SELECT pg_temp.patch_class_reconciliation('tnm_private.try_settle_next_sandbox_class(uuid)',
  $old$  WHERE retry.request_id=v_request AND (retry.reconciliation_required OR retry.retry_at>clock_timestamp());$old$,
  $new$  WHERE retry.request_id=v_request AND (retry.reconciliation_required OR retry.retry_at>clock_timestamp())
    AND NOT (retry.last_sqlstate='TF018' AND cardinality(tnm_private.class_verified_absence_conflicts(v_request))=0);$new$);

DROP FUNCTION pg_temp.patch_class_reconciliation(regprocedure,text,text);
COMMIT;
