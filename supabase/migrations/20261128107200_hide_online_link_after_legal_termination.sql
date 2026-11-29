BEGIN;
SET LOCAL lock_timeout='5s';

CREATE FUNCTION tnm_private.lesson_join_allowed(p_actor uuid,p_lesson uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.lessons l
    JOIN public.users actor ON actor.id=p_actor AND actor.role='learner' AND actor.status='active'
    WHERE l.id=p_lesson AND l.learner_id=p_actor AND l.format='online'
      AND p_actor::text=current_setting('tnm.actor_user_id',true)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_terminations k
        WHERE k.request_id=l.request_id AND k.legal_decision_id IS NOT NULL)
  );
$$;
REVOKE ALL ON FUNCTION tnm_private.lesson_join_allowed(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.lesson_join_allowed(uuid,uuid) TO tnm_backend;

COMMIT;
