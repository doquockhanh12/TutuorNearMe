BEGIN;

GRANT INSERT (offering_id, skill_level_id), DELETE ON public.tutor_offering_skill_levels TO tnm_backend;
CREATE POLICY offering_skill_links_create ON public.tutor_offering_skill_levels
  FOR INSERT TO tnm_backend WITH CHECK (
    EXISTS (SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
      JOIN public.users u ON u.id=t.user_id
      WHERE o.id=offering_id AND o.status='draft' AND u.role='tutor' AND u.status='active'
        AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
    AND EXISTS (SELECT 1 FROM public.skill_levels s WHERE s.id=skill_level_id AND s.is_active)
  );
CREATE POLICY offering_skill_links_delete ON public.tutor_offering_skill_levels
  FOR DELETE TO tnm_backend USING (
    EXISTS (SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
      JOIN public.users u ON u.id=t.user_id
      WHERE o.id=offering_id AND o.status='draft' AND u.role='tutor' AND u.status='active'
        AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
  );

GRANT SELECT (request_id, skill_level_id), INSERT (request_id, skill_level_id)
  ON public.request_skill_levels TO tnm_backend;
CREATE POLICY request_skill_links_read ON public.request_skill_levels
  FOR SELECT TO tnm_backend USING (
    EXISTS (SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
      WHERE r.id=request_id AND nullif(current_setting('tnm.actor_user_id',true),'')::uuid IN (r.learner_id,t.user_id))
  );
CREATE POLICY request_skill_links_create ON public.request_skill_levels
  FOR INSERT TO tnm_backend WITH CHECK (
    EXISTS (SELECT 1 FROM public.tutoring_requests r WHERE r.id=request_id AND r.status='pending'
      AND r.learner_id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid)
    AND EXISTS (SELECT 1 FROM public.skill_levels s WHERE s.id=skill_level_id AND s.is_active)
  );

COMMIT;
