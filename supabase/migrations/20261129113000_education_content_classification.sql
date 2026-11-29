BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.education_content_classifications (
  discipline_id uuid PRIMARY KEY REFERENCES public.disciplines(id) ON DELETE RESTRICT,
  classification text NOT NULL CHECK (classification IN ('general_curriculum','arts','sports','life_skills','other_permitted')),
  source_ref text NOT NULL CHECK (length(source_ref)<=2048 AND source_ref ~ '^https://[^[:space:]/@]+[^[:space:]]*$'),
  revision integer NOT NULL CHECK (revision>0)
);
ALTER TABLE tnm_private.education_content_classifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.education_content_classifications FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

CREATE FUNCTION tnm_private.admin_education_content_list(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('disciplineId',d.id,'name',d.name,'slug',d.slug,
    'classification',c.classification,'sourceRef',c.source_ref,'revision',coalesce(c.revision,0)) ORDER BY d.sort_order,d.slug),'[]'::jsonb)
    FROM public.disciplines d LEFT JOIN tnm_private.education_content_classifications c ON c.discipline_id=d.id
    WHERE d.is_active);
END $$;

CREATE FUNCTION tnm_private.admin_education_content_update(p_actor uuid,p_discipline uuid,p_expected integer,
  p_classification text,p_source text,p_reason text,p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE previous tnm_private.education_content_classifications; current_row tnm_private.education_content_classifications;
BEGIN
  IF p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) OR NOT tnm_private.admin_actor_ready() THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
  END IF;
  IF p_operation IS NULL OR p_expected IS NULL OR p_expected<0
    OR p_classification IS NULL OR p_classification NOT IN ('general_curriculum','arts','sports','life_skills','other_permitted')
    OR p_source IS NULL OR length(p_source)>2048 OR p_source !~ '^https://[^[:space:]/@]+[^[:space:]]*$'
    OR coalesce(length(btrim(p_reason)),0) NOT BETWEEN 10 AND 500 THEN
    RAISE EXCEPTION 'Invalid education content classification' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.disciplines WHERE id=p_discipline AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Discipline not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO previous FROM tnm_private.education_content_classifications WHERE discipline_id=p_discipline;
  IF coalesce(previous.revision,0)<>p_expected THEN
    RAISE EXCEPTION 'Education classification revision changed' USING ERRCODE='40001';
  END IF;
  INSERT INTO tnm_private.education_content_classifications(discipline_id,classification,source_ref,revision)
  VALUES(p_discipline,p_classification,p_source,p_expected+1)
  ON CONFLICT (discipline_id) DO UPDATE SET classification=EXCLUDED.classification,
    source_ref=EXCLUDED.source_ref,revision=EXCLUDED.revision
  RETURNING * INTO current_row;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  VALUES(p_actor,'admin.catalog.education-content.update','discipline',p_discipline,jsonb_build_object(
    'previous',to_jsonb(previous),'current',to_jsonb(current_row),'reason',btrim(p_reason),'operationId',p_operation));
  RETURN jsonb_build_object('disciplineId',p_discipline,'classification',current_row.classification,
    'sourceRef',current_row.source_ref,'revision',current_row.revision);
END $$;

DO $$
DECLARE predicate text;
BEGIN
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT predicate FROM pg_constraint
  WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check';
  ALTER TABLE public.core_api_mutation_receipts DROP CONSTRAINT core_api_mutation_receipts_operation_kind_check;
  EXECUTE format('ALTER TABLE public.core_api_mutation_receipts ADD CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK ((%s) OR operation_kind=%L)',
    predicate,'admin.catalog.education-content.update');
END $$;

CREATE FUNCTION tnm_private.class_has_primary_target(p_levels uuid[],p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.education_levels e WHERE e.code IN ('PRIMARY','GRADE_1','GRADE_2','GRADE_3','GRADE_4','GRADE_5')
    AND (e.id=ANY(p_levels) OR EXISTS (SELECT 1 FROM tnm_private.learner_student_profiles s
      WHERE s.account_id=p_learner AND s.education_level_id=e.id)));
$$;

CREATE FUNCTION tnm_private.class_education_failure(p_discipline uuid,p_levels uuid[],p_learner uuid)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT CASE WHEN NOT tnm_private.class_has_primary_target(p_levels,p_learner) THEN NULL
    WHEN c.classification IS NULL THEN 'TE007'
    WHEN c.classification='general_curriculum' THEN 'TE006' ELSE NULL END
  FROM (SELECT 1) source LEFT JOIN tnm_private.education_content_classifications c ON c.discipline_id=p_discipline;
$$;

CREATE FUNCTION tnm_private.assert_class_education_content(p_discipline uuid,p_levels uuid[],p_learner uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE failure text;
BEGIN
  IF NOT tnm_private.class_has_primary_target(p_levels,p_learner) THEN RETURN; END IF;
  PERFORM 1 FROM public.disciplines WHERE id=p_discipline FOR KEY SHARE;
  failure:=tnm_private.class_education_failure(p_discipline,p_levels,p_learner);
  IF failure IS NOT NULL THEN
    RAISE EXCEPTION 'Education content is unavailable for primary-school enrollment' USING ERRCODE=failure;
  END IF;
END $$;

CREATE FUNCTION tnm_private.class_request_education_failure(p_request uuid)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT tnm_private.class_education_failure(r.discipline_id,
    ARRAY(SELECT l.education_level_id FROM public.request_levels l WHERE l.request_id=r.id),r.learner_id)
  FROM public.tutoring_requests r WHERE r.id=p_request;
$$;

CREATE FUNCTION tnm_private.guard_class_education_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE subject uuid; learner uuid; levels uuid[];
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'class_posts' THEN
      subject:=NEW.discipline_id; learner:=NEW.learner_id;
      levels:=ARRAY[NEW.education_level_id] || ARRAY(SELECT e.education_level_id FROM public.class_post_education_levels e WHERE e.class_post_id=NEW.id);
    WHEN 'class_post_education_levels' THEN
      SELECT p.discipline_id,p.learner_id INTO subject,learner FROM public.class_posts p WHERE p.id=NEW.class_post_id;
      levels:=ARRAY[NEW.education_level_id];
    WHEN 'tutor_offerings' THEN
      subject:=NEW.discipline_id;
      levels:=ARRAY(SELECT e.education_level_id FROM public.tutor_offering_education_levels e WHERE e.offering_id=NEW.id);
    WHEN 'tutor_offering_education_levels' THEN
      SELECT o.discipline_id INTO subject FROM public.tutor_offerings o WHERE o.id=NEW.offering_id AND o.status='active';
      levels:=ARRAY[NEW.education_level_id];
    WHEN 'class_applications' THEN
      SELECT p.discipline_id,p.learner_id,ARRAY[p.education_level_id] || ARRAY(SELECT e.education_level_id
        FROM public.class_post_education_levels e WHERE e.class_post_id=p.id)
        INTO subject,learner,levels FROM public.class_posts p WHERE p.id=NEW.class_post_id;
    WHEN 'tutoring_requests' THEN
      subject:=NEW.discipline_id; learner:=NEW.learner_id;
      levels:=ARRAY(SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id=NEW.id);
    WHEN 'request_levels' THEN
      SELECT r.discipline_id,r.learner_id INTO subject,learner FROM public.tutoring_requests r WHERE r.id=NEW.request_id AND r.status='pending';
      levels:=ARRAY[NEW.education_level_id];
    WHEN 'request_tuition_reservations' THEN
      SELECT r.discipline_id,r.learner_id,ARRAY(SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id=r.id)
        INTO subject,learner,levels FROM public.tutoring_requests r WHERE r.id=NEW.request_id;
    WHEN 'class_renewal_proposals' THEN
      SELECT r.discipline_id,r.learner_id,ARRAY(SELECT e.education_level_id FROM public.request_levels e WHERE e.request_id=r.id)
        INTO subject,learner,levels FROM public.tutoring_requests r WHERE r.id=NEW.original_request_id;
  END CASE;
  IF subject IS NOT NULL THEN PERFORM tnm_private.assert_class_education_content(subject,levels,learner); END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER class_posts_education_content_create BEFORE INSERT ON public.class_posts
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_posts_education_content_edit BEFORE UPDATE OF discipline_id,title,learning_goal,education_level_id ON public.class_posts
  FOR EACH ROW WHEN (NEW.status='open') EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_posts_education_content_publish BEFORE UPDATE OF moderation_status ON public.class_posts
  FOR EACH ROW WHEN (NEW.status='open' AND NEW.moderation_status='approved' AND OLD.moderation_status IS DISTINCT FROM NEW.moderation_status)
  EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_ed_levels_education_content BEFORE INSERT OR UPDATE ON public.class_post_education_levels
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER tutor_offering_education_content BEFORE INSERT OR UPDATE ON public.tutor_offerings
  FOR EACH ROW WHEN (NEW.status='active') EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER tutor_offering_level_education_content BEFORE INSERT OR UPDATE ON public.tutor_offering_education_levels
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_application_education_content_create BEFORE INSERT ON public.class_applications
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_application_education_content_select BEFORE UPDATE OF status ON public.class_applications
  FOR EACH ROW WHEN (NEW.status='selected') EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_request_education_content_create BEFORE INSERT ON public.tutoring_requests
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER class_request_education_content_bind BEFORE UPDATE OF status ON public.tutoring_requests
  FOR EACH ROW WHEN (NEW.status='accepted' AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER request_level_education_content BEFORE INSERT OR UPDATE ON public.request_levels
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER tuition_education_content_reserve BEFORE INSERT ON tnm_private.request_tuition_reservations
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER renewal_education_content_propose BEFORE INSERT ON tnm_private.class_renewal_proposals
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_class_education_content();
CREATE TRIGGER renewal_education_content_accept BEFORE UPDATE OF accepted_at ON tnm_private.class_renewal_proposals
  FOR EACH ROW WHEN (OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL) EXECUTE FUNCTION tnm_private.guard_class_education_content();

DO $$
DECLARE
  source text:=replace(pg_get_functiondef('tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)'::regprocedure),chr(13),'');
  marker text:=$loc$'platformFeeBps',f.platform_fee_bps,
      'contractValid',coalesce((r.data->>'contractValid')::boolean,false)$loc$;
BEGIN
  IF length(source)-length(replace(source,marker,''))<>length(marker) THEN
    RAISE EXCEPTION 'Unexpected scheduling education eligibility contract';
  END IF;
  EXECUTE replace(source,marker,marker || $loc$
        AND tnm_private.class_request_education_failure((r.data->>'id')::uuid) IS NULL$loc$);
END $$;

REVOKE ALL ON FUNCTION tnm_private.admin_education_content_list(uuid),
  tnm_private.admin_education_content_update(uuid,uuid,integer,text,text,text,uuid),
  tnm_private.class_has_primary_target(uuid[],uuid),tnm_private.class_education_failure(uuid,uuid[],uuid),
  tnm_private.assert_class_education_content(uuid,uuid[],uuid),tnm_private.class_request_education_failure(uuid),
  tnm_private.guard_class_education_content() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.admin_education_content_list(uuid),
  tnm_private.admin_education_content_update(uuid,uuid,integer,text,text,text,uuid) TO tnm_backend;

COMMIT;
