BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE tnm_private.offering_schedule_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 offering_id uuid NOT NULL REFERENCES public.tutor_offerings(id),
 weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),
 starts_local time NOT NULL,
 timezone text NOT NULL CHECK(length(timezone) BETWEEN 1 AND 100),
 revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 retired_at timestamptz,
 CHECK(extract(second FROM starts_local)=0)
);
CREATE UNIQUE INDEX offering_proposals_current ON tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local) WHERE retired_at IS NULL;
ALTER TABLE tnm_private.offering_schedule_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.offering_schedule_proposals FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.set_offering_schedule(p_offering uuid,p_schedule jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a uuid:=nullif(current_setting('tnm.actor_user_id',true),'')::uuid; o record; s jsonb; z text; rev integer;
BEGIN
 SELECT x.*,u.id AS owner_id,u.status AS account_status INTO o FROM public.tutor_offerings x
 JOIN public.tutor_profiles t ON t.id=x.tutor_id JOIN public.users u ON u.id=t.user_id AND u.role='tutor'
 WHERE x.id=p_offering FOR UPDATE OF x;
 IF o.id IS NULL OR a IS DISTINCT FROM o.owner_id OR o.account_status<>'active' THEN RAISE EXCEPTION 'Offering not found' USING ERRCODE='TF003'; END IF;
 IF o.status<>'draft' THEN RAISE EXCEPTION 'Only draft proposals may change' USING ERRCODE='TF004'; END IF;
 z:=p_schedule->>'timezone';
 IF z IS NULL OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=z)
 OR jsonb_typeof(p_schedule->'slots') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid weekly schedule' USING ERRCODE='TF001'; END IF;
 IF jsonb_array_length(p_schedule->'slots') NOT BETWEEN 1 AND 21 OR o.session_minutes IS NULL THEN RAISE EXCEPTION 'Invalid weekly schedule size' USING ERRCODE='TF001'; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(p_schedule->'slots') LOOP
  IF jsonb_typeof(s->'weekday') IS DISTINCT FROM 'number' OR (s->>'weekday') !~ '^[1-7]$'
   OR COALESCE(s->>'startsAt','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   THEN RAISE EXCEPTION 'Invalid weekly slot' USING ERRCODE='TF001'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_schedule->'slots') a CROSS JOIN jsonb_array_elements(p_schedule->'slots') b
  WHERE a.value<>b.value AND (a.value->>'weekday')=(b.value->>'weekday')
   AND abs(extract(epoch FROM ((a.value->>'startsAt')::time-(b.value->>'startsAt')::time)))<o.session_minutes*60)
 OR (SELECT count(*) FROM jsonb_array_elements(p_schedule->'slots'))<>(SELECT count(DISTINCT value) FROM jsonb_array_elements(p_schedule->'slots'))
 THEN RAISE EXCEPTION 'Duplicate or overlapping proposal in offering' USING ERRCODE='TF001'; END IF;
 SELECT COALESCE(max(revision),0)+1 INTO rev FROM tnm_private.offering_schedule_proposals WHERE offering_id=p_offering;
 UPDATE tnm_private.offering_schedule_proposals SET retired_at=clock_timestamp() WHERE offering_id=p_offering AND retired_at IS NULL;
 INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
 SELECT p_offering,(value->>'weekday')::smallint,(value->>'startsAt')::time,z,rev FROM jsonb_array_elements(p_schedule->'slots');
 INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 VALUES(a,'offering.schedule.updated','tutor_offerings',p_offering,jsonb_build_object('revision',rev,'weeklySlotCount',jsonb_array_length(p_schedule->'slots')));
END $$;

CREATE FUNCTION tnm_private.offering_schedule_public(p_offering uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(s.id)>0 THEN jsonb_build_object('timezone',min(s.timezone),'weeklySlots',
 jsonb_agg(jsonb_build_object('id',s.id,'weekday',s.weekday,'startsAt',to_char(s.starts_local,'HH24:MI'),'sessionMinutes',o.session_minutes) ORDER BY s.weekday,s.starts_local,s.id)) ELSE NULL END
 FROM public.tutor_offerings o JOIN public.tutor_profiles t ON t.id=o.tutor_id JOIN public.users u ON u.id=t.user_id
 LEFT JOIN tnm_private.offering_schedule_proposals s ON s.offering_id=o.id AND s.retired_at IS NULL
 WHERE o.id=p_offering AND ((u.id=nullif(current_setting('tnm.actor_user_id',true),'')::uuid AND u.status='active')
 OR (o.status='active' AND t.moderation_status='approved' AND u.status='active' AND u.identity_verification_status='verified'))
 GROUP BY o.id,o.session_minutes
$$;
REVOKE ALL ON FUNCTION tnm_private.set_offering_schedule(uuid,jsonb),tnm_private.offering_schedule_public(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.set_offering_schedule(uuid,jsonb),tnm_private.offering_schedule_public(uuid) TO tnm_backend;
COMMIT;
