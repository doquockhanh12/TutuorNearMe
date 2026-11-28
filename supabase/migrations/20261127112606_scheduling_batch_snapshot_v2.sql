BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Keep the previous RPC intact until workers using the previous routing rules are retired.
CREATE FUNCTION tnm_private.scheduling_batch_snapshot_v2(p_batch uuid, p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  batch tnm_private.scheduling_batches;
  result jsonb;
BEGIN
  PERFORM tnm_private.assert_scheduling_lease(p_batch, p_lease);
  SELECT * INTO STRICT batch FROM tnm_private.scheduling_batches WHERE id = p_batch;

  WITH learner_windows AS (
    SELECT r.learner_id, min(s.starts_at) AS starts_at, max(s.ends_at) AS ends_at
    FROM public.request_schedule_slots s JOIN public.tutoring_requests r ON r.id = s.request_id
    JOIN tnm_private.scheduling_candidates c ON c.request_id = r.id
    WHERE c.batch_id = p_batch AND r.tutor_id = batch.tutor_id AND r.status = 'pending'
      AND s.status = 'proposed' AND s.starts_at > clock_timestamp()
    GROUP BY r.learner_id
  ), candidate_window AS (
    SELECT min(starts_at) AS starts_at, max(ends_at) AS ends_at FROM learner_windows
  ), tutor_neighbors AS (
    (SELECT s.id FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
      WHERE s.tutor_id = batch.tutor_id AND s.status = 'confirmed' AND s.ends_at <= w.starts_at
      ORDER BY s.starts_at DESC, s.id DESC LIMIT 1)
    UNION ALL
    (SELECT s.id FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
      WHERE s.tutor_id = batch.tutor_id AND s.status = 'confirmed' AND s.starts_at >= w.ends_at
      ORDER BY s.starts_at, s.id LIMIT 1)
  ), relevant_commitments AS (
    SELECT s.id, s.request_id, s.tutor_id, s.learner_id, s.starts_at, s.ends_at
    FROM public.confirmed_schedule_slots s CROSS JOIN candidate_window w
    WHERE s.status = 'confirmed' AND (
      (s.tutor_id = batch.tutor_id AND s.starts_at < w.ends_at AND s.ends_at > w.starts_at)
      OR s.id IN (SELECT id FROM tutor_neighbors)
      OR EXISTS (SELECT 1 FROM learner_windows lw WHERE lw.learner_id = s.learner_id
        AND s.starts_at < lw.ends_at AND s.ends_at > lw.starts_at)
    )
  )
  SELECT jsonb_build_object(
    'requests', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'learner_id', r.learner_id, 'tutor_id', r.tutor_id, 'source_type', r.source_type, 'status', r.status,
        'class_post_id', r.class_post_id, 'class_application_id', r.class_application_id, 'commercial_offer_id', r.commercial_offer_id,
        'fee_per_session_minor', r.fee_per_session_minor::text, 'currency', r.currency,
        'address_id', CASE WHEN formats.at_home THEN r.address_id END,
        'contractValid', EXISTS (SELECT 1 FROM public.class_listing_prices p
          WHERE (p.class_post_id = r.class_post_id OR (r.class_post_id IS NULL AND p.tutor_offering_id = r.offering_id))
          AND p.fee_per_session_minor = r.fee_per_session_minor AND p.currency = r.currency)
          AND (r.offering_id IS NULL OR EXISTS (SELECT 1 FROM public.tutor_offerings o
            WHERE o.id = r.offering_id AND o.tutor_id = r.tutor_id AND o.status = 'active'))
          AND EXISTS (SELECT 1 FROM public.users l JOIN public.users u ON u.id = t.user_id
            WHERE l.id = r.learner_id AND l.role = 'learner' AND u.role = 'tutor' AND l.status = 'active' AND u.status = 'active'
              AND l.identity_verification_status = 'verified' AND u.identity_verification_status = 'verified' AND t.moderation_status = 'approved'),
        'fundingValid', EXISTS (SELECT 1 FROM tnm_private.request_tuition_reservations f
          WHERE f.request_id = r.id AND f.status = 'reserved' AND f.expires_at > clock_timestamp()) AND tnm_private.request_tuition_valid(r.id),
        'request_formats', formats.items,
        'request_schedule_slots', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.starts_at, s.id), '[]')
          FROM public.request_schedule_slots s WHERE s.request_id = r.id),
        'class_applications', (SELECT jsonb_build_object('platform_fee_bps_snapshot', a.platform_fee_bps_snapshot)
          FROM public.class_applications a WHERE a.id = r.class_application_id),
        'tutor_profiles', jsonb_build_object('user_id', t.user_id, 'base_address_id', NULL::uuid)
      ) ORDER BY r.id)
      FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id = r.tutor_id
      JOIN tnm_private.scheduling_candidates c ON c.request_id = r.id
      CROSS JOIN LATERAL (
        SELECT coalesce(jsonb_agg(jsonb_build_object('format', f.format) ORDER BY f.format), '[]') AS items,
          count(*) = 1 AND bool_and(f.format = 'in_person') AS at_home
        FROM public.request_formats f WHERE f.request_id = r.id
      ) formats
      WHERE c.batch_id = p_batch AND r.tutor_id = batch.tutor_id
    ), '[]'),
    'commitments', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', s.id, 'tutor_id', s.tutor_id, 'learner_id', s.learner_id, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
        'tutoring_requests', jsonb_build_object(
          'address_id', CASE WHEN s.tutor_id = batch.tutor_id AND formats.at_home THEN r.address_id END,
          'request_formats', formats.items,
          'tutor_profiles', jsonb_build_object('base_address_id', NULL::uuid)
        )
      ) ORDER BY s.starts_at, s.id)
      FROM relevant_commitments s JOIN public.tutoring_requests r ON r.id = s.request_id
      CROSS JOIN LATERAL (
        SELECT coalesce(jsonb_agg(jsonb_build_object('format', f.format) ORDER BY f.format), '[]') AS items,
          count(*) = 1 AND bool_and(f.format = 'in_person') AS at_home
        FROM public.request_formats f WHERE f.request_id = r.id
      ) formats
    ), '[]'),
    'feeBps', (SELECT value FROM public.platform_settings WHERE key = 'platform_fee_bps')
  ) INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION tnm_private.scheduling_batch_snapshot_v2(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.scheduling_batch_snapshot_v2(uuid, uuid) TO tnm_backend;

COMMIT;
