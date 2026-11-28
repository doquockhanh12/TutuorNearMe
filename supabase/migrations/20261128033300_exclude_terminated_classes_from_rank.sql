BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.tutor_rank_request_included(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.id=p_request AND r.status='accepted')
    AND EXISTS (SELECT 1 FROM public.lessons l WHERE l.request_id=p_request AND l.status<>'cancelled')
    AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k
      WHERE k.request_id=p_request AND k.effective_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION tnm_private.tutor_rank_request_included(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

-- Use the same eligible set for T0 and every period. Prior snapshots and
-- mismatched historical awards still pass through the existing reconciliation guard.
DO $migration$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.tutor_rank_projection(uuid,uuid,boolean)'::regprocedure),chr(13),'');
  patch text[];
BEGIN
  FOREACH patch SLICE 1 IN ARRAY ARRAY[
    ARRAY[$source$v_now timestamp; v_zone text;$source$,
          $new$v_now timestamp; v_zone text; v_anchor_at timestamptz; v_as_of timestamptz;$new$],
    ARRAY[$source$ SELECT tnm_private.tutor_rank_course_timezone(l.request_id) INTO v_zone
 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
 AND EXISTS(SELECT 1 FROM public.lessons taught WHERE taught.request_id=l.request_id AND taught.status='completed')
 ORDER BY l.starts_at,l.request_id,l.id LIMIT 1;
 v_now:=clock_timestamp() AT TIME ZONE COALESCE(v_zone,'UTC');
 SELECT l.starts_at AT TIME ZONE COALESCE(v_zone,'UTC') INTO v_anchor
 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
 AND EXISTS(SELECT 1 FROM public.lessons taught WHERE taught.request_id=l.request_id AND taught.status='completed')
 ORDER BY l.starts_at,l.request_id,l.id LIMIT 1;$source$,
          $new$ v_as_of:=clock_timestamp();
 SELECT l.starts_at,tnm_private.tutor_rank_course_timezone(l.request_id) INTO v_anchor_at,v_zone
 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
   AND l.starts_at<=v_as_of AND tnm_private.tutor_rank_request_included(l.request_id)
 ORDER BY l.starts_at,l.request_id,l.id LIMIT 1;
 v_now:=v_as_of AT TIME ZONE v_zone;
 v_anchor:=v_anchor_at AT TIME ZONE v_zone;$new$],
    ARRAY[$source$   SELECT DISTINCT l.request_id
   FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor$source$,
          $new$   SELECT DISTINCT l.request_id
   FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
     AND tnm_private.tutor_rank_request_included(l.request_id)$new$],
    ARRAY[$source$'first_taught_course_required'$source$,
          $new$CASE WHEN v_anchor_at IS NULL THEN 'first_started_course_required' ELSE 'committed_course_timezone_required' END$new$]
  ] LOOP
    IF (length(definition)-length(replace(definition,patch[1],'')))/length(patch[1])<>1 THEN
      RAISE EXCEPTION 'Unexpected tutor rank contract: %',left(patch[1],100);
    END IF;
    definition:=replace(definition,patch[1],patch[2]);
  END LOOP;
  EXECUTE definition;
END $migration$;

COMMIT;
