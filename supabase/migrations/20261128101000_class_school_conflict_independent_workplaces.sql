BEGIN;

CREATE OR REPLACE FUNCTION tnm_private.new_class_school_conflict(p_learner uuid,p_tutor uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tutor_profiles t
    CROSS JOIN LATERAL tnm_private.learner_student_declaration_for_admission(p_learner) s
    JOIN tnm_private.school_catalog school ON school.id=s.canonical_school_id AND school.status='active'
    WHERE t.user_id=p_tutor AND s.attendance='enrolled'
      AND (
        EXISTS (
          SELECT 1 FROM tnm_private.tutor_occupations o
          WHERE o.tutor_id=t.id AND o.kind='school_teacher'
            AND tnm_private.school_catalog_resolve(o.school_id)=school.id
        )
        OR EXISTS (
          SELECT 1 FROM tnm_private.tutor_school_workplace_declarations w
          WHERE w.tutor_id=t.id AND w.ended_at IS NULL
            AND tnm_private.school_catalog_resolve(w.school_id)=school.id
        )
      )
  );
$$;

COMMIT;
