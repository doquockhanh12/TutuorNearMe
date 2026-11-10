BEGIN;
SET LOCAL lock_timeout='5s';
-- Online lessons may have no physical site. In-person lessons must carry
-- their authoritative location snapshot before attendance can be admitted.
ALTER TABLE public.lessons ADD CONSTRAINT lessons_in_person_location_required
 CHECK(format<>'in_person' OR (latitude IS NOT NULL AND longitude IS NOT NULL)) NOT VALID;
ALTER TABLE public.lessons VALIDATE CONSTRAINT lessons_in_person_location_required;
COMMIT;
