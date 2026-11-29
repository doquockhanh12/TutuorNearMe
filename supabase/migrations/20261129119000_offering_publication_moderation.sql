BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.offering_publication_moderation (
  offering_id uuid PRIMARY KEY REFERENCES public.tutor_offerings(id) ON DELETE CASCADE,
  revision bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected')),
  queued_at timestamptz,
  decided_by uuid REFERENCES public.users(id),
  decided_at timestamptz,
  note text
);
ALTER TABLE tnm_private.offering_publication_moderation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.offering_publication_moderation
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE INDEX offering_moderation_queue_priority ON tnm_private.offering_publication_moderation(queued_at,offering_id)
  WHERE status='pending';

-- Reuse the canonical occupation and publication validations for Admin activation,
-- which runs as the function owner. The owner-facing occupation guard remains.
DO $migration$
DECLARE
  source text:=replace(pg_get_functiondef('tnm_private.tutor_occupation_for_publication(uuid,uuid)'::regprocedure),chr(13),'');
  start_check int:=strpos(source,'  IF p_actor IS NULL');
  end_check int:=strpos(source,'  SELECT * INTO occupation FROM');
  body_end int:=end_check+strpos(substr(source,end_check),'$function$')-1;
BEGIN
  IF start_check=0 OR end_check<=start_check OR body_end<=end_check THEN RAISE EXCEPTION 'Unexpected offering occupation guard'; END IF;
  EXECUTE replace(overlay(source placing '' from start_check for end_check-start_check),
    'tutor_occupation_for_publication(p_actor uuid, p_tutor uuid)','validated_offering_occupation(p_tutor uuid)');
  EXECUTE overlay(source placing '  RETURN tnm_private.validated_offering_occupation(p_tutor);' || chr(10) || 'END' || chr(10)
    from end_check for body_end-end_check);
END $migration$;

DO $migration$
DECLARE source text:=replace(pg_get_functiondef('tnm_private.phase12_guard_offering()'::regprocedure),chr(13),'');
  marker constant text:=$old$ IF current_user<>'tnm_backend' THEN RETURN NEW; END IF;$old$;
  transition constant text:=$old$   (OLD.status IN ('active','paused') AND NEW.status='archived')) THEN$old$;
BEGIN
  IF strpos(source,marker)=0 OR strpos(source,transition)=0 THEN RAISE EXCEPTION 'Unexpected Offering publication guard'; END IF;
  source:=replace(source,marker,$new$ IF current_user<>'tnm_backend'
  AND NOT (TG_OP='UPDATE' AND NEW.status='active' AND OLD.status IN ('draft','paused')) THEN RETURN NEW; END IF;$new$);
  EXECUTE replace(source,transition,$new$   (OLD.status IN ('active','paused') AND NEW.status='archived') OR
   (OLD.status='paused' AND NEW.status='active' AND current_user<>'tnm_backend')) THEN$new$);
END $migration$;

CREATE FUNCTION tnm_private.moderated_offering_schedule_ready(p_id uuid,p_duration integer,p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  WITH recurring AS (
    SELECT s.id,s.weekday,s.starts_local,s.timezone,(p_now AT TIME ZONE s.timezone)::date AS local_today
      FROM tnm_private.offering_schedule_proposals s WHERE s.offering_id=p_id AND s.retired_at IS NULL
  ), local_slots AS (
    SELECT id,timezone,local_today+((weekday-extract(isodow FROM local_today)::integer+7)%7+7*week)+starts_local AS local_at
      FROM recurring CROSS JOIN generate_series(0,4) AS series(week)
  ), instants AS (
    SELECT *,local_at AT TIME ZONE timezone AS starts_at FROM local_slots
  ), upcoming AS (
    SELECT *,row_number() OVER (PARTITION BY id ORDER BY starts_at) AS occurrence FROM instants WHERE starts_at>p_now
  ), ordered AS (
    SELECT *,lag(starts_at) OVER (ORDER BY starts_at,id) AS prior_start FROM upcoming WHERE occurrence<=4
  )
  SELECT (SELECT count(*)>0 AND count(DISTINCT timezone)=1 FROM recurring)
   AND NOT EXISTS (SELECT 1 FROM ordered WHERE starts_at<prior_start+make_interval(mins=>p_duration))
   AND NOT EXISTS (
     SELECT 1 FROM ordered o
     WHERE (o.starts_at AT TIME ZONE o.timezone)<>o.local_at
       OR EXISTS (
         SELECT 1 FROM (VALUES (o.starts_at-interval '48 hours'),(o.starts_at+interval '48 hours')) AS probes(probe)
         CROSS JOIN LATERAL (SELECT (o.local_at-(probe AT TIME ZONE o.timezone)+(probe AT TIME ZONE 'UTC')) AT TIME ZONE 'UTC' AS alternate) candidate
         WHERE candidate.alternate<>o.starts_at AND (candidate.alternate AT TIME ZONE o.timezone)=o.local_at
       )
   )
$$;

CREATE FUNCTION tnm_private.assert_moderated_offering_ready(p_id uuid,p_tutor uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE owner_id uuid; subject uuid; scheme text; duration integer;
BEGIN
  PERFORM tnm_private.lock_class_legal_reference_data();
  SELECT u.id,o.discipline_id,d.level_scheme,o.session_minutes INTO owner_id,subject,scheme,duration FROM public.tutor_offerings o
    JOIN public.disciplines d ON d.id=o.discipline_id AND d.is_active
    JOIN public.tutor_profiles t ON t.id=o.tutor_id AND t.moderation_status='approved'
    JOIN public.users u ON u.id=t.user_id AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
    WHERE o.id=p_id AND t.id=p_tutor AND o.title ~ '[^[:space:]]' AND coalesce(char_length(o.description),0)<=5000
      AND o.session_minutes IS NOT NULL FOR SHARE OF d;
  IF owner_id IS NULL
    OR tnm_private.validated_offering_occupation(p_tutor) IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.class_listing_prices p WHERE p.tutor_offering_id=p_id)
    OR NOT EXISTS(SELECT 1 FROM public.tutor_offering_formats f WHERE f.offering_id=p_id)
    OR NOT tnm_private.moderated_offering_schedule_ready(p_id,duration,statement_timestamp())
    OR NOT (
      EXISTS(SELECT 1 FROM public.tutor_offering_education_levels e WHERE e.offering_id=p_id)
      OR EXISTS(SELECT 1 FROM public.tutor_offering_skill_levels s WHERE s.offering_id=p_id)
    )
    OR EXISTS(SELECT 1 FROM public.tutor_offering_education_levels e JOIN public.education_levels l ON l.id=e.education_level_id
      WHERE e.offering_id=p_id AND (scheme NOT IN ('academic','mixed') OR NOT l.is_active OR NOT l.is_selectable))
    OR EXISTS(SELECT 1 FROM public.tutor_offering_skill_levels s JOIN public.skill_levels l ON l.id=s.skill_level_id
      WHERE s.offering_id=p_id AND (scheme NOT IN ('skill','mixed') OR NOT l.is_active))
    THEN RAISE EXCEPTION 'Offering is not eligible for publication' USING ERRCODE='23514'; END IF;
  PERFORM tnm_private.assert_class_party_onboarding(owner_id,'tutor',clock_timestamp());
  PERFORM tnm_private.assert_class_education_content(subject,ARRAY(
    SELECT e.education_level_id FROM public.tutor_offering_education_levels e WHERE e.offering_id=p_id),NULL);
END $$;

CREATE FUNCTION tnm_private.read_owned_offering_moderation(p_actor uuid,p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT coalesce(CASE WHEN m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint THEN m.status END,
    CASE WHEN o.status='active' THEN 'approved' END)
  FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
  LEFT JOIN tnm_private.offering_publication_moderation m ON m.offering_id=o.id
  WHERE o.id=p_id AND t.user_id=p_actor AND p_actor::text=current_setting('tnm.actor_user_id',true)
$$;

CREATE FUNCTION tnm_private.screen_offering_publication(p_actor uuid,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tutor uuid; listing public.tutor_offerings; moderation tnm_private.offering_publication_moderation;
  flags text[]; rev bigint; next_state text; duplicate_content boolean;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active'
    AND identity_verification_status='verified' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  SELECT id INTO tutor FROM public.tutor_profiles WHERE user_id=p_actor AND moderation_status='approved' FOR UPDATE;
  SELECT * INTO listing FROM public.tutor_offerings WHERE id=p_id AND tutor_id=tutor FOR UPDATE;
  IF NOT FOUND OR listing.status<>'draft' THEN RAISE EXCEPTION 'Offering draft required' USING ERRCODE='23514'; END IF;
  PERFORM tnm_private.assert_moderated_offering_ready(p_id,tutor);
  rev:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
  SELECT * INTO moderation FROM tnm_private.offering_publication_moderation m WHERE m.offering_id=p_id;
  IF FOUND AND moderation.revision=rev THEN RETURN jsonb_build_object('moderation_status',moderation.status); END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.tutor_offerings o LEFT JOIN tnm_private.offering_publication_moderation m ON m.offering_id=o.id
    WHERE o.tutor_id=tutor AND o.id<>p_id AND o.discipline_id=listing.discipline_id
      AND (o.status='active' OR (o.status IN ('draft','paused') AND m.status='pending'
        AND m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint))
      AND tnm_private.normalize_listing_public_text(o.title)=tnm_private.normalize_listing_public_text(listing.title)
      AND tnm_private.normalize_listing_public_text(o.description)=tnm_private.normalize_listing_public_text(listing.description)
  ) INTO duplicate_content;
  flags:=tnm_private.record_listing_publication_screen('offering',p_id,p_actor,rev,listing.title,listing.description,duplicate_content,true);
  next_state:=CASE WHEN cardinality(flags)=0 THEN 'approved' ELSE 'pending' END;
  INSERT INTO tnm_private.offering_publication_moderation AS m(offering_id,revision,status,queued_at,decided_at)
  VALUES(p_id,rev,next_state,CASE WHEN next_state='pending' THEN clock_timestamp() END,
    CASE WHEN next_state='approved' THEN clock_timestamp() END)
  ON CONFLICT (offering_id) DO UPDATE SET revision=excluded.revision,status=excluded.status,
    queued_at=CASE WHEN excluded.status='pending' AND m.status='pending' THEN m.queued_at ELSE excluded.queued_at END,
    decided_by=NULL,decided_at=excluded.decided_at,note=NULL;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'offering.publication_screened','tutor_offerings',p_id,
      jsonb_build_object('decisionActor','system','status',next_state,'rulesVersion','v1','revision',rev::text,'riskCodes',flags));
  RETURN jsonb_build_object('moderation_status',next_state);
END $$;

CREATE FUNCTION tnm_private.require_offering_publication_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM tnm_private.offering_publication_moderation m
    WHERE m.offering_id=NEW.id AND m.status='approved' AND m.revision=(extract(epoch FROM OLD.updated_at)*1000000)::bigint)
    THEN RAISE EXCEPTION 'Current Offering publication decision required' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER offering_moderation_publication_guard BEFORE UPDATE OF status ON public.tutor_offerings
FOR EACH ROW WHEN (NEW.status='active' AND OLD.status<>'active') EXECUTE FUNCTION tnm_private.require_offering_publication_decision();

CREATE FUNCTION tnm_private.admin_offering_moderation(p_actor uuid,p_id uuid,p_limit integer,p_offset integer)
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
    'revision',((extract(epoch FROM o.updated_at)*1000000)::bigint)::text,
    'queued_at',m.queued_at,'review_due_at',m.queued_at+interval '24 hours',
    'overdue',coalesce(m.queued_at+interval '24 hours'<=statement_timestamp(),false),
    'moderated_by',m.decided_by,'moderated_at',m.decided_at,'moderation_note',m.note,
    'risk_codes',coalesce(s.risk_codes,'{}'::text[]),'rules_version','v1')
  FROM public.tutor_offerings o LEFT JOIN tnm_private.offering_publication_moderation m ON m.offering_id=o.id
  LEFT JOIN tnm_private.listing_publication_screenings s
    ON s.listing_kind='offering' AND s.listing_id=o.id AND s.listing_revision=m.revision
  WHERE (p_id IS NOT NULL AND o.id=p_id) OR (p_id IS NULL AND o.status IN ('draft','paused') AND m.status='pending'
    AND m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint)
  ORDER BY coalesce(m.queued_at+interval '24 hours'<=statement_timestamp(),false) DESC,m.queued_at,o.id
  LIMIT p_limit OFFSET p_offset;
END $$;

CREATE FUNCTION tnm_private.admin_decide_offering_moderation(p_actor uuid,p_id uuid,p_action text,p_revision text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  owner_id uuid; listing public.tutor_offerings; moderation tnm_private.offering_publication_moderation;
  observed_at timestamptz; rev bigint; next_state text;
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
  IF p_revision<>rev::text OR (p_action='flag' AND listing.status<>'active')
    OR (p_action<>'flag' AND (listing.status NOT IN ('draft','paused') OR moderation.status IS DISTINCT FROM 'pending'
      OR moderation.revision IS DISTINCT FROM rev)) THEN RETURN jsonb_build_object('error','conflict'); END IF;
  next_state:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pending' END;
  IF p_action='approve' THEN PERFORM tnm_private.assert_moderated_offering_ready(p_id,listing.tutor_id); END IF;
  IF p_action='flag' THEN
    UPDATE public.tutor_offerings SET status='paused' WHERE id=p_id RETURNING * INTO listing;
    rev:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
  END IF;
  INSERT INTO tnm_private.offering_publication_moderation(offering_id,revision,status,queued_at,decided_by,decided_at,note)
  VALUES(p_id,rev,next_state,CASE WHEN p_action='flag' THEN observed_at END,p_actor,observed_at,btrim(p_reason))
  ON CONFLICT (offering_id) DO UPDATE SET revision=excluded.revision,status=excluded.status,queued_at=excluded.queued_at,
    decided_by=excluded.decided_by,decided_at=excluded.decided_at,note=excluded.note;
  IF p_action='approve' THEN UPDATE public.tutor_offerings SET status='active' WHERE id=p_id; END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata)
  VALUES(p_actor,'admin.offering.moderation','tutor_offerings',p_id,
    jsonb_build_object('revision',p_revision,'moderation_status',moderation.status),
    jsonb_build_object('moderation_status',next_state),jsonb_build_object('action',p_action,'reason',btrim(p_reason)));
  RETURN (SELECT result FROM tnm_private.admin_offering_moderation(p_actor,p_id,1,0) AS review(result));
END $$;

REVOKE ALL ON FUNCTION tnm_private.validated_offering_occupation(uuid),tnm_private.assert_moderated_offering_ready(uuid,uuid),
  tnm_private.moderated_offering_schedule_ready(uuid,integer,timestamptz),
  tnm_private.read_owned_offering_moderation(uuid,uuid),tnm_private.screen_offering_publication(uuid,uuid),
  tnm_private.require_offering_publication_decision(),tnm_private.admin_offering_moderation(uuid,uuid,integer,integer),
  tnm_private.admin_decide_offering_moderation(uuid,uuid,text,text,text)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.read_owned_offering_moderation(uuid,uuid),tnm_private.screen_offering_publication(uuid,uuid),
  tnm_private.admin_offering_moderation(uuid,uuid,integer,integer),
  tnm_private.admin_decide_offering_moderation(uuid,uuid,text,text,text) TO tnm_backend;

DO $migration$
DECLARE predicate text;
BEGIN
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT predicate FROM pg_constraint
  WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check';
  ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
  EXECUTE format('ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind=%L)',
    predicate,'admin.offering.moderation');
END $migration$;

COMMIT;
