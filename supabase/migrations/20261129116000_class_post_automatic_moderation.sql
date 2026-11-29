BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.listing_publication_screenings (
  listing_kind text NOT NULL CHECK (listing_kind IN ('class_post','offering')),
  listing_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  listing_revision bigint NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  counted_submission boolean NOT NULL,
  rules_version text NOT NULL DEFAULT 'v1',
  risk_codes text[] NOT NULL,
  PRIMARY KEY(listing_kind,listing_id,listing_revision)
);
ALTER TABLE tnm_private.listing_publication_screenings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE tnm_private.listing_publication_screenings
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
CREATE INDEX listing_publication_recent ON tnm_private.listing_publication_screenings(owner_id,listing_kind,checked_at)
  WHERE counted_submission;

CREATE FUNCTION tnm_private.normalize_listing_public_text(p_text text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT btrim(regexp_replace(replace(replace(lower(normalize(coalesce(p_text,''),NFKC)),'ß','ss'),'ς','σ'),
    '[[:space:][:punct:]]+', ' ', 'g'))
$$;

CREATE FUNCTION tnm_private.listing_public_text_risks(p_title text,p_body text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  WITH source AS (
    SELECT lower(normalize(coalesce(p_title,'') || chr(10) || coalesce(p_body,''),NFKC)) AS value
  )
  SELECT array_remove(ARRAY[
    CASE WHEN value ~ '[[:alnum:]_.%+~-]+@[[:alnum:]-]+(\.[[:alnum:]-]+)+'
      OR value ~ '(^|[^[:alnum:]])(0[ .()-]*|\+84[ .()-]*)([0-9][ .()-]*){8}[0-9]($|[^[:alnum:]])'
      OR value ~ 'https?://[^[:space:]]+' THEN 'PUBLIC_CONTACT' END,
    CASE WHEN value ~ '(thanh toán|trả tiền|chuyển khoản|đặt cọc).{0,48}(ngoài (hệ thống|ứng dụng|app)|trực tiếp cho)'
      OR value ~ '(ngoài (hệ thống|ứng dụng|app)).{0,48}(thanh toán|trả tiền|chuyển khoản|đặt cọc)'
      OR value ~ '(liên hệ|nhắn (tin|qua)|inbox|gọi|kết bạn).{0,32}\m(zalo|telegram|whatsapp)\M'
      OR value ~ '\m(zalo|telegram|whatsapp)\M.{0,32}(liên hệ|nhắn (tin|qua)|inbox|gọi|kết bạn)'
      THEN 'EXTERNAL_TRANSACTION' END,
    CASE WHEN value ~ '\mbao[[:space:]]+đỗ\M'
      OR (value ~ 'cam[[:space:]]+kết.{0,72}100[[:space:]]*%'
        AND value ~ '\m(thi|đỗ|đậu|chứng chỉ|bằng cấp|tốt nghiệp|điểm)\M')
      THEN 'MISLEADING_GUARANTEE' END,
    CASE WHEN value ~ '\m(thi[[:space:]]+hộ|bằng[[:space:]]+giả|chứng[[:space:]]+chỉ[[:space:]]+giả)\M'
      THEN 'HARMFUL_OR_FRAUD_SIGNAL' END
  ]::text[],NULL) FROM source
$$;

CREATE FUNCTION tnm_private.record_listing_publication_screen(
  p_kind text,p_listing uuid,p_owner uuid,p_revision bigint,p_title text,p_body text,p_duplicate boolean,p_submission boolean
) RETURNS text[] LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE result text[]; observed_at timestamptz:=clock_timestamp(); counted boolean;
BEGIN
  SELECT s.risk_codes INTO result FROM tnm_private.listing_publication_screenings s
  WHERE s.listing_kind=p_kind AND s.listing_id=p_listing AND s.listing_revision=p_revision;
  IF FOUND THEN RETURN result; END IF;
  counted:=p_submission AND NOT EXISTS (
    SELECT 1 FROM tnm_private.listing_publication_screenings s WHERE s.listing_kind=p_kind
      AND s.listing_id=p_listing AND s.counted_submission
  );
  result:=tnm_private.listing_public_text_risks(p_title,p_body);
  IF p_duplicate THEN result:=array_append(result,'DUPLICATE_ACTIVE_LISTING'); END IF;
  IF (counted AND (SELECT count(*) FROM tnm_private.listing_publication_screenings s
    WHERE s.owner_id=p_owner AND s.listing_kind=p_kind AND s.counted_submission
      AND s.checked_at>observed_at-interval '10 minutes')>=3)
    OR EXISTS (SELECT 1 FROM tnm_private.listing_publication_screenings s
      WHERE s.listing_kind=p_kind AND s.listing_id=p_listing AND s.counted_submission
        AND s.checked_at>observed_at-interval '10 minutes' AND 'EXCESS_SUBMISSIONS'=ANY(s.risk_codes))
  THEN result:=array_append(result,'EXCESS_SUBMISSIONS'); END IF;
  INSERT INTO tnm_private.listing_publication_screenings(
    listing_kind,listing_id,owner_id,listing_revision,checked_at,counted_submission,risk_codes)
  VALUES(p_kind,p_listing,p_owner,p_revision,observed_at,counted,result);
  RETURN result;
END $$;

CREATE FUNCTION tnm_private.screen_class_post_publication(p_actor uuid,p_id uuid,p_submission boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE post public.class_posts; flags text[]; revision bigint; matched_duplicate boolean;
BEGIN
  IF p_actor IS NULL OR p_actor::text IS DISTINCT FROM current_setting('tnm.actor_user_id',true) THEN
    RAISE EXCEPTION 'Class Post owner required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_actor AND u.role='learner'
    AND u.status='active' AND u.identity_verification_status='verified' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Class Post owner required' USING ERRCODE='42501'; END IF;
  SELECT * INTO post FROM public.class_posts c WHERE c.id=p_id AND c.learner_id=p_actor FOR UPDATE;
  IF NOT FOUND OR post.status<>'open' OR post.selected_application_id IS NOT NULL
    OR post.expires_at<=clock_timestamp() OR post.moderation_status<>'pending'
    THEN RAISE EXCEPTION 'Class Post cannot be screened' USING ERRCODE='23514'; END IF;

  revision:=(extract(epoch FROM post.updated_at)*1000000)::bigint;
  IF EXISTS (SELECT 1 FROM tnm_private.listing_publication_screenings s
    WHERE s.listing_kind='class_post' AND s.listing_id=p_id AND s.listing_revision=revision)
    THEN RETURN jsonb_build_object('id',p_id,'status',post.status,'moderation_status',post.moderation_status); END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.class_posts c
    WHERE c.learner_id=p_actor AND c.id<>p_id AND c.discipline_id=post.discipline_id
      AND c.status='open' AND c.moderation_status='approved' AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp())
      AND tnm_private.normalize_listing_public_text(c.title)=tnm_private.normalize_listing_public_text(post.title)
      AND tnm_private.normalize_listing_public_text(c.learning_goal)=tnm_private.normalize_listing_public_text(post.learning_goal)
  ) INTO matched_duplicate;
  flags:=tnm_private.record_listing_publication_screen(
    'class_post',p_id,p_actor,revision,post.title,post.learning_goal,matched_duplicate,p_submission
  );
  IF cardinality(flags)=0 THEN
    UPDATE public.class_posts SET moderation_status='approved',moderated_by=NULL,moderated_at=clock_timestamp(),
      moderation_note=NULL WHERE id=p_id;
    post.moderation_status:='approved';
  END IF;
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor,'class_post.publication_screened','class_posts',p_id,jsonb_build_object(
      'decisionActor','system','status',post.moderation_status,'rulesVersion','v1','revision',revision::text,'riskCodes',flags));
  RETURN jsonb_build_object('id',p_id,'status',post.status,'moderation_status',post.moderation_status);
END $$;

REVOKE ALL ON FUNCTION tnm_private.normalize_listing_public_text(text),tnm_private.listing_public_text_risks(text,text),
  tnm_private.record_listing_publication_screen(text,uuid,uuid,bigint,text,text,boolean,boolean),
  tnm_private.screen_class_post_publication(uuid,uuid,boolean)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.screen_class_post_publication(uuid,uuid,boolean) TO tnm_backend;

-- A true correction is a new revision even if it entered as approved. Related
-- listings continue to use the existing guard; no contract is rewritten.
DO $migration$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.edit_owned_class_post_text(uuid,uuid,text,text)'::regprocedure),chr(13),'');
  marker constant text:=$old$v_before.moderation_status NOT IN ('pending','rejected')$old$;
  screened constant text:=$old$  RETURN jsonb_build_object('id',v_after.id,'title',v_after.title,'learning_goal',v_after.learning_goal,$old$;
BEGIN
  IF strpos(definition,marker)=0 OR strpos(definition,screened)=0 THEN
    RAISE EXCEPTION 'Unexpected owner Class Post edit definition'; END IF;
  definition:=replace(definition,marker,$new$v_before.moderation_status NOT IN ('pending','rejected','approved')$new$);
  definition:=replace(definition,screened,$new$  IF v_title IS DISTINCT FROM v_before.title OR v_goal IS DISTINCT FROM v_before.learning_goal THEN
    v_after.moderation_status:=tnm_private.screen_class_post_publication(p_actor,p_id,false)->>'moderation_status';
  END IF;
$new$ || screened);
  EXECUTE definition;
END $migration$;

-- Expose only structured signals with the existing Admin-only projection.
DO $migration$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.admin_class_post_moderation(uuid,uuid,integer,integer)'::regprocedure),chr(13),'');
  marker constant text:=$old$'moderated_by', c.moderated_by, 'moderated_at', c.moderated_at, 'moderation_note', c.moderation_note$old$;
BEGIN
  IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected Class Post moderation projection'; END IF;
  EXECUTE replace(definition,marker,marker || $new$,
    'risk_codes', coalesce((SELECT s.risk_codes FROM tnm_private.listing_publication_screenings s
      WHERE s.listing_kind='class_post' AND s.listing_id=c.id ORDER BY s.checked_at DESC LIMIT 1),'{}'::text[]),
    'rules_version', 'v1'$new$);
END $migration$;

COMMIT;
