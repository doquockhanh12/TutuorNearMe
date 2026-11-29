BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE tnm_private.class_participant_legal_snapshots (
  request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id) ON DELETE RESTRICT,
  frozen_at timestamptz NOT NULL,
  participants jsonb NOT NULL CHECK (jsonb_typeof(participants) = 'object')
);
ALTER TABLE tnm_private.class_participant_legal_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.class_participant_legal_snapshots
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;
CREATE TRIGGER class_participant_legal_snapshot_immutable
  BEFORE UPDATE OR DELETE ON tnm_private.class_participant_legal_snapshots
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_financial_closeout_immutable();

CREATE FUNCTION tnm_private.class_participant_role_documents(p_account uuid,p_role text,p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'documentId', d.id, 'kind', d.kind, 'version', d.version, 'contentHash', d.content_hash,
    'effectiveAtEpoch', extract(epoch FROM d.effective_at),
    'acceptanceId', a.id, 'acceptedAtEpoch', extract(epoch FROM a.accepted_at)
  ) ORDER BY d.kind), '[]'::jsonb)
  FROM (
    SELECT DISTINCT ON (kind) id,kind,version,content_hash,effective_at
    FROM tnm_private.role_policy_documents
    WHERE role=p_role AND effective_at<=p_at ORDER BY kind,effective_at DESC
  ) d
  JOIN public.users u ON u.id=p_account AND u.role=p_role
  LEFT JOIN tnm_private.role_policy_acceptances a
    ON a.document_id=d.id AND a.account_id=p_account AND a.auth_user_id=u.auth_user_id AND a.role=p_role
$$;

CREATE FUNCTION tnm_private.class_participant_school_snapshot(p_school uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('id',s.id,'name',s.school_name,'revision',s.revision,'status',s.status)
  FROM tnm_private.school_catalog s WHERE s.id=tnm_private.school_catalog_resolve(p_school)
$$;

CREATE FUNCTION tnm_private.class_participant_legal_state(p_request uuid,p_at timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'learner', jsonb_build_object(
      'accountId', learner.id, 'authUserId', learner.auth_user_id,
      'studentDeclaration', CASE WHEN p.full_name IS NOT NULL THEN to_jsonb(p)-'updated_at'-'account_id' END,
      'declarationEligibility', to_jsonb(d),
      'school', tnm_private.class_participant_school_snapshot(p.school_id),
      'roleDocuments', tnm_private.class_participant_role_documents(learner.id,'learner',p_at)
    ),
    'tutor', jsonb_build_object(
      'accountId', tutor.id, 'authUserId', tutor.auth_user_id,
      'occupation', CASE WHEN o.kind IS NOT NULL THEN (to_jsonb(o)-'tutor_id') ||
        jsonb_build_object('source',CASE WHEN o.kind='other' THEN 'self_declared' ELSE 'catalog' END) END,
      'occupationSchool', tnm_private.class_participant_school_snapshot(o.school_id),
      'currentWorkplaces', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'declarationId',w.id,'schoolId',w.school_id,'schoolName',w.school_name,'schoolRevision',w.school_revision,
          'source','self_declared','school',tnm_private.class_participant_school_snapshot(w.school_id)
        ) ORDER BY w.school_id,w.id)
        FROM tnm_private.tutor_school_workplace_declarations w WHERE w.tutor_id=t.id AND w.ended_at IS NULL
      ),'[]'::jsonb),
      'roleDocuments', tnm_private.class_participant_role_documents(tutor.id,'tutor',p_at)
    )
  )
  FROM public.tutoring_requests r
  JOIN public.users learner ON learner.id=r.learner_id
  JOIN public.tutor_profiles t ON t.id=r.tutor_id
  JOIN public.users tutor ON tutor.id=t.user_id
  LEFT JOIN tnm_private.learner_student_profiles p ON p.account_id=learner.id
  LEFT JOIN LATERAL tnm_private.learner_student_declaration_for_admission(learner.id) d ON true
  LEFT JOIN tnm_private.tutor_occupations o ON o.tutor_id=t.id
  WHERE r.id=p_request
$$;

-- The caller already holds participant accounts in the existing lock order.
-- Serialize catalogue changes and publishing of effective role documents.
CREATE FUNCTION tnm_private.lock_class_legal_reference_data() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  LOCK TABLE tnm_private.school_catalog IN SHARE MODE;
  LOCK TABLE tnm_private.role_policy_documents IN SHARE MODE;
END $$;

CREATE FUNCTION tnm_private.frozen_class_legal_state_valid(p_request uuid,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM tnm_private.class_participant_legal_snapshots s
    WHERE s.request_id=p_request AND s.participants IS DISTINCT FROM tnm_private.class_participant_legal_state(p_request,p_at)
  )
$$;

CREATE FUNCTION tnm_private.assert_class_legal_snapshot_current(p_request uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tnm_private.class_participant_legal_snapshots WHERE request_id=p_request) THEN RETURN; END IF;
  PERFORM tnm_private.lock_class_legal_reference_data();
  IF NOT tnm_private.frozen_class_legal_state_valid(p_request,clock_timestamp()) THEN
    RAISE EXCEPTION 'Consented class eligibility data changed' USING ERRCODE='TF010';
  END IF;
END $$;

CREATE FUNCTION tnm_private.freeze_class_participant_legal_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  request uuid;
  captured_at timestamptz;
  snapshot jsonb;
BEGIN
  IF TG_TABLE_NAME='direct_request_consents' THEN request:=NEW.request_id; ELSE request:=NEW.id; END IF;
  PERFORM tnm_private.lock_class_legal_reference_data();
  captured_at:=clock_timestamp();
  snapshot:=tnm_private.class_participant_legal_state(request,captured_at);
  IF snapshot IS NULL OR snapshot#>>'{learner,declarationEligibility,current_catalog_valid}'='false'
    OR EXISTS (
    SELECT 1 FROM jsonb_each(snapshot) party(role,data)
    CROSS JOIN LATERAL jsonb_array_elements(party.data->'roleDocuments') item
    WHERE jsonb_array_length(party.data->'roleDocuments')=2 AND item->>'acceptanceId' IS NULL
  ) THEN RAISE EXCEPTION 'Current role document acceptance is required' USING ERRCODE='TF010'; END IF;
  INSERT INTO tnm_private.class_participant_legal_snapshots(request_id,frozen_at,participants)
  VALUES(request,captured_at,snapshot);
  RETURN NEW;
END $$;

CREATE TRIGGER class_legal_snapshot_after_direct_consent
  AFTER INSERT ON tnm_private.direct_request_consents
  FOR EACH ROW EXECUTE FUNCTION tnm_private.freeze_class_participant_legal_snapshot();
CREATE TRIGGER class_legal_snapshot_after_match_consent
  AFTER INSERT ON public.tutoring_requests
  FOR EACH ROW WHEN (NEW.status='pending' AND NEW.source_type IN ('class_application','renewal','chat_offer'))
  EXECUTE FUNCTION tnm_private.freeze_class_participant_legal_snapshot();

-- Keep the authoritative reserve/BIND gates and pre-match release pathway.
-- Historical accepted contracts and pre-deployment requests are not backfilled.
CREATE FUNCTION pg_temp.patch_class_legal_gate(p_fn regprocedure,p_previous text,p_next text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_fn),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_previous,''))<>length(p_previous) THEN
    RAISE EXCEPTION 'Unexpected legal snapshot gate %',p_fn; END IF;
  EXECUTE replace(definition,p_previous,p_next);
END $$;

SELECT pg_temp.patch_class_legal_gate('tnm_private.reserve_request_tuition(uuid)',
  $old$IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;$old$,
  $new$IF r.status<>'pending' THEN RAISE EXCEPTION 'Request is not pending' USING ERRCODE='TF010'; END IF;
 PERFORM tnm_private.assert_class_legal_snapshot_current(p_request);$new$);
SELECT pg_temp.patch_class_legal_gate('tnm_private.assert_request_tuition_reserved(uuid)',
  $old$IF r.status='pending' THEN
  PERFORM tnm_private.assert_new_class_identity$old$,
  $new$IF r.status='pending' THEN
  PERFORM tnm_private.assert_class_legal_snapshot_current(p_request);
  PERFORM tnm_private.assert_new_class_identity$new$);
SELECT pg_temp.patch_class_legal_gate('tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)',
  $old$AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid,false)$old$,
  $new$AND tnm_private.frozen_class_legal_state_valid((r.data->>'id')::uuid,clock_timestamp())
        AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid,false)$new$);
SELECT pg_temp.patch_class_legal_gate('tnm_private.close_due_pending_request(uuid,boolean)',
  $old$ELSIF NOT p_authorize AND EXISTS(
    SELECT 1 FROM tnm_private.scheduling_candidates$old$,
  $new$ELSIF NOT p_authorize AND NOT tnm_private.frozen_class_legal_state_valid(p_request,clock_timestamp()) THEN
  PERFORM tnm_private.lock_class_legal_reference_data();
  IF tnm_private.frozen_class_legal_state_valid(p_request,clock_timestamp()) THEN RETURN false; END IF;
  terminal_status:='schedule_conflict';
 ELSIF NOT p_authorize AND EXISTS(
    SELECT 1 FROM tnm_private.scheduling_candidates$new$);
SELECT pg_temp.patch_class_legal_gate('tnm_private.expire_request_tuitions(integer)',
  $old$b.status='failed' OR tnm_private.pending_request_match_deadline(r.id)<=clock_timestamp()$old$,
  $new$b.status='failed' OR tnm_private.pending_request_match_deadline(r.id)<=clock_timestamp()
     OR NOT tnm_private.frozen_class_legal_state_valid(r.id,clock_timestamp())$new$);

DROP FUNCTION pg_temp.patch_class_legal_gate(regprocedure,text,text);
REVOKE ALL ON FUNCTION tnm_private.class_participant_role_documents(uuid,text,timestamptz),
  tnm_private.class_participant_school_snapshot(uuid), tnm_private.class_participant_legal_state(uuid,timestamptz),
  tnm_private.lock_class_legal_reference_data(), tnm_private.frozen_class_legal_state_valid(uuid,timestamptz),
  tnm_private.assert_class_legal_snapshot_current(uuid), tnm_private.freeze_class_participant_legal_snapshot()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
