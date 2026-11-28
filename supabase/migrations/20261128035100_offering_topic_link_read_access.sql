BEGIN;

GRANT SELECT (id, name, is_active) ON public.discipline_topics TO tnm_backend;
CREATE POLICY discipline_topics_active_read ON public.discipline_topics
  FOR SELECT TO tnm_backend USING (is_active);

GRANT SELECT (offering_id, topic_id) ON public.tutor_offering_topics TO tnm_backend;
CREATE POLICY offering_topic_links_visible_read ON public.tutor_offering_topics
  FOR SELECT TO tnm_backend USING (
    EXISTS (
      SELECT 1 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id
      JOIN public.users u ON u.id=t.user_id
      WHERE o.id=offering_id AND o.status='active' AND t.moderation_status='approved'
        AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
        AND EXISTS (SELECT 1 FROM public.disciplines d WHERE d.id=o.discipline_id AND d.is_active)
        AND EXISTS (SELECT 1 FROM public.class_listing_prices p WHERE p.tutor_offering_id=o.id)
    )
  );

COMMIT;
