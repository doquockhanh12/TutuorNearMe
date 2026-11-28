BEGIN;

GRANT SELECT (offering_id, skill_level_id) ON public.tutor_offering_skill_levels TO tnm_backend;

CREATE POLICY tnm_backend_offering_skill_links_read ON public.tutor_offering_skill_levels
  FOR SELECT TO tnm_backend USING (
    EXISTS (
      SELECT 1 FROM public.tutor_offerings offering
      JOIN public.tutor_profiles tutor ON tutor.id = offering.tutor_id
      JOIN public.users account ON account.id = tutor.user_id
      WHERE offering.id = tutor_offering_skill_levels.offering_id AND (
        (offering.status = 'active' AND tutor.moderation_status = 'approved' AND account.role = 'tutor'
          AND account.status = 'active' AND account.identity_verification_status = 'verified'
          AND EXISTS (SELECT 1 FROM public.disciplines discipline WHERE discipline.id = offering.discipline_id AND discipline.is_active)
          AND EXISTS (SELECT 1 FROM public.class_listing_prices price WHERE price.tutor_offering_id = offering.id))
        OR (account.id = nullif(current_setting('tnm.actor_user_id', true), '')::uuid
          AND account.role = 'tutor' AND account.status = 'active')
      )
    )
  );

COMMIT;
