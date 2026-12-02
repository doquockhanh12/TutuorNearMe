BEGIN;
SET LOCAL lock_timeout = '5s';

-- The class finality check owns closeout, appeals, reconciliation and allocation eligibility.
CREATE FUNCTION tnm_private.tutor_rank_fee_evidence(p_request uuid,p_tutor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'requestId',s.request_id,'ledgerTransactionId',tx.id,
    'platformFeeHundredths',trunc(s.platform_fee_hundredths)::text,
    'platformFeeEntryIds',fee.entry_ids,'sandbox',coalesce(tx.metadata->'sandbox'='true'::jsonb,false)
  )
  FROM tnm_private.class_financial_settlements s
  JOIN public.ledger_transactions tx ON tx.id=s.ledger_transaction_id
  CROSS JOIN LATERAL (
    SELECT count(*) AS entry_count,coalesce(sum(e.amount_exact)*100,0) AS hundredths,
      coalesce(bool_and(a.owner_user_id IS NULL AND a.currency=tx.currency AND e.amount_exact>0),true) AS valid,
      coalesce(jsonb_agg(e.id ORDER BY e.id),'[]'::jsonb) AS entry_ids
    FROM public.ledger_entries e
    JOIN public.financial_accounts a ON a.id=e.financial_account_id
    WHERE e.transaction_id=tx.id AND a.account_type='platform_revenue'
  ) fee
  WHERE s.request_id=p_request AND s.tutor_user_id=p_tutor
    AND tnm_private.class_evaluation_settled_at(p_request)=s.settled_at
    AND fee.valid AND fee.hundredths=s.platform_fee_hundredths
    AND fee.entry_count=CASE WHEN s.platform_fee_hundredths=0 THEN 0 ELSE 1 END;
$$;
REVOKE ALL ON FUNCTION tnm_private.tutor_rank_fee_evidence(uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;

ALTER TABLE tnm_private.tutor_class_evaluations
  DROP CONSTRAINT tutor_class_evaluations_total_lessons_check,
  DROP CONSTRAINT tutor_class_evaluations_materials_max_points_check,
  ADD CONSTRAINT tutor_class_evaluations_total_lessons_check CHECK(total_lessons>=0),
  ADD CONSTRAINT tutor_class_evaluations_materials_max_points_check CHECK(materials_max_points>=0);

CREATE FUNCTION pg_temp.patch_rank_definition(p_target regprocedure,p_fragments text[][])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  definition text:=replace(pg_get_functiondef(p_target),chr(13),'');
  patch text[];
BEGIN
  FOREACH patch SLICE 1 IN ARRAY p_fragments LOOP
    IF (length(definition)-length(replace(definition,patch[1],'')))/length(patch[1])<>1 THEN
      RAISE EXCEPTION 'Unexpected % contract: %',p_target,left(patch[1],120);
    END IF;
    definition:=replace(definition,patch[1],patch[2]);
  END LOOP;
  EXECUTE definition;
END $$;

-- The renewal consent contract validates its frozen weekly slots in Vietnam local time.
SELECT pg_temp.patch_rank_definition('tnm_private.tutor_rank_course_timezone(uuid)',ARRAY[
  ARRAY[$old$ SELECT zone FROM calendar c WHERE zone IS NOT NULL AND NOT EXISTS($old$,
        $new$ SELECT 'Asia/Ho_Chi_Minh' FROM public.tutoring_requests r
 WHERE r.id=p_request AND r.source_type='renewal' AND tnm_private.renewal_request_snapshot_matches(r)
 UNION ALL
 SELECT zone FROM calendar c WHERE zone IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM contract r WHERE r.source_type='renewal') AND NOT EXISTS($new$]
]);

SELECT pg_temp.patch_rank_definition('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)',ARRAY[
  ARRAY[$old$v_assessment_complete boolean;$old$,
        $new$v_assessment_complete boolean; v_attendance_pending boolean;
 v_orderly boolean; v_friendly boolean; v_dedicated boolean; v_badges jsonb; v_last tnm_private.tutor_class_evaluations%ROWTYPE;$new$],
  ARRAY[$old$ v_settled_at:=tnm_private.class_evaluation_settled_at(p_request);$old$,
        $new$ v_settled_at:=tnm_private.class_evaluation_settled_at(p_request);
 IF v_settled_at IS NOT NULL AND tnm_private.tutor_rank_fee_evidence(p_request,v_tutor) IS NULL THEN
  v_settled_at:=NULL;
 END IF;$new$],
  ARRAY[$old$ v_settled_at:=tnm_private.class_evaluation_settled_at(p_request);$old$,
        $new$ v_settled_at:=tnm_private.class_evaluation_settled_at(p_request);
 IF v_settled_at IS NOT NULL AND tnm_private.tutor_rank_fee_evidence(p_request,v_tutor) IS NULL THEN
  v_settled_at:=NULL;
 END IF;$new$],
  ARRAY[$old$ -- All official slots remain in the denominator, including cancellations.$old$,
        $new$ -- Preserve approved facts on delivered lessons; class-termination cancellations carry no obligation.$new$],
  ARRAY[$old$  SELECT l.*,a.recorded_at AS check_in,grade.points AS material_points,grade.max_points AS material_max,$old$,
        $new$  SELECT l.*,a.recorded_at AS check_in,first_lesson.starts_at AS attendance_start,
   teaching.tutor_on_time AS learner_on_time,(first_lesson.id IS NULL OR a.verification_result='review_required') AS attendance_pending,
   grade.points AS material_points,grade.max_points AS material_max,$new$],
  ARRAY[$old$    AND direction='learner_to_tutor' AND moderation_status='approved') AS rating
  FROM public.lessons l LEFT JOIN LATERAL (SELECT recorded_at FROM tnm_private.lesson_attendance_effective_events
   WHERE lesson_id=l.id AND event_type='check_in' AND verification_result='verified' ORDER BY recorded_at,id LIMIT 1) a ON true
  LEFT JOIN LATERAL tnm_private.canonical_lesson_material_points(l.id) grade ON true
  WHERE l.request_id=p_request$old$,
        $new$    AND direction='learner_to_tutor' AND moderation_status='approved'
    AND l.status<>'cancelled' AND tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed') AS rating
  FROM public.lessons l
  LEFT JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=l.id
  LEFT JOIN public.lessons first_lesson ON first_lesson.id=coalesce(w.group_lesson_ids[1],l.id)
    AND first_lesson.request_id=l.request_id AND first_lesson.tutor_id=l.tutor_id
  LEFT JOIN tnm_private.lesson_teaching_outcomes teaching ON teaching.lesson_id=l.id
    AND teaching.learner_account_id=l.learner_id AND teaching.outcome='completed'
    AND tnm_private.lesson_adjudicated_teaching_outcome(l.id)='completed'
  LEFT JOIN LATERAL (
    SELECT CASE WHEN verification_result='verified' THEN recorded_at END AS recorded_at,verification_result
    FROM tnm_private.lesson_attendance_effective_events
    WHERE lesson_id=first_lesson.id AND tutor_user_id=v_tutor AND event_type='check_in'
      AND verification_result IN ('verified','review_required')
    ORDER BY (verification_result='verified') DESC,recorded_at,id LIMIT 1
  ) a ON true
  LEFT JOIN LATERAL tnm_private.canonical_lesson_material_points(l.id) grade ON true
  WHERE l.request_id=p_request AND NOT EXISTS (
    SELECT 1 FROM public.lesson_cancellations c WHERE c.lesson_id=l.id AND c.class_termination_id IS NOT NULL
  )$new$],
  ARRAY[$old$ SELECT count(*)::integer,count(*) FILTER(WHERE check_in<starts_at)::integer,
  count(*) FILTER(WHERE check_in-starts_at>interval '10 minutes')::integer,$old$,
        $new$ SELECT count(*)::integer,count(*) FILTER(WHERE check_in<attendance_start)::integer,
  count(*) FILTER(WHERE check_in-attendance_start>interval '10 minutes'
    OR (check_in IS NULL AND learner_on_time IS FALSE))::integer,$new$],
  ARRAY[$old$  count(rating)::integer,sum(rating),bool_and(status IN ('completed','cancelled'))
 INTO v_total,v_early,v_late,v_points,v_material_max,v_ratings,v_rating_sum,v_terminal FROM facts;
 IF v_total=0 THEN RAISE EXCEPTION 'Official lessons required' USING ERRCODE='TF004'; END IF;$old$,
        $new$  count(rating)::integer,sum(rating),coalesce(bool_and(status IN ('completed','cancelled')),false),
  coalesce(bool_or(attendance_pending),false)
 INTO v_total,v_early,v_late,v_points,v_material_max,v_ratings,v_rating_sum,v_terminal,v_attendance_pending FROM facts;$new$],
  ARRAY[$old$ SELECT count(*)::integer INTO v_no_show FROM public.lessons l JOIN LATERAL(SELECT decision FROM tnm_private.lesson_no_show_decisions WHERE lesson_id=l.id ORDER BY revision DESC LIMIT 1) d ON d.decision='verified' WHERE l.request_id=p_request;$old$,
        $new$ SELECT count(DISTINCT lesson_id)::integer INTO v_no_show
 FROM tnm_private.class_absence_liability_rows(p_request) WHERE actor_role='tutor' AND state='verified';$new$],
  ARRAY[$old$ IF p_persist AND (v_ready_at IS NULL OR v_ready_at>clock_timestamp()) THEN
  RAISE EXCEPTION 'Final settlement and class maturity required' USING ERRCODE='TF004'; END IF;
 SELECT COALESCE(max(revision),0),COALESCE(bool_or(evaluated_at>=v_ready_at AND v_ready_at<=clock_timestamp()),false)
   INTO v_revision,v_assessment_complete FROM tnm_private.tutor_class_evaluations WHERE request_id=p_request;
 IF p_persist THEN$old$,
        $new$ IF p_persist AND (v_ready_at IS NULL OR v_ready_at>clock_timestamp() OR v_attendance_pending) THEN
  RAISE EXCEPTION 'Final settlement, class maturity and verified assessment facts required' USING ERRCODE='TF004'; END IF;
 SELECT * INTO v_last FROM tnm_private.tutor_class_evaluations WHERE request_id=p_request AND tutor_user_id=v_tutor
 ORDER BY revision DESC LIMIT 1;
 v_revision:=coalesce(v_last.revision,0);
 v_friendly:=coalesce(v_ratings>0 AND v_rating_sum*2>v_ratings*17,false);
 v_orderly:=v_total>0 AND v_early*5>v_total*4;
 v_dedicated:=v_material_max>0 AND v_points*10>=v_material_max*9;
 v_assessment_complete:=coalesce(v_last.evaluated_at>=v_ready_at AND v_ready_at<=clock_timestamp()
  AND NOT v_attendance_pending AND ROW(v_last.total_lessons,v_last.early_lessons,v_last.late_lessons,
    v_last.verified_no_show_lessons,v_last.average_rating,v_last.materials_points,v_last.materials_max_points,
    v_last.friendly_badge,v_last.orderly_badge,v_last.dedicated_badge)
  IS NOT DISTINCT FROM ROW(v_total,v_early,v_late,v_no_show,(v_rating_sum/nullif(v_ratings,0))::numeric(4,2),
    v_points,v_material_max,v_friendly,v_orderly,v_dedicated),false);
 IF v_assessment_complete THEN v_id:=v_last.id; END IF;
 IF p_persist AND NOT v_assessment_complete THEN$new$],
  ARRAY[$old$   COALESCE(v_ratings>0 AND v_rating_sum*2>v_ratings*17,false),v_early*5>v_total*4,v_material_max>0 AND v_points*10>=v_material_max*9,
   ARRAY['penalty_posting_and_fractional_minor_units','reward_funding_and_cycle_receipt']) RETURNING id INTO v_id;$old$,
        $new$   v_friendly,v_orderly,v_dedicated,ARRAY['penalty_posting_and_fractional_minor_units']) RETURNING id INTO v_id;
  v_assessment_complete:=true;$new$],
  ARRAY[$old$ v_result:=jsonb_build_object('requestId',p_request$old$,
        $new$ v_badges:=jsonb_build_object(
  'orderly',CASE WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() OR v_attendance_pending THEN 'pending'
    WHEN v_total=0 THEN 'no_data' WHEN v_orderly THEN 'passed' ELSE 'failed' END,
  'friendly',CASE WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() THEN 'pending'
    WHEN v_ratings=0 THEN 'no_data' WHEN v_friendly THEN 'passed' ELSE 'failed' END,
  'dedicated',CASE WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() THEN 'pending'
    WHEN v_material_max=0 THEN 'no_data' WHEN v_dedicated THEN 'passed' ELSE 'failed' END);
 v_result:=jsonb_build_object('requestId',p_request$new$],
  ARRAY[$old$  'friendlyBadge',COALESCE(v_terminal AND v_ratings>0 AND v_rating_sum*2>v_ratings*17,false),
  'orderlyBadge',v_terminal AND v_early*5>v_total*4,'dedicatedBadge',v_terminal AND v_material_max>0 AND v_points*10>=v_material_max*9,$old$,
        $new$  'friendlyBadge',v_assessment_complete AND v_friendly,
  'orderlyBadge',v_assessment_complete AND v_orderly,'dedicatedBadge',v_assessment_complete AND v_dedicated,
  'badgeAssessment',v_badges,$new$],
  ARRAY[$old$  'assessmentStatus',CASE WHEN p_persist OR v_assessment_complete THEN 'finalized'
    WHEN v_settled_at IS NULL THEN 'pending_financial_closeout'
    WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() THEN 'pending_class_maturity'
    ELSE 'ready_for_admin' END,'rankEligible',NULL,$old$,
        $new$  'assessmentStatus',CASE WHEN v_assessment_complete THEN 'finalized'
    WHEN v_settled_at IS NULL THEN 'pending_financial_closeout'
    WHEN v_ready_at IS NULL OR v_ready_at>clock_timestamp() THEN 'pending_class_maturity'
    WHEN v_attendance_pending THEN 'pending_evidence_review' ELSE 'ready_for_admin' END,
  'rankEligible',CASE WHEN v_assessment_complete THEN tnm_private.tutor_rank_request_included(p_request)
    AND NOT jsonb_path_exists(v_badges,'$.* ? (@ == "failed")') END,$new$],
  ARRAY[$old$  -- shortcut: reward/penalty posting remains blocked until an exact funded cycle and receipt can be established.
$old$,$new$$new$],
  ARRAY[$old$  'annualRewardPolicy',jsonb_build_object('incomePeriod','qualified_48_teaching_weeks','qualifyingWeeks',48,'rateBps',2000,'wholeCoursesOnly',true,'reviewMonthDays',jsonb_build_array('01-01','03-01','06-01','09-01')),
$old$,$new$$new$],
  ARRAY[$old$,'reward_funding_and_cycle_receipt'));$old$,$new$));$new$]
]);

SELECT pg_temp.patch_rank_definition('tnm_private.tutor_rank_projection(uuid,uuid,boolean)',ARRAY[
  ARRAY[$old$v_next_review timestamp; v_awarded_at timestamptz;$old$,
        $new$v_official_qualified integer; v_official_teaching integer;$new$],
  ARRAY[$old$SELECT o.request_id,min(o.local_start) AS first_local,min(o.zone) AS zone,$old$,
        $new$SELECT o.request_id,min(o.starts_at) AS first_start_at,min(o.local_start) AS first_local,min(o.zone) AS zone,$new$],
  ARRAY[$old$greatest(0,ceil(extract(epoch FROM ((c.first_local AT TIME ZONE COALESCE(c.zone,'UTC'))
      AT TIME ZONE COALESCE(v_zone,'UTC'))-v_anchor)/2419200)::integer) AS period_index$old$,
        $new$greatest(0,ceil(extract(epoch FROM ((c.first_start_at AT TIME ZONE COALESCE(v_zone,'UTC'))-v_anchor))/2419200)::integer) AS period_index$new$],
  ARRAY[$old$AS settlement_at FROM courses c$old$,
        $new$AS settlement_at,
      tnm_private.tutor_rank_fee_evidence(c.request_id,v_tutor) AS fee_evidence FROM courses c$new$],
  ARRAY[$old$    AND e.total_lessons=c.total_lessons AS evaluation_matches,
    (e.friendly_badge OR e.average_rating IS NULL) AND e.orderly_badge AND e.dedicated_badge AS qualified,$old$,
        $new$    AND c.facts->>'assessmentStatus'='finalized' AS evaluation_matches,
    c.facts->'rankEligible'='true'::jsonb AS qualified,$new$],
  ARRAY[$old$   bool_and(settlement_at IS NOT NULL) AS settled,$old$,
        $new$   bool_and(settlement_at IS NOT NULL) AS settled,
   bool_and(fee_evidence IS NOT NULL) AS financial_evidence_complete,
   jsonb_agg(fee_evidence ORDER BY request_id) AS ledger_refs,
   jsonb_agg(jsonb_build_object('requestId',request_id,'evaluationId',evaluation_id,
     'status','finalized','badges',facts->'badgeAssessment') ORDER BY request_id) AS assessment_states,$new$],
  ARRAY[$old$  ELSIF NOT v_period.finalized OR v_anchor+make_interval(days=>28*(v_period.period_index+1))>v_now THEN$old$,
        $new$  ELSIF NOT v_period.financial_evidence_complete THEN
   v_status:='pending'; v_reason:='class_platform_fee_reconciliation_required'; v_blocked:=true;
  ELSIF NOT v_period.finalized OR v_anchor+make_interval(days=>28*(v_period.period_index+1))>v_now THEN$new$],
  ARRAY[$old$   SELECT * INTO v_existing FROM tnm_private.tutor_rank_history WHERE event_key=v_key;
   IF FOUND AND (v_existing.period_snapshot<>v_snapshot OR v_existing.event_type<>v_event
      OR v_existing.rank_code<>v_ranks[v_tier+1] OR v_existing.qualifying_weeks<>v_progress) THEN v_reconcile:=true; END IF;$old$,
        $new$   SELECT * INTO v_existing FROM tnm_private.tutor_rank_history WHERE event_key=v_key;
   -- Legacy snapshots remain immutable and are checked with their original fields.
   IF FOUND AND v_existing.period_snapshot->'snapshotVersion' IS NULL AND (
      v_existing.period_snapshot<>v_snapshot OR v_existing.event_type<>v_event
      OR v_existing.rank_code<>v_ranks[v_tier+1] OR v_existing.qualifying_weeks<>v_progress) THEN v_reconcile:=true; END IF;
   v_snapshot:=v_snapshot||jsonb_build_object(
    'snapshotVersion',2,'anchorAt',to_char(v_anchor_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'startsAt',to_char(((v_anchor+make_interval(days=>28*v_period.period_index)) AT TIME ZONE v_zone) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'endsAt',to_char(((v_anchor+make_interval(days=>28*(v_period.period_index+1))) AT TIME ZONE v_zone) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'requestIds',v_period.request_ids,'evaluationIds',v_period.evaluation_ids,'assessmentStates',v_period.assessment_states,
    'rankBefore',v_ranks[v_previous_tier+1],'rankAfter',v_ranks[v_tier+1],
    'officialQualifiedPeriod',v_period.qualified,'weeksIncrement',CASE WHEN v_period.qualified THEN 4 ELSE 0 END,
    'ledgerRefs',v_period.ledger_refs,'reconciliationRequired',false);
   IF v_existing.period_snapshot->'snapshotVersion' IS NOT NULL AND (
      v_existing.period_snapshot<>v_snapshot OR v_existing.event_type<>v_event
      OR v_existing.rank_code<>v_ranks[v_tier+1] OR v_existing.qualifying_weeks<>v_progress
      OR v_existing.source_evaluation_id IS DISTINCT FROM v_period.source_evaluation_id) THEN v_reconcile:=true; END IF;$new$],
  ARRAY[$old$'qualifyingWeeks',qualifying_weeks,'sourceEvaluationId',source_evaluation_id,'occurredAt',occurred_at)$old$,
        $new$'qualifyingWeeks',qualifying_weeks,'sourceEvaluationId',source_evaluation_id,'occurredAt',occurred_at,
  'periodSnapshot',period_snapshot)$new$],
  ARRAY[$old$ SELECT min(occurred_at) INTO v_awarded_at FROM tnm_private.tutor_rank_history
 WHERE tutor_user_id=v_tutor AND event_type='promoted' AND rank_code='tutor_of_the_year';
 SELECT min(round) INTO v_next_review FROM (
  SELECT make_timestamp(y,m,1,0,0,0) AS round
  FROM generate_series(extract(year FROM v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::integer,
   extract(year FROM v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::integer+1) y
  CROSS JOIN unnest(ARRAY[1,3,6,9]) m
 ) rounds WHERE round::date>=(v_awarded_at AT TIME ZONE COALESCE(v_zone,'UTC'))::date;$old$,
        $new$ SELECT (4*count(*) FILTER (WHERE event_type IN ('qualified_period','promoted') AND period_snapshot<>'{}'))::integer,
   (4*count(*) FILTER (WHERE period_snapshot<>'{}'))::integer INTO v_official_qualified,v_official_teaching
 FROM tnm_private.tutor_rank_history WHERE tutor_user_id=v_tutor;$new$],
  ARRAY[$old$  'totalQualifiedWeeks',CASE WHEN NOT v_reconcile THEN v_qualified END,$old$,
        $new$  'totalQualifiedWeeks',v_official_qualified,'teachingWeeks',v_official_teaching,
  'projectedTotalQualifiedWeeks',CASE WHEN NOT v_reconcile THEN v_qualified END,
  'projectedTeachingWeeks',CASE WHEN NOT v_reconcile THEN v_teaching END,$new$],
  ARRAY[$old$  'periods',v_periods,'history',v_history,$old$,
        $new$  'periods',(SELECT coalesce(jsonb_agg(p.item||jsonb_build_object('official',EXISTS (
    SELECT 1 FROM tnm_private.tutor_rank_history h
    WHERE h.tutor_user_id=v_tutor AND h.period_snapshot->>'periodIndex'=p.item->>'index'
      AND NOT v_reconcile AND p.item->>'status'<>'pending'
  )) ORDER BY p.ordinality),'[]'::jsonb) FROM jsonb_array_elements(v_periods) WITH ORDINALITY p(item,ordinality)),
  'history',v_history,$new$],
  ARRAY[$old$  'unresolvedPolicies',CASE WHEN v_reconcile THEN jsonb_build_array('rank_history_reconciliation_required') ELSE '[]'::jsonb END,
  'annualReward',jsonb_build_object('teachingWeeksRequired',48,'qualifiedTeachingWeeks',CASE WHEN NOT v_reconcile THEN v_qualified END,
   'completedTeachingWeeks',CASE WHEN NOT v_reconcile THEN v_teaching END,'rateBps',2000,
   'rankAwardedAt',v_awarded_at,'nextReviewAt',v_next_review AT TIME ZONE COALESCE(v_zone,'UTC'),
   'requiredRankCode','tutor_of_the_year','eligible',false,'status','blocked','payoutCreated',false,
   'cycleTeachingWeeks',NULL,'lastPaidReceiptAt',NULL,
   'unresolvedPolicies',jsonb_build_array('verified_reward_payment_receipt','attributable_qualified_course_income','reward_funding_source')));$old$,
        $new$  'unresolvedPolicies',CASE WHEN v_reconcile THEN jsonb_build_array('rank_history_reconciliation_required') ELSE '[]'::jsonb END);$new$]
]);

DROP FUNCTION pg_temp.patch_rank_definition(regprocedure,text[][]);

-- Workers revalidate the same history and assessment rules as the API. The
-- internal path cannot write and is inaccessible to client or backend roles.
CREATE FUNCTION pg_temp.install_rank_reader(p_target regprocedure,p_name text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  definition text:=replace(pg_get_functiondef(p_target),chr(13),'');
  marker text:=$old$IF p_actor IS DISTINCT FROM nullif(current_setting('tnm.actor_user_id',true),'')::uuid$old$;
BEGIN
  IF (length(definition)-length(replace(definition,marker,'')))/length(marker)<>2 THEN
    RAISE EXCEPTION 'Unexpected authorization contract for %',p_target;
  END IF;
  definition:=replace(definition,format('FUNCTION tnm_private.%I(p_actor uuid, p_request uuid, p_persist boolean DEFAULT false)',p_name),
    format('FUNCTION tnm_private.%I(p_actor uuid, p_request uuid, p_persist boolean, p_internal boolean)',p_name||'_impl'));
  IF strpos(definition,'p_internal boolean')=0 THEN
    RAISE EXCEPTION 'Unexpected declaration for %',p_target;
  END IF;
  definition:=replace(definition,marker,replace(marker,'IF p_actor','IF NOT p_internal AND (p_actor'));
  definition:=replace(definition,$old$role IN ('tutor','admin')) THEN$old$,$new$role IN ('tutor','admin'))) THEN$new$);
  definition:=replace(definition,$old$id=v_tutor AND NOT p_persist))) THEN$old$,$new$id=v_tutor AND NOT p_persist)))) THEN$new$);
  definition:=replace(definition,'OR (v_tutor<>p_actor AND','OR (NOT p_internal AND v_tutor<>p_actor AND');
  definition:=replace(definition,$old$IF p_persist AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active') THEN$old$,
    $new$IF p_persist AND (p_internal OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='admin' AND status='active')) THEN$new$);
  definition:=replace(definition,'tnm_private.tutor_class_evaluate(p_actor,c.request_id,false)',
    'tnm_private.tutor_class_evaluate_impl(p_actor,c.request_id,false,p_internal)');
  IF p_name='tutor_rank_projection' THEN
    marker:=$old$'unresolvedPolicies',CASE WHEN v_reconcile THEN jsonb_build_array('rank_history_reconciliation_required') ELSE '[]'::jsonb END);$old$;
    IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Unexpected rank evidence response'; END IF;
    definition:=replace(definition,marker,$new$'unresolvedPolicies',CASE WHEN v_reconcile THEN jsonb_build_array('rank_history_reconciliation_required') ELSE '[]'::jsonb END)
   || CASE WHEN p_internal THEN jsonb_build_object('officialPeriodEvidence',coalesce((
     SELECT jsonb_object_agg(h.event_key,e->'snapshot')
     FROM jsonb_array_elements(v_events) e
     JOIN tnm_private.tutor_rank_history h ON h.event_key=e->>'key' AND h.tutor_user_id=v_tutor
     WHERE NOT v_reconcile AND h.event_type IN ('qualified_period','promoted')
       AND h.source_evaluation_id=(e->>'sourceEvaluationId')::uuid
       AND (h.period_snapshot->>'snapshotVersion'='2' OR NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements_text(e->'snapshot'->'evaluationIds') ids(id)
         LEFT JOIN tnm_private.tutor_class_evaluations saved ON saved.id=ids.id::uuid
         WHERE saved.evaluated_at IS NULL OR saved.evaluated_at>h.occurred_at
       ))
   ),'{}'::jsonb)) ELSE '{}'::jsonb END;$new$);
  END IF;
  EXECUTE definition;
END $$;

SELECT pg_temp.install_rank_reader('tnm_private.tutor_class_evaluate(uuid,uuid,boolean)','tutor_class_evaluate');
SELECT pg_temp.install_rank_reader('tnm_private.tutor_rank_projection(uuid,uuid,boolean)','tutor_rank_projection');
DROP FUNCTION pg_temp.install_rank_reader(regprocedure,text);

CREATE OR REPLACE FUNCTION tnm_private.tutor_class_evaluate(p_actor uuid,p_request uuid,p_persist boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT tnm_private.tutor_class_evaluate_impl(p_actor,p_request,p_persist,false);
$$;

CREATE OR REPLACE FUNCTION tnm_private.tutor_rank_projection(p_actor uuid,p_request uuid,p_persist boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT tnm_private.tutor_rank_projection_impl(p_actor,p_request,p_persist,false);
$$;

CREATE FUNCTION tnm_private.tutor_rank_current_history_state(p_tutor uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
  v_request uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tnm_private.tutor_rank_history WHERE tutor_user_id=p_tutor) THEN
    RETURN '{"reconciliationRequired":false,"officialPeriodEvidence":{}}'::jsonb;
  END IF;
  SELECT e.request_id INTO v_request
  FROM tnm_private.tutor_rank_history h
  JOIN tnm_private.tutor_class_evaluations e ON e.id=h.source_evaluation_id AND e.tutor_user_id=h.tutor_user_id
  WHERE h.tutor_user_id=p_tutor
    AND EXISTS (SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.request_id=e.request_id AND t.user_id=p_tutor)
  ORDER BY (h.period_snapshot->>'periodIndex')::integer DESC NULLS LAST,h.occurred_at DESC,h.id DESC LIMIT 1;
  IF v_request IS NULL THEN RETURN '{"reconciliationRequired":true,"officialPeriodEvidence":{}}'::jsonb; END IF;
  RETURN tnm_private.tutor_rank_projection_impl(NULL,v_request,false,true);
END $$;

CREATE FUNCTION tnm_private.tutor_rank_history_reconciliation_required(p_tutor uuid)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
  SELECT coalesce((tnm_private.tutor_rank_current_history_state(p_tutor)->>'reconciliationRequired')::boolean,true);
$$;

CREATE FUNCTION tnm_private.tutor_rank_current_period_evidence(p_tutor uuid)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
  SELECT coalesce(tnm_private.tutor_rank_current_history_state(p_tutor)->'officialPeriodEvidence','{}'::jsonb);
$$;

CREATE FUNCTION tnm_private.tutor_rank_period_evidence_current(p_history uuid)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $$
  SELECT coalesce((SELECT tnm_private.tutor_rank_current_period_evidence(h.tutor_user_id) ? h.event_key
    FROM tnm_private.tutor_rank_history h WHERE h.id=p_history),false);
$$;

REVOKE ALL ON FUNCTION tnm_private.tutor_class_evaluate_impl(uuid,uuid,boolean,boolean),
  tnm_private.tutor_rank_projection_impl(uuid,uuid,boolean,boolean),
  tnm_private.tutor_rank_current_history_state(uuid),tnm_private.tutor_rank_current_period_evidence(uuid),
  tnm_private.tutor_rank_history_reconciliation_required(uuid),tnm_private.tutor_rank_period_evidence_current(uuid)
  FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin,tnm_backend;
COMMIT;
