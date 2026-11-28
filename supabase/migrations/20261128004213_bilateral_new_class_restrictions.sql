BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION tnm_private.class_restriction_active(p_account uuid, p_for_post boolean)
RETURNS boolean LANGUAGE sql SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.account_restrictions ar
    WHERE ar.user_id = p_account AND ar.lifted_at IS NULL
      AND ar.starts_at <= clock_timestamp()
      AND (ar.ends_at IS NULL OR ar.ends_at > clock_timestamp())
      AND ar.restriction_type IN (
        'full_suspension', 'appeal_only',
        CASE WHEN p_for_post THEN 'cannot_post_classes' ELSE 'cannot_accept_classes' END
      )
  );
$$;

CREATE OR REPLACE FUNCTION tnm_private.tutor_new_class_allowed(p_tutor uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT NOT tnm_private.class_restriction_active(p_tutor, false) AND NOT EXISTS (
    SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id = l.tutor_id
    JOIN LATERAL (
      SELECT d.decision FROM tnm_private.lesson_no_show_decisions d
      WHERE d.lesson_id = l.id ORDER BY d.revision DESC LIMIT 1
    ) d ON d.decision = 'verified'
    WHERE t.user_id = p_tutor
    GROUP BY l.request_id HAVING count(*) >= 5
  );
$$;

-- Insertion gates cover new commitments and leave actions on existing classes available.
CREATE OR REPLACE FUNCTION tnm_private.guard_tutor_new_obligation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tutor_user uuid;
  learner_user uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'class_posts' THEN learner_user := NEW.learner_id;
    WHEN 'commercial_offers' THEN
      tutor_user := NEW.tutor_user_id;
      learner_user := NEW.learner_user_id;
    WHEN 'request_tuition_reservations' THEN
      tutor_user := NEW.tutor_user_id;
      learner_user := NEW.learner_id;
    WHEN 'class_applications' THEN
      SELECT tp.user_id INTO STRICT tutor_user FROM public.tutor_profiles tp WHERE tp.id = NEW.tutor_id;
      SELECT cp.learner_id INTO STRICT learner_user FROM public.class_posts cp WHERE cp.id = NEW.class_post_id;
    ELSE
      SELECT tp.user_id INTO STRICT tutor_user FROM public.tutor_profiles tp WHERE tp.id = NEW.tutor_id;
      learner_user := NEW.learner_id;
  END CASE;

  PERFORM 1 FROM public.users u WHERE u.id IN (tutor_user, learner_user) ORDER BY u.id FOR UPDATE;
  IF tutor_user IS NOT NULL THEN
    PERFORM tnm_private.assert_new_class_identity(learner_user,tutor_user);
  END IF;
  IF tutor_user IS NOT NULL AND NOT tnm_private.tutor_new_class_allowed(tutor_user) THEN
    RAISE EXCEPTION 'Tutor cannot take new teaching obligations' USING ERRCODE = 'TE001';
  END IF;
  IF tnm_private.class_restriction_active(learner_user, TG_TABLE_NAME = 'class_posts') THEN
    RAISE EXCEPTION 'Learner cannot take this class obligation' USING ERRCODE = 'TE004';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER aa_learner_new_obligation BEFORE INSERT ON public.class_posts
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();
CREATE TRIGGER aa_class_new_obligation BEFORE INSERT ON tnm_private.request_tuition_reservations
  FOR EACH ROW EXECUTE FUNCTION tnm_private.guard_tutor_new_obligation();

CREATE FUNCTION tnm_private.lock_class_restriction_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public.users u
  WHERE u.id IN (NEW.user_id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.user_id END)
  ORDER BY u.id FOR UPDATE;
  RETURN NEW;
END $$;

CREATE TRIGGER aa_lock_class_restriction_account
  BEFORE INSERT OR UPDATE OF user_id, restriction_type, starts_at, ends_at, lifted_at ON public.account_restrictions
  FOR EACH ROW EXECUTE FUNCTION tnm_private.lock_class_restriction_account();

CREATE OR REPLACE FUNCTION tnm_private.scheduling_batch_snapshot_v4(p_batch uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE snapshot jsonb;
BEGIN
  snapshot := tnm_private.scheduling_batch_snapshot_v3(p_batch, p_lease);
  RETURN jsonb_set(snapshot - 'feeBps', '{requests}', coalesce((
    SELECT jsonb_agg(r.data || jsonb_build_object(
      'platformFeeBps', f.platform_fee_bps,
      'contractValid', COALESCE((r.data->>'contractValid')::boolean, false)
        AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid, false)
    ) ORDER BY r.ordinal)
    FROM jsonb_array_elements(snapshot->'requests') WITH ORDINALITY AS r(data,ordinal)
    LEFT JOIN tnm_private.class_fee_snapshots f ON f.request_id = (r.data->>'id')::uuid
  ), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION tnm_private.class_restriction_active(uuid,boolean),
  tnm_private.guard_tutor_new_obligation(), tnm_private.lock_class_restriction_account()
  FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin, tnm_backend;

COMMIT;
