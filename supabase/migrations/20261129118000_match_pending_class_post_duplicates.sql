BEGIN;
SET LOCAL lock_timeout='5s';

DO $patch$
DECLARE
  definition text:=replace(pg_get_functiondef('tnm_private.screen_class_post_publication(uuid,uuid,boolean)'::regprocedure),chr(13),'');
  anchor constant text:=$old$c.status='open' AND c.moderation_status='approved'$old$;
BEGIN
  IF length(definition)-length(replace(definition,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'Unexpected Class Post duplicate detection gate';
  END IF;
  EXECUTE replace(definition,anchor,$new$c.status='open' AND c.moderation_status IN ('pending','approved')$new$);
END $patch$;

COMMIT;
