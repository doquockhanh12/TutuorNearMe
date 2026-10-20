BEGIN;

CREATE TABLE tnm_private.saved_offerings (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  offering_id uuid NOT NULL REFERENCES public.tutor_offerings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, offering_id)
);
CREATE INDEX saved_offerings_owner_page ON tnm_private.saved_offerings(user_id, created_at DESC, offering_id DESC);
ALTER TABLE tnm_private.saved_offerings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.saved_offerings FROM PUBLIC, anon, authenticated, service_role, tnm_backend;

CREATE FUNCTION tnm_private.offering_bookmarks(
  p_actor uuid, p_action text, p_offering uuid, p_offset integer, p_limit integer,
  p_order text, p_from timestamptz, p_to timestamptz, p_ids uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_actor IS NULL OR current_setting('tnm.actor_user_id', true) IS DISTINCT FROM p_actor::text THEN
    RAISE EXCEPTION 'Unauthorized bookmark actor' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.users WHERE id=p_actor AND role='learner' AND status='active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inactive learner' USING ERRCODE='42501'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('list','save','remove')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 500000
    OR p_order IS NULL OR p_order NOT IN ('asc','desc')
    OR (p_action <> 'list' AND p_offering IS NULL)
    OR (p_from IS NOT NULL AND p_to IS NOT NULL AND (p_from>p_to OR p_to-p_from>interval '366 days'))
    OR (p_ids IS NOT NULL AND (cardinality(p_ids) NOT BETWEEN 1 AND 20 OR array_position(p_ids,NULL) IS NOT NULL))
  THEN RAISE EXCEPTION 'Invalid bookmark query' USING ERRCODE='22023'; END IF;

  IF p_action='remove' THEN
    DELETE FROM tnm_private.saved_offerings WHERE user_id=p_actor AND offering_id=p_offering;
    RETURN '[]'::jsonb;
  END IF;
  IF p_action='save' THEN
    PERFORM 1 FROM public.tutor_offerings o
      JOIN public.tutor_profiles t ON t.id=o.tutor_id JOIN public.users u ON u.id=t.user_id
      JOIN public.disciplines d ON d.id=o.discipline_id
      JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
      WHERE o.id=p_offering AND o.status='active' AND d.is_active AND t.moderation_status='approved'
        AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
      FOR SHARE OF o,t,u;
    IF NOT FOUND THEN RAISE EXCEPTION 'Offering not found' USING ERRCODE='P0404'; END IF;
    INSERT INTO tnm_private.saved_offerings(user_id,offering_id) VALUES(p_actor,p_offering)
      ON CONFLICT(user_id,offering_id) DO NOTHING;
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(page.value ORDER BY page.position),'[]'::jsonb) INTO v_result FROM (
    SELECT jsonb_build_object(
      'offeringId',o.id,'savedAt',b.created_at,'tutorId',t.id,'title',o.title,'description',o.description,
      'discipline',jsonb_build_object('id',d.id,'name',d.name),'displayName',u.display_name,
      'feePerSessionMinor',p.fee_per_session_minor::text,'currency',p.currency,'sessionMinutes',o.session_minutes
    ) AS value, row_number() OVER (
      ORDER BY CASE WHEN p_order='asc' THEN b.created_at END ASC, CASE WHEN p_order='desc' THEN b.created_at END DESC,
        CASE WHEN p_order='asc' THEN b.offering_id END ASC, CASE WHEN p_order='desc' THEN b.offering_id END DESC
    ) AS position
    FROM tnm_private.saved_offerings b JOIN public.tutor_offerings o ON o.id=b.offering_id
      JOIN public.tutor_profiles t ON t.id=o.tutor_id JOIN public.users u ON u.id=t.user_id
      JOIN public.disciplines d ON d.id=o.discipline_id
      JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id
    WHERE b.user_id=p_actor AND o.status='active' AND d.is_active AND t.moderation_status='approved'
      AND u.role='tutor' AND u.status='active' AND u.identity_verification_status='verified'
      AND (p_ids IS NULL OR o.id=ANY(p_ids)) AND (p_from IS NULL OR b.created_at>=p_from) AND (p_to IS NULL OR b.created_at<=p_to)
    ORDER BY CASE WHEN p_order='asc' THEN b.created_at END ASC, CASE WHEN p_order='desc' THEN b.created_at END DESC,
      CASE WHEN p_order='asc' THEN b.offering_id END ASC, CASE WHEN p_order='desc' THEN b.offering_id END DESC
    LIMIT p_limit OFFSET p_offset
  ) page;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION tnm_private.offering_bookmarks(uuid,text,uuid,integer,integer,text,timestamptz,timestamptz,uuid[])
  FROM PUBLIC,anon,authenticated,service_role,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.offering_bookmarks(uuid,text,uuid,integer,integer,text,timestamptz,timestamptz,uuid[])
  TO tnm_backend;

COMMIT;
