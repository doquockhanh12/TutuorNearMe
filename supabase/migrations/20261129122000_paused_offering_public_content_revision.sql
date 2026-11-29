BEGIN;
SET LOCAL lock_timeout='5s';

ALTER TABLE tnm_private.offering_publication_moderation ADD COLUMN owner_correction_pending boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION tnm_private.track_offering_public_content_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.public_content_revision:=1;
  ELSIF (NEW.title,NEW.description) IS DISTINCT FROM (OLD.title,OLD.description) THEN
    NEW.public_content_revision:=OLD.public_content_revision+1;
    NEW.updated_at:=greatest(NEW.updated_at,OLD.updated_at+interval '1 microsecond');
  ELSE
    NEW.public_content_revision:=OLD.public_content_revision;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION tnm_private.edit_paused_offering_public_content(p_actor uuid,p_id uuid,p_patch jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  listing public.tutor_offerings; moderation tnm_private.offering_publication_moderation;
  next_title text; next_description text; updated_revision bigint;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object' OR p_patch='{}'::jsonb
    THEN RAISE EXCEPTION 'Public content correction required' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(p_patch) item WHERE item.key NOT IN ('title','description') OR jsonb_typeof(item.value)<>'string')
    OR (p_patch ? 'title' AND (char_length(p_patch->>'title') NOT BETWEEN 2 AND 180 OR p_patch->>'title' !~ '[^[:space:]]'))
    OR (p_patch ? 'description' AND char_length(p_patch->>'description')>5000)
    THEN RAISE EXCEPTION 'Only valid public title and description may be corrected' USING ERRCODE='22023'; END IF;

  PERFORM 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  SELECT o.* INTO listing FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
    WHERE o.id=p_id AND t.user_id=p_actor FOR UPDATE OF o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  SELECT * INTO moderation FROM tnm_private.offering_publication_moderation WHERE offering_id=p_id;
  IF listing.status<>'paused' OR moderation.status IS NULL OR moderation.status NOT IN ('pending','rejected')
    OR moderation.revision IS DISTINCT FROM (extract(epoch FROM listing.updated_at)*1000000)::bigint
    THEN RAISE EXCEPTION 'Offering is not available for a public-content correction' USING ERRCODE='23514'; END IF;

  next_title:=coalesce(p_patch->>'title',listing.title);
  next_description:=coalesce(p_patch->>'description',listing.description);
  IF (next_title,next_description) IS DISTINCT FROM (listing.title,listing.description) THEN
    UPDATE public.tutor_offerings SET title=next_title,description=next_description,updated_at=clock_timestamp()
      WHERE id=p_id RETURNING * INTO listing;
    updated_revision:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
    UPDATE tnm_private.offering_publication_moderation SET revision=updated_revision,owner_correction_pending=true WHERE offering_id=p_id;
    UPDATE tnm_private.offering_report_cases SET admin_revision=greatest(admin_revision,updated_revision)+1 WHERE offering_id=p_id;
    INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
      VALUES(p_actor,'offering.moderation_content_corrected','tutor_offerings',p_id,
        jsonb_build_object('publicRevision',listing.public_content_revision::text));
  END IF;
  RETURN jsonb_build_object('id',p_id,'status','paused');
END $$;

CREATE FUNCTION tnm_private.resubmit_paused_offering_public_content(p_actor uuid,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  listing public.tutor_offerings; moderation tnm_private.offering_publication_moderation;
  rev bigint; duplicate_content boolean; manual_hold boolean; reported_at timestamptz;
  flags text[]; next_state text; observed_at timestamptz;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true)
    THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.users WHERE id=p_actor AND role='tutor' AND status='active' AND identity_verification_status='verified' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  SELECT o.* INTO listing FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
    WHERE o.id=p_id AND t.user_id=p_actor FOR UPDATE OF o;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offering owner required' USING ERRCODE='42501'; END IF;
  rev:=(extract(epoch FROM listing.updated_at)*1000000)::bigint;
  SELECT * INTO moderation FROM tnm_private.offering_publication_moderation WHERE offering_id=p_id;
  IF listing.status<>'paused' OR moderation.status IS NULL OR moderation.status NOT IN ('pending','rejected')
    OR moderation.revision IS DISTINCT FROM rev THEN RAISE EXCEPTION 'Corrected Offering required' USING ERRCODE='23514'; END IF;
  IF NOT moderation.owner_correction_pending THEN
    IF EXISTS(SELECT 1 FROM tnm_private.listing_publication_screenings s
      WHERE s.listing_kind='offering' AND s.listing_id=p_id AND s.listing_revision=rev)
      THEN RETURN jsonb_build_object('id',p_id,'status','paused','moderation_status',moderation.status); END IF;
    RAISE EXCEPTION 'Corrected Offering required' USING ERRCODE='23514';
  END IF;

  PERFORM tnm_private.assert_moderated_offering_ready(p_id,listing.tutor_id);
  SELECT c.queued_at INTO reported_at FROM tnm_private.offering_report_cases c WHERE c.offering_id=p_id;
  manual_hold:=moderation.status='pending' AND moderation.queued_at IS NOT NULL;
  SELECT EXISTS (
    SELECT 1 FROM public.tutor_offerings o LEFT JOIN tnm_private.offering_publication_moderation m ON m.offering_id=o.id
    WHERE o.tutor_id=listing.tutor_id AND o.id<>p_id AND o.discipline_id=listing.discipline_id
      AND (o.status='active' OR (o.status IN ('draft','paused') AND m.status='pending'
        AND m.revision=(extract(epoch FROM o.updated_at)*1000000)::bigint))
      AND tnm_private.normalize_listing_public_text(o.title)=tnm_private.normalize_listing_public_text(listing.title)
      AND tnm_private.normalize_listing_public_text(o.description)=tnm_private.normalize_listing_public_text(listing.description)
  ) INTO duplicate_content;
  flags:=tnm_private.record_listing_publication_screen('offering',p_id,p_actor,rev,listing.title,listing.description,duplicate_content,false);
  observed_at:=clock_timestamp();
  next_state:=CASE WHEN cardinality(flags)=0 AND reported_at IS NULL AND NOT manual_hold THEN 'approved' ELSE 'pending' END;
  UPDATE tnm_private.offering_publication_moderation SET status=next_state,owner_correction_pending=false,
    queued_at=CASE WHEN next_state='pending' THEN coalesce(reported_at,moderation.queued_at,observed_at) END,
    decided_at=CASE WHEN next_state='approved' THEN observed_at END,decided_by=NULL,note=NULL WHERE offering_id=p_id;
  UPDATE tnm_private.offering_report_cases SET admin_revision=greatest(admin_revision,rev)+1 WHERE offering_id=p_id;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'offering.publication_screened','tutor_offerings',p_id,
      jsonb_build_object('decisionActor','system','status',next_state,'rulesVersion','v1','revision',rev::text,'riskCodes',flags));
  IF next_state='approved' THEN UPDATE public.tutor_offerings SET status='active' WHERE id=p_id RETURNING * INTO listing; END IF;
  RETURN jsonb_build_object('id',p_id,'status',listing.status,'moderation_status',next_state);
END $$;

REVOKE ALL ON FUNCTION tnm_private.edit_paused_offering_public_content(uuid,uuid,jsonb),
  tnm_private.resubmit_paused_offering_public_content(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.edit_paused_offering_public_content(uuid,uuid,jsonb),
  tnm_private.resubmit_paused_offering_public_content(uuid,uuid) TO tnm_backend;

DO $migration$
DECLARE source text; marker text;
BEGIN
  source:=replace(pg_get_functiondef('tnm_private.admin_offering_moderation(uuid,uuid,integer,integer)'::regprocedure),chr(13),'');
  marker:=$old$o.status IN ('draft','paused') AND m.status='pending' AND m.revision=$old$;
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering moderation queue'; END IF;
  EXECUTE replace(source,marker,$new$o.status IN ('draft','paused') AND m.status='pending' AND m.queued_at IS NOT NULL AND m.revision=$new$);

  source:=replace(pg_get_functiondef('tnm_private.admin_decide_offering_moderation(uuid,uuid,text,text,text)'::regprocedure),chr(13),'');
  marker:= '  has_report boolean; dismiss_report boolean; resolve_archived boolean;';
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering moderation decision'; END IF;
  source:=replace(source,marker,marker||chr(10)||'  resolve_before_correction boolean;');
  marker:=$old$  IF p_revision<>review_revision::text OR (p_action='flag' AND listing.status<>'active')$old$;
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering moderation revision predicate'; END IF;
  source:=replace(source,marker,$new$  resolve_before_correction:=listing.status='paused' AND has_report AND moderation.owner_correction_pending;
  IF p_revision<>review_revision::text OR (p_action='flag' AND listing.status<>'active')
    OR (p_action='approve' AND moderation.owner_correction_pending AND NOT resolve_before_correction AND NOT resolve_archived)$new$);
  marker:=$old$  next_state:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pending' END;$old$;
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering moderation decision state'; END IF;
  source:=replace(source,marker,$new$  next_state:=CASE WHEN p_action='approve' AND resolve_before_correction THEN 'pending'
    WHEN p_action='approve' THEN 'approved' WHEN p_action='reject' THEN 'rejected' ELSE 'pending' END;$new$);
  marker:=$old$p_action='approve' AND NOT dismiss_report AND NOT resolve_archived$old$;
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering activation guard'; END IF;
  source:=replace(source,marker,marker||' AND NOT resolve_before_correction');
  marker:=$old$CASE p_action WHEN 'approve' THEN 'Admin đã hoàn tất rà soát và chấp thuận lớp gia sư.'
            ELSE 'Admin đã hoàn tất rà soát và từ chối lớp gia sư.' END$old$;
  IF strpos(source,marker)=0 THEN RAISE EXCEPTION 'Unexpected Offering report resolution notice'; END IF;
  EXECUTE replace(source,marker,$new$CASE WHEN p_action='approve' AND resolve_before_correction THEN
              'Admin đã đóng báo cáo. Hãy gửi lại nội dung đã sửa để tiếp tục kiểm duyệt.'
            WHEN p_action='approve' THEN 'Admin đã hoàn tất rà soát và chấp thuận lớp gia sư.'
            ELSE 'Admin đã hoàn tất rà soát và từ chối lớp gia sư.' END$new$);
END $migration$;

COMMIT;
