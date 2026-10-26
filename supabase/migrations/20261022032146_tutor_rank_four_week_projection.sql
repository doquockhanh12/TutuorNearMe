BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

ALTER TABLE tnm_private.tutor_rank_history DROP CONSTRAINT tutor_rank_history_event_type_check;
ALTER TABLE tnm_private.tutor_rank_history ADD CONSTRAINT tutor_rank_history_event_type_check
 CHECK(event_type IN ('promoted','demoted','requalified','qualified_period','streak_reset','failed_period'));
ALTER TABLE tnm_private.tutor_rank_history ADD COLUMN period_snapshot jsonb NOT NULL DEFAULT '{}';

-- The proposal version at contract creation supplies the preserved course calendar.
CREATE FUNCTION tnm_private.tutor_rank_course_timezone(p_request uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH contract AS (
  SELECT r.*,CASE WHEN r.source_type='chat_offer' THEN o.created_at ELSE r.created_at END AS reference_at
  FROM public.tutoring_requests r LEFT JOIN public.commercial_offers o ON o.id=r.commercial_offer_id WHERE r.id=p_request
 ), proposals AS (
  SELECT s.timezone,s.weekday,s.starts_local FROM contract r JOIN tnm_private.class_post_schedule_proposals s
   ON s.class_post_id=r.class_post_id AND s.created_at<=r.reference_at AND (s.retired_at IS NULL OR s.retired_at>r.reference_at)
  UNION ALL
  SELECT s.timezone,s.weekday,s.starts_local FROM contract r JOIN tnm_private.offering_schedule_proposals s
   ON r.class_post_id IS NULL AND s.offering_id=r.offering_id AND s.created_at<=r.reference_at
   AND (s.retired_at IS NULL OR s.retired_at>r.reference_at)
 ), calendar AS (
  SELECT CASE WHEN count(DISTINCT timezone)=1 AND bool_and(EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=p.timezone))
   THEN min(timezone) END AS zone FROM proposals p
 )
 SELECT zone FROM calendar c WHERE zone IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.lessons l WHERE l.request_id=p_request AND NOT EXISTS(
   SELECT 1 FROM proposals p WHERE p.timezone=c.zone
   AND extract(isodow FROM l.starts_at AT TIME ZONE c.zone)=p.weekday
   AND (l.starts_at AT TIME ZONE c.zone)::time=p.starts_local))
$$;
REVOKE ALL ON FUNCTION tnm_private.tutor_rank_course_timezone(uuid) FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.tutor_rank_projection(p_actor uuid,p_request uuid,p_persist boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_tutor uuid; v_locked_tutor uuid; v_anchor timestamp; v_now timestamp; v_zone text;
 v_period record; v_existing tnm_private.tutor_rank_history%ROWTYPE;
 v_tier integer:=0; v_progress integer:=0; v_qualified integer:=0; v_teaching integer:=0;
 v_previous_tier integer; v_event text; v_key text; v_snapshot jsonb; v_events jsonb:='[]';
 v_periods jsonb:='[]'; v_history jsonb; v_reconcile boolean:=false; v_blocked boolean:=false;
 v_status text; v_reason text; v_ranks text[]:=ARRAY['standard','elite','inspiring','tutor_of_the_year'];
 v_persisted_rank text:='standard'; v_persisted_progress integer:=0; v_next_review timestamp; v_awarded_at timestamptz;
BEGIN
 IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND role IN ('tutor','admin')) THEN
  RAISE EXCEPTION 'Active tutor or administrator required' USING ERRCODE='TF002'; END IF;
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.request_id=p_request LIMIT 1;
 IF v_tutor IS NULL OR (v_tutor<>p_actor AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND role='admin')) THEN
  RAISE EXCEPTION 'Class not found' USING ERRCODE='TF003'; END IF;
 IF p_persist AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active') THEN
  RAISE EXCEPTION 'Administrator required' USING ERRCODE='TF002'; END IF;
 v_locked_tutor:=v_tutor;
 PERFORM 1 FROM public.users WHERE id IN(p_actor,v_tutor) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.tutoring_requests WHERE id=p_request FOR UPDATE;
 SELECT t.user_id INTO v_tutor FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE l.request_id=p_request LIMIT 1;
 IF v_tutor IS DISTINCT FROM v_locked_tutor THEN RAISE EXCEPTION 'Class participant changed' USING ERRCODE='TF004'; END IF;
 IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND status='active' AND (role='admin' OR (role='tutor' AND id=v_tutor AND NOT p_persist))) THEN
  RAISE EXCEPTION 'Active authorized actor required' USING ERRCODE='TF002'; END IF;

 SELECT tnm_private.tutor_rank_course_timezone(l.request_id) INTO v_zone
 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
 AND EXISTS(SELECT 1 FROM public.lessons taught WHERE taught.request_id=l.request_id AND taught.status='completed')
 ORDER BY l.starts_at,l.request_id,l.id LIMIT 1;
 v_now:=clock_timestamp() AT TIME ZONE COALESCE(v_zone,'UTC');
 SELECT l.starts_at AT TIME ZONE COALESCE(v_zone,'UTC') INTO v_anchor
 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
 AND EXISTS(SELECT 1 FROM public.lessons taught WHERE taught.request_id=l.request_id AND taught.status='completed')
 ORDER BY l.starts_at,l.request_id,l.id LIMIT 1;
 IF EXISTS(SELECT 1 FROM tnm_private.tutor_rank_history WHERE tutor_user_id=v_tutor AND period_snapshot='{}') THEN
  v_reconcile:=true; END IF;

 FOR v_period IN
  WITH requests AS MATERIALIZED (
   SELECT DISTINCT l.request_id
   FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id WHERE t.user_id=v_tutor
  ), calendars AS MATERIALIZED (
   SELECT r.request_id,tnm_private.tutor_rank_course_timezone(r.request_id) AS zone FROM requests r
  ), official AS (
   SELECT l.*,c.zone,l.starts_at AT TIME ZONE COALESCE(c.zone,'UTC') AS local_start,
    l.ends_at-l.starts_at AS duration
   FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN calendars c ON c.request_id=l.request_id WHERE t.user_id=v_tutor
  ), weekly AS (
   SELECT request_id,extract(isodow FROM local_start) AS weekday,local_start::time AS local_time,
    count(*)=4 AND count(DISTINCT local_start)=4 AND max(local_start)-min(local_start)=interval '21 days'
    AND count(DISTINCT duration)=1 AND min(duration)>interval '0 seconds' AS valid
   FROM official GROUP BY request_id,extract(isodow FROM local_start),local_start::time
  ), courses AS (
   SELECT o.request_id,min(o.local_start) AS first_local,min(o.zone) AS zone,
    bool_and(o.status IN ('completed','cancelled')) AS terminal,
    count(*)::integer AS total_lessons,
    v_zone IS NOT NULL AND min(o.zone) IS NOT NULL AND max(o.local_start)<min(o.local_start)+interval '28 days'
      AND (SELECT bool_and(w.valid) FROM weekly w WHERE w.request_id=o.request_id)
      AND count(*)=(SELECT count(*) FROM public.request_schedule_slots s WHERE s.request_id=o.request_id)
      AND bool_and(EXISTS(SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id=o.request_id
       AND s.starts_at=o.starts_at AND s.ends_at=o.ends_at))
      AND NOT EXISTS(SELECT 1 FROM public.request_schedule_slots s WHERE s.request_id=o.request_id
       AND NOT EXISTS(SELECT 1 FROM official expected WHERE expected.request_id=o.request_id
        AND expected.starts_at=s.starts_at AND expected.ends_at=s.ends_at)) AS full_contract,
    jsonb_agg(jsonb_build_object('id',o.id,'startsAt',o.starts_at,'endsAt',o.ends_at,'status',o.status) ORDER BY o.starts_at,o.id) AS lesson_snapshot
   FROM official o GROUP BY o.request_id
  ), current_facts AS MATERIALIZED (
   SELECT c.*,c.full_contract AND c.terminal AND
    ((c.first_local+interval '28 days') AT TIME ZONE COALESCE(c.zone,'UTC'))<=clock_timestamp() AS current_checked,
    CASE WHEN c.full_contract AND c.terminal AND
     ((c.first_local+interval '28 days') AT TIME ZONE COALESCE(c.zone,'UTC'))<=clock_timestamp()
     THEN tnm_private.tutor_class_evaluate(p_actor,c.request_id,false) END AS facts
   FROM courses c
  ), compared AS (
   SELECT c.*,e.id AS evaluation_id,
    jsonb_build_object('totalLessons',e.total_lessons,'earlyLessons',e.early_lessons,'lateLessons',e.late_lessons,
     'verifiedNoShowLessons',e.verified_no_show_lessons,'averageRating',e.average_rating,'materialsPoints',e.materials_points,
     'materialsMaxPoints',e.materials_max_points,'friendlyBadge',e.friendly_badge,'orderlyBadge',e.orderly_badge,'dedicatedBadge',e.dedicated_badge)
    = jsonb_build_object('totalLessons',c.facts->'totalLessons','earlyLessons',c.facts->'earlyLessons','lateLessons',c.facts->'lateLessons',
     'verifiedNoShowLessons',c.facts->'verifiedNoShowLessons','averageRating',(c.facts->>'averageRating')::numeric(4,2),'materialsPoints',c.facts->'materialsPoints',
     'materialsMaxPoints',c.facts->'materialsMaxPoints','friendlyBadge',c.facts->'friendlyBadge','orderlyBadge',c.facts->'orderlyBadge','dedicatedBadge',c.facts->'dedicatedBadge')
    AND e.total_lessons=c.total_lessons AS evaluation_matches,
    e.friendly_badge AND e.orderly_badge AND e.dedicated_badge AS qualified,
    to_jsonb(e)-'id'-'revision'-'evaluated_at'-'unresolved_policy_codes' AS evaluation_snapshot,
    greatest(0,ceil(extract(epoch FROM ((c.first_local AT TIME ZONE COALESCE(c.zone,'UTC'))
      AT TIME ZONE COALESCE(v_zone,'UTC'))-v_anchor)/2419200)::integer) AS period_index
   FROM current_facts c LEFT JOIN LATERAL(
    SELECT e.* FROM tnm_private.tutor_class_evaluations e WHERE e.request_id=c.request_id AND e.tutor_user_id=v_tutor
    ORDER BY e.revision DESC,e.id DESC LIMIT 1
   ) e ON true
  )
  SELECT period_index,
   bool_or(evaluation_id IS NOT NULL AND current_checked AND NOT COALESCE(evaluation_matches,false)) AS stale_evaluation,
   bool_and(full_contract AND terminal AND ((first_local+interval '28 days') AT TIME ZONE COALESCE(zone,'UTC'))<=clock_timestamp()
     AND evaluation_id IS NOT NULL AND COALESCE(evaluation_matches,false)) AS finalized,
   bool_and(COALESCE(qualified,false)) AS qualified,
   jsonb_agg(request_id ORDER BY request_id) AS request_ids,
   jsonb_agg(evaluation_id ORDER BY request_id) AS evaluation_ids,
   (array_agg(evaluation_id ORDER BY request_id))[1] AS source_evaluation_id,
   jsonb_agg(jsonb_build_object('requestId',request_id,'firstLocal',first_local,'timezone',zone,
     'fullContract',full_contract,'lessons',lesson_snapshot,'evaluation',evaluation_snapshot) ORDER BY request_id) AS snapshot
  FROM compared GROUP BY period_index ORDER BY period_index
 LOOP
  v_reason:=NULL;
  IF v_anchor IS NULL THEN v_status:='pending'; v_reason:='first_taught_course_required'; v_blocked:=true;
  ELSIF v_period.stale_evaluation THEN
   v_reconcile:=true; v_status:='pending'; v_reason:='class_evaluation_facts_changed'; v_blocked:=true;
  ELSIF v_blocked THEN v_status:='pending'; v_reason:='earlier_period_pending';
  ELSIF NOT v_period.finalized OR v_anchor+make_interval(days=>28*(v_period.period_index+1))>v_now THEN
   v_status:='pending'; v_reason:='full_contract_maturity_and_final_evaluations_required'; v_blocked:=true;
  ELSE
   v_previous_tier:=v_tier; v_teaching:=v_teaching+4;
   IF v_period.qualified THEN
    v_qualified:=v_qualified+4; v_progress:=v_progress+4; v_event:='qualified_period'; v_status:='qualified';
    IF (v_tier=0 AND v_progress>=8) OR (v_tier=1 AND v_progress>=16) OR (v_tier=2 AND v_progress>=24) THEN
     v_tier:=v_tier+1; v_progress:=0; v_event:='promoted'; END IF;
   ELSE
    v_status:='failed';
    IF v_progress>0 THEN v_progress:=0; v_event:='streak_reset';
    ELSE v_tier:=greatest(0,v_tier-1); v_event:=CASE WHEN v_tier<v_previous_tier THEN 'demoted' ELSE 'failed_period' END; END IF;
   END IF;
   v_key:='rank:four-week:v1:'||v_tutor::text||':'||md5(v_anchor::text)||':'||v_period.period_index::text;
   v_snapshot:=jsonb_build_object('anchor',v_anchor,'timezone',v_zone,'periodIndex',v_period.period_index,'courses',v_period.snapshot,
    'rankCode',v_ranks[v_tier+1],'qualifyingWeeks',v_progress,'totalQualifiedWeeks',v_qualified,'teachingWeeks',v_teaching);
   SELECT * INTO v_existing FROM tnm_private.tutor_rank_history WHERE event_key=v_key;
   IF FOUND AND (v_existing.period_snapshot<>v_snapshot OR v_existing.event_type<>v_event
      OR v_existing.rank_code<>v_ranks[v_tier+1] OR v_existing.qualifying_weeks<>v_progress) THEN v_reconcile:=true; END IF;
   v_events:=v_events||jsonb_build_array(jsonb_build_object('key',v_key,'event',v_event,'snapshot',v_snapshot,
    'rank',v_ranks[v_tier+1],'weeks',v_progress,'sourceEvaluationId',v_period.source_evaluation_id));
  END IF;
  v_periods:=v_periods||jsonb_build_array(jsonb_build_object('index',v_period.period_index,
   'startsAt',(v_anchor+make_interval(days=>28*v_period.period_index)) AT TIME ZONE COALESCE(v_zone,'UTC'),
   'endsAt',(v_anchor+make_interval(days=>28*(v_period.period_index+1))) AT TIME ZONE COALESCE(v_zone,'UTC'),
   'requestIds',v_period.request_ids,'evaluationIds',v_period.evaluation_ids,'status',v_status,'reason',v_reason));
 END LOOP;

 -- Added/removed/backdated courses or revised evaluations require an audited reconciliation, never ledger edits.
 IF EXISTS(SELECT 1 FROM tnm_private.tutor_rank_history h WHERE h.tutor_user_id=v_tutor
  AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_events) e WHERE e->>'key'=h.event_key)) THEN v_reconcile:=true; END IF;
 IF p_persist AND NOT v_reconcile THEN
  WITH appended AS (
   INSERT INTO tnm_private.tutor_rank_history(tutor_user_id,rank_code,event_type,qualifying_weeks,source_evaluation_id,event_key,period_snapshot)
   SELECT v_tutor,e->>'rank',e->>'event',(e->>'weeks')::integer,(e->>'sourceEvaluationId')::uuid,e->>'key',e->'snapshot'
   FROM jsonb_array_elements(v_events) WITH ORDINALITY x(e,n) ORDER BY n
   ON CONFLICT(event_key) DO NOTHING RETURNING id,event_key,event_type,rank_code,qualifying_weeks
  )
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  SELECT p_actor,'tutor.rank.project','users',v_tutor,jsonb_build_object('periodEvents',jsonb_agg(to_jsonb(appended) ORDER BY event_key))
  FROM appended HAVING count(*)>0;
 END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'eventKey',event_key,'eventType',event_type,'rankCode',rank_code,
  'qualifyingWeeks',qualifying_weeks,'sourceEvaluationId',source_evaluation_id,'occurredAt',occurred_at)
  ORDER BY (period_snapshot->>'periodIndex')::integer NULLS LAST,occurred_at,id),'[]') INTO v_history
 FROM tnm_private.tutor_rank_history WHERE tutor_user_id=v_tutor;
 SELECT rank_code,qualifying_weeks INTO v_persisted_rank,v_persisted_progress FROM tnm_private.tutor_rank_history
 WHERE tutor_user_id=v_tutor ORDER BY (period_snapshot->>'periodIndex')::integer DESC NULLS LAST,occurred_at DESC,id DESC LIMIT 1;
 SELECT min(occurred_at) INTO v_awarded_at FROM tnm_private.tutor_rank_history
 WHERE tutor_user_id=v_tutor AND event_type='promoted' AND rank_code='tutor_of_the_year';
 SELECT min(round) INTO v_next_review FROM (
  SELECT make_timestamp(y,m,1,0,0,0) AS round
  FROM generate_series(extract(year FROM v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::integer,
   extract(year FROM v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::integer+1) y
  CROSS JOIN unnest(ARRAY[1,3,6,9]) m
 ) rounds WHERE round::date>=(v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::date;
 RETURN jsonb_build_object('tutorUserId',v_tutor,'persisted',p_persist AND NOT v_reconcile,
  'rankCode',COALESCE(v_persisted_rank,'standard'),'qualifyingWeeks',COALESCE(v_persisted_progress,0),
  'projectedRankCode',CASE WHEN NOT v_reconcile THEN v_ranks[v_tier+1] END,
  'projectedQualifyingWeeks',CASE WHEN NOT v_reconcile THEN v_progress END,
  'totalQualifiedWeeks',CASE WHEN NOT v_reconcile THEN v_qualified END,
  'periods',v_periods,'history',v_history,'reconciliationRequired',v_reconcile,'policyTimezone',v_zone,
  'unresolvedPolicies',CASE WHEN v_reconcile THEN jsonb_build_array('rank_history_reconciliation_required') ELSE '[]'::jsonb END,
  'annualReward',jsonb_build_object('teachingWeeksRequired',48,'qualifiedTeachingWeeks',CASE WHEN NOT v_reconcile THEN v_qualified END,
   'completedTeachingWeeks',CASE WHEN NOT v_reconcile THEN v_teaching END,'rateBps',2000,
   'rankAwardedAt',v_awarded_at,'nextReviewAt',v_next_review AT TIME ZONE COALESCE(v_zone,'UTC'),
   'requiredRankCode','tutor_of_the_year','eligible',false,'status','blocked','payoutCreated',false,
   'cycleTeachingWeeks',NULL,'lastPaidReceiptAt',NULL,
   'unresolvedPolicies',jsonb_build_array('verified_reward_payment_receipt','attributable_qualified_course_income','reward_funding_source')));
END $$;
REVOKE ALL ON FUNCTION tnm_private.tutor_rank_projection(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION tnm_private.tutor_rank_projection(uuid,uuid,boolean) TO tnm_backend;
COMMIT;
