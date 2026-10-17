import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url);
const scheduling = readFileSync(new URL('supabase/migrations/20261007181000_database_v3_scheduling.sql', root), 'utf8').replaceAll('\r\n', '\n');
const privacy = readFileSync(new URL('supabase/migrations/20261007180000_database_v3_identity_privacy.sql', root), 'utf8').replaceAll('\r\n', '\n');
function body(source, name) {
  const start = source.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`Missing ${name}`);
  return source.slice(start, source.indexOf('$$;', start) + 3);
}
function replace(source, before, after) {
  if (source.split(before).length !== 2) throw new Error(`Expected exactly one occurrence: ${before}`);
  return source.replace(before, after);
}
let request = body(scheduling, 'validate_request_schedule_source_v3');
request = replace(request, 'tr.class_post_id, tr.commercial_offer_id', 'tr.class_post_id, tr.commercial_offer_id, tr.offering_id');
request = replace(request, "or v_source.status <> 'available'\n       or v_source.starts_at is distinct from new.starts_at\n       or v_source.ends_at is distinct from new.ends_at", `or v_source.status <> 'available'
       or v_source.starts_at is distinct from new.starts_at
       or new.ends_at > v_source.ends_at
       or new.ends_at is distinct from new.starts_at + make_interval(mins => (
         select o.session_minutes from public.tutor_offerings o
         where o.id = v_request.offering_id and o.tutor_id = v_request.tutor_id and o.status = 'active'))`);
let confirmed = body(scheduling, 'validate_confirmed_schedule_slot_v3');
confirmed = replace(confirmed, 'tr.status, tr.commercial_offer_id', 'tr.status, tr.commercial_offer_id, tr.offering_id');
confirmed = replace(confirmed, '  v_actual := extract', `  -- Serialize before reading availability, including callers outside NestJS.
  perform 1 from public.tutor_profiles where id = new.tutor_id for update;
  if not exists (
    select 1 from public.tutor_profiles t join public.users u on u.id=t.user_id
      join public.users l on l.id=new.learner_id
    where t.id=new.tutor_id and t.moderation_status='approved'
      and u.role='tutor' and u.status='active' and u.identity_verification_status='verified'
      and l.role='learner' and l.status='active' and l.identity_verification_status='verified'
  ) then raise exception 'Booking participants are not commercially eligible' using errcode='23514'; end if;
  v_actual := extract`);
confirmed = replace(confirmed, 'or v_tutor_slot.ends_at is distinct from new.ends_at', `or new.ends_at > v_tutor_slot.ends_at
       or new.ends_at is distinct from new.starts_at + make_interval(mins => (
         select o.session_minutes from public.tutor_offerings o
         where o.id=v_request.offering_id and o.tutor_id=new.tutor_id and o.status='active'))`);
confirmed = replace(confirmed, "  else\n    raise exception 'Unknown source_type %', v_request.source_type;", `    if v_request.class_post_id is not null then
      if not exists (select 1 from public.confirmed_schedule_slots c where c.request_id=new.request_id)
        and not public.class_schedule_fits_tutor_availability_v3(v_request.class_post_id,new.tutor_id)
      then raise exception 'Tutor no longer covers the full Learner invitation schedule'; end if;
    elsif not exists (
      select 1 from public.offer_session_slots o join public.tutor_availability_slots a
        on (a.id=o.source_tutor_availability_slot_id or
          (o.source_tutor_availability_slot_id is null and a.starts_at=o.starts_at))
        join public.tutor_offerings f on f.id=v_request.offering_id
      where o.id=v_slot.source_offer_session_slot_id and a.tutor_id=new.tutor_id
        and a.status='available' and a.starts_at=new.starts_at and a.ends_at>=new.ends_at
        and f.status='active' and f.tutor_id=new.tutor_id
        and new.ends_at=new.starts_at+make_interval(mins=>f.session_minutes)
    ) then raise exception 'Tutor invitation source slot is no longer available'; end if;
  else
    raise exception 'Unknown source_type %', v_request.source_type;`);
let reconcile = body(scheduling, 'reconcile_pending_schedule_after_availability_change_v3');
reconcile = replace(reconcile, 'or rss.ends_at is distinct from new.ends_at', 'or rss.ends_at > new.ends_at');
let lesson = body(privacy, 'validate_lesson_request_attributes');
lesson = replace(lesson, 'new.education_level_id is null', '(new.education_level_id is null and cardinality(new.education_level_ids_snapshot)=0)');
lesson = replace(lesson, 'or not exists (\n         select 1\n         from public.request_levels rl', 'or (new.education_level_id is not null and not exists (\n         select 1\n         from public.request_levels rl');
lesson = replace(lesson, 'and rl.education_level_id = new.education_level_id\n       )', 'and rl.education_level_id = new.education_level_id\n       ))');
const sql = `-- D-07: availability intervals are authoritative; lesson contracts remain immutable.
BEGIN;
ALTER TABLE public.tutor_availability_slots DROP CONSTRAINT tutor_availability_session_minutes_v3_ck;
ALTER TABLE public.tutor_availability_slots ALTER COLUMN session_minutes_snapshot DROP NOT NULL;
COMMENT ON COLUMN public.tutor_availability_slots.session_minutes_snapshot IS
 'Deprecated whole-minute metadata; NULL for non-whole or smallint-overflow durations. starts_at/ends_at are authoritative.';
CREATE OR REPLACE FUNCTION public.validate_tutor_availability_duration_v3() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE minutes numeric;
BEGIN
 IF NOT isfinite(new.starts_at) OR NOT isfinite(new.ends_at) OR new.ends_at<=new.starts_at
 THEN RAISE EXCEPTION 'Availability must have finite increasing timestamps' USING ERRCODE='23514'; END IF;
 minutes:=extract(epoch FROM (new.ends_at-new.starts_at))/60;
 new.session_minutes_snapshot:=CASE WHEN minutes=trunc(minutes) AND minutes BETWEEN 1 AND 32767
   THEN minutes::smallint ELSE NULL END;
 RETURN new;
END $$;
ALTER TABLE public.offer_session_slots ADD COLUMN source_tutor_availability_slot_id uuid
 REFERENCES public.tutor_availability_slots(id) ON DELETE RESTRICT;
CREATE INDEX offer_session_slots_availability_idx ON public.offer_session_slots(source_tutor_availability_slot_id)
 WHERE source_tutor_availability_slot_id IS NOT NULL;
ALTER TABLE public.lessons ADD COLUMN education_level_ids_snapshot uuid[] NOT NULL DEFAULT '{}';

${request}

${confirmed}

${reconcile}

${lesson}

-- Existing sources retain their whole original slot FK; no history is backfilled by guessing.
CREATE FUNCTION tnm_private.d07_offer_slot_source() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE offer record; source record;
BEGIN
 IF TG_OP='UPDATE' AND new.source_tutor_availability_slot_id IS DISTINCT FROM old.source_tutor_availability_slot_id
 THEN RAISE EXCEPTION 'Invitation slot source is immutable' USING ERRCODE='23514'; END IF;
 SELECT o.*,t.id AS tutor_id,f.session_minutes INTO offer FROM public.commercial_offers o
   JOIN public.tutor_profiles t ON t.user_id=o.tutor_user_id
   LEFT JOIN public.tutor_offerings f ON f.id=o.offering_id WHERE o.id=new.offer_id;
 IF offer.class_post_id IS NOT NULL THEN
   IF new.source_tutor_availability_slot_id IS NOT NULL OR NOT EXISTS (
     SELECT 1 FROM public.class_post_schedule_slots c WHERE c.class_post_id=offer.class_post_id
       AND c.starts_at=new.starts_at AND c.ends_at=new.ends_at)
   THEN RAISE EXCEPTION 'Learner invitation must preserve class times' USING ERRCODE='23514'; END IF;
 ELSE
   SELECT * INTO source FROM public.tutor_availability_slots WHERE id=new.source_tutor_availability_slot_id;
   IF NOT FOUND OR source.tutor_id IS DISTINCT FROM offer.tutor_id OR source.status<>'available'
     OR new.starts_at IS DISTINCT FROM source.starts_at OR new.ends_at>source.ends_at
     OR new.ends_at IS DISTINCT FROM new.starts_at+make_interval(mins=>offer.session_minutes)
   THEN RAISE EXCEPTION 'Invitation must select a whole available slot long enough for offering' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN new;
END $$;
CREATE TRIGGER d07_offer_slot_source BEFORE INSERT OR UPDATE ON public.offer_session_slots
 FOR EACH ROW EXECUTE FUNCTION tnm_private.d07_offer_slot_source();

GRANT SELECT, INSERT ON public.class_post_education_levels,public.request_levels TO tnm_backend;
CREATE POLICY d07_class_levels_read ON public.class_post_education_levels FOR SELECT TO tnm_backend USING(true);
CREATE POLICY d07_class_levels_insert ON public.class_post_education_levels FOR INSERT TO tnm_backend WITH CHECK(
 EXISTS(SELECT 1 FROM public.class_posts c JOIN public.users u ON u.id=c.learner_id
 WHERE c.id=class_post_id AND c.status='open' AND c.moderation_status='pending'
   AND u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
   AND u.role='learner' AND u.status='active' AND u.identity_verification_status='verified'));
CREATE POLICY d07_request_levels_insert ON public.request_levels FOR INSERT TO tnm_backend WITH CHECK(
 EXISTS(SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
 WHERE r.id=request_id AND r.status='pending'
   AND nullif(current_setting('tnm.actor_user_id',true),'')::uuid IN(r.learner_id,t.user_id)));
CREATE FUNCTION tnm_private.d07_lesson_levels() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE ids uuid[];
BEGIN
 IF TG_OP='UPDATE' THEN
   IF new.education_level_ids_snapshot IS DISTINCT FROM old.education_level_ids_snapshot
     OR new.education_level_id IS DISTINCT FROM old.education_level_id
   THEN RAISE EXCEPTION 'Lesson education snapshot is immutable' USING ERRCODE='23514'; END IF;
   RETURN new;
 END IF;
 SELECT coalesce(array_agg(r.education_level_id ORDER BY r.education_level_id),'{}') INTO ids
 FROM public.request_levels r WHERE r.request_id=new.request_id;
 IF cardinality(new.education_level_ids_snapshot)>0 AND new.education_level_ids_snapshot IS DISTINCT FROM ids
 THEN RAISE EXCEPTION 'Lesson education snapshot differs from request' USING ERRCODE='23514'; END IF;
 new.education_level_ids_snapshot:=ids;
 IF cardinality(ids)>1 AND new.education_level_id IS NOT NULL
 THEN RAISE EXCEPTION 'Multiple request levels have no arbitrary singular level' USING ERRCODE='23514'; END IF;
 IF cardinality(ids)=1 THEN
   IF new.education_level_id IS NOT NULL AND new.education_level_id IS DISTINCT FROM ids[1]
   THEN RAISE EXCEPTION 'Singular lesson level differs from request' USING ERRCODE='23514'; END IF;
   new.education_level_id:=ids[1];
 END IF;
 RETURN new;
END $$;
CREATE TRIGGER d07_lesson_levels BEFORE INSERT OR UPDATE OF education_level_ids_snapshot,education_level_id ON public.lessons
 FOR EACH ROW EXECUTE FUNCTION tnm_private.d07_lesson_levels();
CREATE FUNCTION tnm_private.d07_guard_request_level() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
 target:=CASE WHEN TG_OP='DELETE' THEN old.request_id ELSE new.request_id END;
 IF current_user='tnm_backend' AND NOT EXISTS (
   SELECT 1 FROM public.tutoring_requests r JOIN public.tutor_profiles t ON t.id=r.tutor_id
     JOIN public.users actor ON actor.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid
   WHERE r.id=target AND actor.id IN(r.learner_id,t.user_id) AND actor.status='active'
     AND actor.identity_verification_status='verified'
 ) THEN RAISE EXCEPTION 'Request level ownership required' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.tutoring_requests r WHERE r.id=target AND r.status<>'pending')
   OR EXISTS(SELECT 1 FROM public.lessons l WHERE l.request_id=target)
   OR (TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.tutoring_requests r WHERE r.id=old.request_id AND r.status<>'pending'))
 THEN RAISE EXCEPTION 'Confirmed request education levels are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN old; END IF;
 RETURN new;
END $$;
CREATE TRIGGER d07_request_level_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.request_levels
 FOR EACH ROW EXECUTE FUNCTION tnm_private.d07_guard_request_level();
REVOKE ALL ON FUNCTION public.validate_tutor_availability_duration_v3(),public.validate_request_schedule_source_v3(),
 public.validate_confirmed_schedule_slot_v3(),public.reconcile_pending_schedule_after_availability_change_v3(),
 public.validate_lesson_request_attributes(),tnm_private.d07_offer_slot_source(),tnm_private.d07_lesson_levels(),
 tnm_private.d07_guard_request_level() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
COMMIT;
`;
if (!sql.includes('BEGIN;') || !sql.endsWith('COMMIT;\n')) throw new Error('Migration must be atomic');
writeFileSync(new URL('supabase/migrations/20261013170223_production_api_d07_remediation.sql',root),sql);
console.log('Built additive D-07 migration from exact affected historical function bodies.');
