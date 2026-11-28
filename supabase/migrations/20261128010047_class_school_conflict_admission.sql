CREATE FUNCTION tnm_private.new_class_school_conflict(p_learner uuid,p_tutor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tutor_profiles t
    JOIN tnm_private.tutor_occupations o ON o.tutor_id=t.id AND o.kind='school_teacher'
    CROSS JOIN LATERAL tnm_private.learner_student_declaration_for_admission(p_learner) s
    WHERE t.user_id=p_tutor AND s.attendance='enrolled' AND s.canonical_school_id IS NOT NULL
      AND (
        tnm_private.school_catalog_resolve(o.school_id)=s.canonical_school_id
        OR EXISTS (
          SELECT 1 FROM tnm_private.tutor_school_workplace_declarations w
          WHERE w.tutor_id=t.id AND w.ended_at IS NULL
            AND tnm_private.school_catalog_resolve(w.school_id)=s.canonical_school_id
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION tnm_private.assert_new_class_identity(p_learner uuid,p_tutor uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE failure text;
BEGIN
  failure:=tnm_private.new_class_identity_failure(p_learner,p_tutor);
  IF failure IS NOT NULL THEN
    RAISE EXCEPTION 'Class identity eligibility requirements were not met' USING ERRCODE=failure;
  END IF;

  -- The caller already holds the two participant rows. Serialize catalogue
  -- changes so an archive/merge cannot race the admission or BIND decision.
  LOCK TABLE tnm_private.school_catalog IN SHARE MODE;
  IF tnm_private.new_class_school_conflict(p_learner,p_tutor) THEN
    RAISE EXCEPTION 'School conflict policy prevents this class' USING ERRCODE='TE005';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION tnm_private.scheduling_batch_snapshot_v4(p_batch uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE snapshot jsonb;
BEGIN
  snapshot:=tnm_private.scheduling_batch_snapshot_v3(p_batch,p_lease);
  RETURN jsonb_set(snapshot - 'feeBps','{requests}',coalesce((
    SELECT jsonb_agg(r.data || jsonb_build_object(
      'platformFeeBps',f.platform_fee_bps,
      'contractValid',coalesce((r.data->>'contractValid')::boolean,false)
        AND NOT tnm_private.class_restriction_active((r.data->>'learner_id')::uuid,false)
        AND NOT tnm_private.new_class_school_conflict((r.data->>'learner_id')::uuid,
          (r.data->'tutor_profiles'->>'user_id')::uuid)
    ) ORDER BY r.ordinal)
    FROM jsonb_array_elements(snapshot->'requests') WITH ORDINALITY AS r(data,ordinal)
    LEFT JOIN tnm_private.class_fee_snapshots f ON f.request_id=(r.data->>'id')::uuid
  ),'[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION tnm_private.new_class_school_conflict(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
