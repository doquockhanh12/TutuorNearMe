BEGIN;

GRANT SELECT (class_post_id, skill_level_id), INSERT (class_post_id, skill_level_id)
  ON public.class_post_skill_levels TO tnm_backend;

CREATE POLICY class_post_skill_levels_backend_read ON public.class_post_skill_levels
  FOR SELECT TO tnm_backend USING (
    EXISTS (
      SELECT 1 FROM public.class_posts c
      WHERE c.id = class_post_id
        AND (c.learner_id = nullif(current_setting('tnm.actor_user_id', true), '')::uuid
          OR (c.status = 'open' AND c.moderation_status = 'approved'))
    )
  );

CREATE POLICY class_post_skill_levels_backend_insert ON public.class_post_skill_levels
  FOR INSERT TO tnm_backend WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.class_posts c JOIN public.users u ON u.id = c.learner_id
      WHERE c.id = class_post_id AND c.status = 'open' AND c.moderation_status = 'pending'
        AND u.id = nullif(current_setting('tnm.actor_user_id', true), '')::uuid
        AND u.role = 'learner' AND u.status = 'active' AND u.identity_verification_status = 'verified'
    )
  );

COMMIT;
