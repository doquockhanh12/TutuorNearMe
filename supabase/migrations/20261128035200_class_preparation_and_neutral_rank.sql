BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  definition text := replace(pg_get_functiondef('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)'::regprocedure),chr(13),'');
  original text := $old$   EXISTS(SELECT 1 FROM public.lesson_materials WHERE lesson_id=l.id AND uploaded_by=v_tutor AND length(storage_key)>0 AND size_bytes>0) AS material,
   EXISTS(SELECT 1 FROM public.lesson_learning_records WHERE lesson_id=l.id AND length(btrim(homework_instructions))>0) AS homework,$old$;
  replacement text := $new$   EXISTS(SELECT 1 FROM tnm_private.lesson_material_uploads m WHERE m.lesson_id=l.id AND m.uploaded_by=v_tutor
     AND m.kind='lesson_material' AND m.ready_at<m.deadline_at) AS material,
   EXISTS(SELECT 1 FROM tnm_private.lesson_material_uploads m WHERE m.lesson_id=l.id AND m.uploaded_by=v_tutor
     AND m.kind='homework' AND m.ready_at<m.deadline_at) AS homework,$new$;
BEGIN
  IF (length(definition)-length(replace(definition,original,'')))/length(original)<>1 THEN
    RAISE EXCEPTION 'Unexpected class preparation assessment contract';
  END IF;
  definition := replace(definition,original,replacement);
  original := '''allCoursesRequireAllBadges'',true';
  replacement := '''allCoursesRequireAllBadges'',true,''permitsNeutralFriendlyRating'',true';
  IF (length(definition)-length(replace(definition,original,'')))/length(original)<>1 THEN
    RAISE EXCEPTION 'Unexpected class rank rules contract';
  END IF;
  EXECUTE replace(definition,original,replacement);

  definition := replace(pg_get_functiondef('tnm_private.tutor_rank_projection(uuid,uuid,boolean)'::regprocedure),chr(13),'');
  original := 'e.friendly_badge AND e.orderly_badge AND e.dedicated_badge AS qualified';
  replacement := '(e.friendly_badge OR e.average_rating IS NULL) AND e.orderly_badge AND e.dedicated_badge AS qualified';
  IF (length(definition)-length(replace(definition,original,'')))/length(original)<>1 THEN
    RAISE EXCEPTION 'Unexpected neutral class rating contract';
  END IF;
  EXECUTE replace(definition,original,replacement);
END $migration$;

COMMIT;
