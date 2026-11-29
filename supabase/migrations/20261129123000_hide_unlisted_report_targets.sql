BEGIN;
SET LOCAL lock_timeout='5s';

-- An exact account-owned receipt is replayable after unpublication. Any
-- other submission must pass the current public visibility check first.
CREATE FUNCTION pg_temp.patch_report_visibility(p_rpc regprocedure,p_old text,p_new text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=replace(pg_get_functiondef(p_rpc),chr(13),'');
BEGIN
  IF length(definition)-length(replace(definition,p_old,''))<>length(p_old) THEN
    RAISE EXCEPTION 'Unexpected publication report contract for %',p_rpc;
  END IF;
  EXECUTE replace(definition,p_old,p_new);
END $$;

SELECT pg_temp.patch_report_visibility(
  'tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid)',
$old$  IF FOUND THEN
    IF prior.class_post_id<>p_post OR prior.public_revision::text<>p_revision
      THEN RAISE EXCEPTION 'Report operation already used' USING ERRCODE='RP009'; END IF;
$old$,
$new$  IF FOUND AND prior.class_post_id=p_post AND prior.public_revision::text=p_revision THEN
$new$);
SELECT pg_temp.patch_report_visibility(
  'tnm_private.report_class_post_revision(uuid,uuid,uuid,text,uuid)',
$old$  IF post.learner_id IS DISTINCT FROM owner_id OR post.public_content_revision::text<>p_revision
    THEN RAISE EXCEPTION 'Class Post revision changed' USING ERRCODE='RP009'; END IF;
  SELECT r.result_state INTO result_state FROM tnm_private.class_post_revision_reports r
    WHERE r.class_post_id=p_post AND r.public_revision=post.public_content_revision AND r.actor_id=p_actor;
  IF NOT FOUND THEN
    stamp:=clock_timestamp();
    IF post.status<>'open' OR post.moderation_status<>'approved' OR post.expires_at<=stamp
      OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=owner_id AND u.role='learner' AND u.status='active')
      OR NOT EXISTS (SELECT 1 FROM public.class_listing_prices price WHERE price.class_post_id=p_post
        AND price.currency='VND' AND price.fee_per_session_minor>0)
      THEN RAISE EXCEPTION 'Class Post is not public' USING ERRCODE='RP009'; END IF;
$old$,
$new$  stamp:=clock_timestamp();
  IF post.learner_id IS DISTINCT FROM owner_id OR post.status<>'open' OR post.moderation_status<>'approved' OR post.expires_at<=stamp
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=owner_id AND u.role='learner' AND u.status='active')
    OR NOT EXISTS (SELECT 1 FROM public.class_listing_prices price WHERE price.class_post_id=p_post
      AND price.currency='VND' AND price.fee_per_session_minor>0)
    THEN RAISE EXCEPTION 'Class Post not found' USING ERRCODE='RP004'; END IF;
  IF prior.operation_id IS NOT NULL THEN RAISE EXCEPTION 'Report operation already used' USING ERRCODE='RP009'; END IF;
  IF post.public_content_revision::text<>p_revision
    THEN RAISE EXCEPTION 'Class Post revision changed' USING ERRCODE='RP009'; END IF;
  SELECT r.result_state INTO result_state FROM tnm_private.class_post_revision_reports r
    WHERE r.class_post_id=p_post AND r.public_revision=post.public_content_revision AND r.actor_id=p_actor;
  IF NOT FOUND THEN
$new$);

SELECT pg_temp.patch_report_visibility(
  'tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid)',
$old$  IF FOUND THEN
    IF prior.offering_id<>p_offering OR prior.public_revision::text<>p_revision
      THEN RAISE EXCEPTION 'Offering report operation already used' USING ERRCODE='RP009'; END IF;
$old$,
$new$  IF FOUND AND prior.offering_id=p_offering AND prior.public_revision::text=p_revision THEN
$new$);
SELECT pg_temp.patch_report_visibility(
  'tnm_private.report_offering_revision(uuid,uuid,uuid,uuid,text,uuid)',
$old$  IF listing.public_content_revision::text<>p_revision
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
$old$,
$new$  IF listing.status<>'active' OR NOT EXISTS (
    SELECT 1 FROM public.tutor_profiles t JOIN public.users u ON u.id=t.user_id
    JOIN public.disciplines d ON d.id=listing.discipline_id AND d.is_active
    JOIN public.class_listing_prices p ON p.tutor_offering_id=p_offering AND p.currency='VND' AND p.fee_per_session_minor>0
    WHERE t.id=p_tutor AND u.id=owner_id AND t.moderation_status='approved'
      AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
  ) THEN RAISE EXCEPTION 'Offering not found' USING ERRCODE='RP004'; END IF;
  IF prior.operation_id IS NOT NULL THEN RAISE EXCEPTION 'Offering report operation already used' USING ERRCODE='RP009'; END IF;
  IF listing.public_content_revision::text<>p_revision
    THEN RAISE EXCEPTION 'Offering revision changed' USING ERRCODE='RP009'; END IF;
  SELECT result_state INTO state FROM tnm_private.offering_revision_reports
    WHERE offering_id=p_offering AND public_revision=listing.public_content_revision AND actor_id=p_actor;
  IF NOT FOUND THEN
$new$);

COMMIT;
