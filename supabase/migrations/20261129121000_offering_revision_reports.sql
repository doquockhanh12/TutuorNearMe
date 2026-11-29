BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.tutor_offerings ADD COLUMN public_content_revision bigint NOT NULL DEFAULT 1;
GRANT SELECT (public_content_revision) ON public.tutor_offerings TO tnm_backend;

CREATE FUNCTION tnm_private.track_offering_public_content_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.public_content_revision:=1;
  ELSIF (NEW.title,NEW.description) IS DISTINCT FROM (OLD.title,OLD.description) THEN
    NEW.public_content_revision:=OLD.public_content_revision+1;
  ELSE
    NEW.public_content_revision:=OLD.public_content_revision;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER zz_offering_public_content_revision BEFORE INSERT OR UPDATE ON public.tutor_offerings
  FOR EACH ROW EXECUTE FUNCTION tnm_private.track_offering_public_content_revision();

CREATE TABLE tnm_private.offering_revision_reports (
  offering_id uuid NOT NULL REFERENCES public.tutor_offerings(id) ON DELETE CASCADE,
  public_revision bigint NOT NULL,
  actor_id uuid NOT NULL,
  reported_at timestamptz NOT NULL,
  reported_title text NOT NULL,
  reported_description text,
  result_state text NOT NULL CHECK (result_state IN ('queued','hidden')),
  PRIMARY KEY (offering_id,public_revision,actor_id)
);

CREATE TABLE tnm_private.offering_report_operations (
  actor_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  offering_id uuid NOT NULL,
  public_revision bigint NOT NULL,
  PRIMARY KEY (actor_id,operation_id),
  FOREIGN KEY (offering_id,public_revision,actor_id)
    REFERENCES tnm_private.offering_revision_reports(offering_id,public_revision,actor_id) ON DELETE CASCADE
);
CREATE INDEX offering_report_operations_report ON tnm_private.offering_report_operations(offering_id,public_revision,actor_id);

-- Retain the Admin revision after a case closes. A report never rewrites the Offering's publication revision.
CREATE TABLE tnm_private.offering_report_cases (
  offering_id uuid PRIMARY KEY REFERENCES public.tutor_offerings(id) ON DELETE CASCADE,
  public_revision bigint NOT NULL,
  admin_revision bigint NOT NULL,
  queued_at timestamptz
);
CREATE INDEX offering_report_case_queue ON tnm_private.offering_report_cases(queued_at,offering_id) WHERE queued_at IS NOT NULL;

ALTER TABLE tnm_private.offering_revision_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.offering_report_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.offering_report_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.offering_revision_reports,tnm_private.offering_report_operations,tnm_private.offering_report_cases
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.report_offering_revision(
  p_actor uuid,p_session uuid,p_tutor uuid,p_offering uuid,p_revision text,p_operation uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  owner_id uuid; listing public.tutor_offerings; prior tnm_private.offering_report_operations;
  current_case tnm_private.offering_report_cases;
  state text; stamp timestamptz; listing_revision bigint;
BEGIN
  IF p_tutor IS NULL OR p_offering IS NULL OR p_revision IS NULL OR p_revision !~ '^[1-9][0-9]{0,19}$'
    OR p_operation IS NULL OR p_operation::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    THEN RAISE EXCEPTION 'Invalid Offering report input' USING ERRCODE='RP001'; END IF;
  IF p_actor IS NULL OR p_session IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Offering report actor scope required' USING ERRCODE='RP002'; END IF;

  SELECT t.user_id INTO owner_id FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
    WHERE o.id=p_offering AND t.id=p_tutor;
  PERFORM 1 FROM public.users u WHERE u.id IN (p_actor,owner_id) ORDER BY u.id FOR UPDATE;
  IF p_actor=owner_id OR NOT EXISTS (
    SELECT 1 FROM public.users u JOIN tnm_private.auth_v5_session_lookup(p_session) s ON s.account_id=u.id AND s.role=u.role
    WHERE u.id=p_actor AND u.role='learner' AND u.status='active' AND u.identity_verification_status='verified'
      AND tnm_private.auth_v5_session_access_scope(p_session)='business'
  ) THEN RAISE EXCEPTION 'Verified non-owner Offering report actor required' USING ERRCODE='RP002'; END IF;
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Offering not found' USING ERRCODE='RP004'; END IF;

  SELECT * INTO prior FROM tnm_private.offering_report_operations WHERE actor_id=p_actor AND operation_id=p_operation;
  IF FOUND THEN
    IF prior.offering_id<>p_offering OR prior.public_revision::text<>p_revision
      THEN RAISE EXCEPTION 'Offering report operation already used' USING ERRCODE='RP009'; END IF;
    SELECT result_state INTO STRICT state FROM tnm_private.offering_revision_reports
      WHERE offering_id=p_offering AND public_revision=prior.public_revision AND actor_id=p_actor;
    RETURN jsonb_build_object('offeringId',p_offering,'revision',p_revision,'state',state);
  END IF;

  SELECT * INTO listing FROM public.tutor_offerings WHERE id=p_offering AND tutor_id=p_tutor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering not found' USING ERRCODE='RP004'; END IF;
  IF listing.public_content_revision::text<>p_revision
    THEN RAISE EXCEPTION 'Offering revision changed' USING ERRCODE='RP009'; END IF;
  SELECT result_state INTO state FROM tnm_private.offering_revision_reports
    WHERE offering_id=p_offering AND public_revision=listing.public_content_revision AND actor_id=p_actor;
  IF NOT FOUND THEN
    IF listing.status<>'active' OR NOT EXISTS (
      SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
      JOIN public.disciplines d ON d.id=listing.discipline_id AND d.is_active
      JOIN public.class_listing_prices p ON p.tutor_offering_id=p_offering AND p.currency='VND' AND p.fee_per_session_minor>0
      WHERE t.id=p_tutor AND u.id=owner_id AND t.moderation_status='approved'
        AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
    ) THEN RAISE EXCEPTION 'Offering is not public' USING ERRCODE='RP009'; END IF;
    stamp:=clock_timestamp();
    SELECT * INTO current_case FROM tnm_private.offering_report_cases WHERE offering_id=p_offering;
    state:=CASE WHEN current_case.queued_at IS NOT NULL AND current_case.public_revision=listing.public_content_revision
      THEN 'hidden' ELSE 'queued' END;
    INSERT INTO tnm_private.offering_revision_reports(offering_id,public_revision,actor_id,reported_at,reported_title,reported_description,result_state)
      VALUES(p_offering,listing.public_content_revision,p_actor,stamp,listing.title,listing.description,state);

    IF state='hidden' THEN
      UPDATE public.tutor_offerings SET status='paused' WHERE id=p_offering RETURNING * INTO listing;
      listing_revision:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
      INSERT INTO tnm_private.offering_publication_moderation(offering_id,revision,status,queued_at)
        VALUES(p_offering,listing_revision,'pending',current_case.queued_at)
        ON CONFLICT (offering_id) DO UPDATE SET revision=EXCLUDED.revision,status='pending',queued_at=EXCLUDED.queued_at,
          decided_by=NULL,decided_at=NULL,note=NULL;
      INSERT INTO public.notifications(recipient_id,type,title,body)
        VALUES(owner_id,'offering_report_review','Lớp gia sư tạm ẩn để rà soát',
          'Lớp gia sư đã nhận đủ báo cáo độc lập và đang chờ kiểm duyệt.');
    ELSE
      listing_revision:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
    END IF;
    INSERT INTO tnm_private.offering_report_cases(offering_id,public_revision,admin_revision,queued_at)
      VALUES(p_offering,listing.public_content_revision,
        greatest((extract(epoch FROM stamp)*1000000)::bigint,listing_revision+1,coalesce(current_case.admin_revision,0)+1),
        CASE WHEN state='hidden' THEN current_case.queued_at ELSE stamp END)
      ON CONFLICT (offering_id) DO UPDATE SET public_revision=EXCLUDED.public_revision,
        admin_revision=EXCLUDED.admin_revision,queued_at=EXCLUDED.queued_at;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,after_data,metadata,created_at)
      VALUES(p_actor,'offering.revision_reported','tutor_offerings',p_offering,jsonb_build_object('state',state),
        jsonb_build_object('publicRevision',p_revision,'riskCode','REPORTED_REVISION'),stamp);
  END IF;

  INSERT INTO tnm_private.offering_report_operations(actor_id,operation_id,offering_id,public_revision)
    VALUES(p_actor,p_operation,p_offering,listing.public_content_revision);
  RETURN jsonb_build_object('offeringId',p_offering,'revision',p_revision,'state',state);
END $$;

REVOKE ALL ON FUNCTION tnm_private.track_offering_public_content_revision(),
  tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid) TO tnm_backend;

CREATE OR REPLACE FUNCTION tnm_private.admin_offering_moderation(p_actor uuid,p_id uuid,p_limit integer,p_offset integer)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_limit NOT BETWEEN 1 AND 51 OR p_offset NOT BETWEEN 0 AND 500000 OR p_limit IS NULL OR p_offset IS NULL
    THEN RAISE EXCEPTION 'Invalid moderation queue query' USING ERRCODE='22023'; END IF;
  RETURN QUERY
  SELECT jsonb_build_object('id',o.id,'title',o.title,'description',o.description,'discipline_id',o.discipline_id,
    'status',o.status,'moderation_status',coalesce(CASE WHEN o.status IN ('active','paused')
      OR m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint THEN m.status END,
      CASE WHEN o.status='active' THEN 'approved' END),
    'revision',greatest((extract(epoch FROM o.updated_at)*1000000)::bigint,r.admin_revision)::text,
    'queued_at',coalesce(r.queued_at,m.queued_at),'review_due_at',coalesce(r.queued_at,m.queued_at)+interval '24 hours',
    'overdue',coalesce(coalesce(r.queued_at,m.queued_at)+interval '24 hours'<=statement_timestamp(),false),
    'moderated_by',m.decided_by,'moderated_at',m.decided_at,'moderation_note',m.note,
    'risk_codes',coalesce(s.risk_codes,'{}'::text[]) || CASE WHEN r.queued_at IS NOT NULL THEN ARRAY['REPORTED_REVISION'] ELSE '{}'::text[] END,
    'rules_version','v1','public_revision',o.public_content_revision::text,
    'reported_revision',CASE WHEN r.queued_at IS NOT NULL THEN r.public_revision::text END,
    'reported_content',(SELECT jsonb_build_object('title',e.reported_title,'description',e.reported_description)
      FROM tnm_private.offering_revision_reports e
      WHERE e.offering_id=o.id AND r.queued_at IS NOT NULL AND e.public_revision=r.public_revision
      ORDER BY e.reported_at,e.actor_id LIMIT 1))
  FROM public.tutor_offerings o LEFT JOIN tnm_private.offering_publication_moderation m ON m.offering_id=o.id
  LEFT JOIN tnm_private.offering_report_cases r ON r.offering_id=o.id
  LEFT JOIN tnm_private.listing_publication_screenings s
    ON s.listing_kind='offering' AND s.listing_id=o.id AND s.listing_revision=m.revision
  WHERE (p_id IS NOT NULL AND o.id=p_id) OR (p_id IS NULL AND (r.queued_at IS NOT NULL OR (
    o.status IN ('draft','paused') AND m.status='pending' AND m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint)))
  ORDER BY coalesce(coalesce(r.queued_at,m.queued_at)+interval '24 hours'<=statement_timestamp(),false) DESC,
    coalesce(r.queued_at,m.queued_at),o.id
  LIMIT p_limit OFFSET p_offset;
END $$;

CREATE OR REPLACE FUNCTION tnm_private.admin_decide_offering_moderation(p_actor uuid,p_id uuid,p_action text,p_revision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  owner_id uuid; listing public.tutor_offerings; moderation tnm_private.offering_publication_moderation;
  current_case tnm_private.offering_report_cases;
  observed_at timestamptz; rev bigint; review_revision bigint; next_state text;
  has_report boolean; dismiss_report boolean; resolve_archived boolean;
BEGIN
  IF NOT tnm_private.admin_actor_ready() OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
    THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','reject','flag')
    OR p_revision IS NULL OR p_revision !~ '^[0-9]{1,20}$'
    OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 10 AND 500
    THEN RAISE EXCEPTION 'Invalid Offering moderation decision' USING ERRCODE='22023'; END IF;
  SELECT t.user_id INTO owner_id FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id WHERE o.id=p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  PERFORM 1 FROM public.users WHERE id=owner_id FOR UPDATE;
  SELECT * INTO listing FROM public.tutor_offerings WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  observed_at:=clock_timestamp();
  rev:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
  SELECT * INTO moderation FROM tnm_private.offering_publication_moderation m WHERE m.offering_id=p_id;
  SELECT * INTO current_case FROM tnm_private.offering_report_cases WHERE offering_id=p_id;
  review_revision:=greatest(rev,current_case.admin_revision);
  has_report:=current_case.queued_at IS NOT NULL;
  dismiss_report:=p_action='approve' AND listing.status='active' AND has_report;
  resolve_archived:=p_action IN ('approve','reject') AND listing.status='archived' AND has_report;

  IF p_revision<>review_revision::text OR (p_action='flag' AND listing.status<>'active')
    OR (p_action<>'flag' AND NOT dismiss_report AND NOT resolve_archived
      AND (listing.status NOT IN ('draft','paused') OR moderation.status IS DISTINCT FROM 'pending' OR moderation.revision IS DISTINCT FROM rev))
    THEN RETURN jsonb_build_object('error','conflict'); END IF;
  next_state:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pending' END;
  IF p_action='approve' AND NOT dismiss_report AND NOT resolve_archived THEN
    PERFORM tnm_private.assert_moderated_offering_ready(p_id,listing.tutor_id);
  END IF;
  IF p_action='flag' THEN
    UPDATE public.tutor_offerings SET status='paused' WHERE id=p_id RETURNING * INTO listing;
    rev:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
  END IF;
  INSERT INTO tnm_private.offering_publication_moderation(offering_id,revision,status,queued_at,decided_by,decided_at,note)
  VALUES(p_id,rev,next_state,CASE WHEN p_action='flag' THEN coalesce(current_case.queued_at,observed_at) END,p_actor,observed_at,btrim(p_reason))
  ON CONFLICT (offering_id) DO UPDATE SET revision=EXCLUDED.revision,status=EXCLUDED.status,queued_at=EXCLUDED.queued_at,
    decided_by=EXCLUDED.decided_by,decided_at=EXCLUDED.decided_at,note=EXCLUDED.note;
  IF p_action='approve' AND NOT dismiss_report AND NOT resolve_archived THEN
    UPDATE public.tutor_offerings SET status='active' WHERE id=p_id;
  END IF;
  IF has_report THEN
    UPDATE tnm_private.offering_report_cases SET admin_revision=greatest(review_revision,rev)+1,
      queued_at=CASE WHEN p_action='flag' THEN current_case.queued_at END WHERE offering_id=p_id;
    IF p_action<>'flag' THEN
      INSERT INTO public.notifications(recipient_id,type,title,body)
        VALUES(owner_id,'offering_report_review','Cập nhật kiểm duyệt lớp gia sư',
          CASE p_action WHEN 'approve' THEN 'Admin đã hoàn tất rà soát và chấp thuận lớp gia sư.'
            ELSE 'Admin đã hoàn tất rà soát và từ chối lớp gia sư.' END);
    END IF;
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata)
  VALUES(p_actor,'admin.offering.moderation','tutor_offerings',p_id,
    jsonb_build_object('revision',p_revision,'moderation_status',moderation.status),
    jsonb_build_object('moderation_status',next_state),
    jsonb_strip_nulls(jsonb_build_object('action',p_action,'reason',btrim(p_reason),
      'reportedRevision',CASE WHEN has_report THEN current_case.public_revision::text END,
      'reportQueuedAt',CASE WHEN has_report THEN current_case.queued_at END)));
  RETURN (SELECT result FROM tnm_private.admin_offering_moderation(p_actor,p_id,1,0) AS review(result));
END $$;

COMMIT;
