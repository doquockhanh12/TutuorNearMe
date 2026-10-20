-- V3 admission is durable; private tables have no client or direct backend DML grants.
CREATE TABLE tnm_private.scheduling_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id),
 opened_at timestamptz NOT NULL,
 closes_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease_token uuid,
 lease_until timestamptz,
 retry_after timestamptz NOT NULL DEFAULT '-infinity',
 result jsonb,
 error_code text,
 CHECK(closes_at=opened_at+interval '1 second'),
 CHECK((status='processing')=(lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX scheduling_batches_tutor_fcfs ON tnm_private.scheduling_batches(tutor_id,opened_at,id) WHERE status IN ('queued','processing');
CREATE TABLE tnm_private.scheduling_candidates (
 request_id uuid PRIMARY KEY REFERENCES public.tutoring_requests(id),
 batch_id uuid NOT NULL REFERENCES tnm_private.scheduling_batches(id),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 operation_id uuid NOT NULL,
 arrived_at timestamptz NOT NULL,
 UNIQUE(actor_id,operation_id)
);
CREATE INDEX scheduling_candidates_batch ON tnm_private.scheduling_candidates(batch_id,arrived_at,request_id);
ALTER TABLE tnm_private.scheduling_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE tnm_private.scheduling_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tnm_private.scheduling_batches,tnm_private.scheduling_candidates FROM PUBLIC,anon,authenticated,tnm_backend;

CREATE FUNCTION tnm_private.scheduling_receipt(p_request uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('requestId',c.request_id,'batchId',b.id,'openedAt',b.opened_at,'closesAt',b.closes_at,
  'status',b.status,'winnerIds',b.result->'winnerIds','errorCode',b.error_code)
 FROM tnm_private.scheduling_candidates c JOIN tnm_private.scheduling_batches b ON b.id=c.batch_id WHERE c.request_id=p_request
$$;

CREATE FUNCTION tnm_private.enqueue_scheduling_candidate(p_actor uuid,p_request uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tutoring_requests%ROWTYPE;v_tutor_user uuid;v_now timestamptz;b tnm_private.scheduling_batches%ROWTYPE;c tnm_private.scheduling_candidates%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_operation IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
  THEN RAISE EXCEPTION 'Scheduling actor binding required' USING ERRCODE='TS001'; END IF;
 r:=tnm_private.request_tuition_lock(p_request,true);
 SELECT user_id INTO v_tutor_user FROM public.tutor_profiles WHERE id=r.tutor_id;
 IF (r.source_type='direct' AND p_actor IS DISTINCT FROM v_tutor_user)
  OR (r.source_type IN ('class_application','chat_offer') AND p_actor IS DISTINCT FROM r.learner_id)
  OR r.source_type NOT IN ('direct','class_application','chat_offer')
  THEN RAISE EXCEPTION 'Scheduling acceptance owner required' USING ERRCODE='TS001'; END IF;
 SELECT * INTO c FROM tnm_private.scheduling_candidates WHERE actor_id=p_actor AND operation_id=p_operation;
 IF FOUND AND c.request_id<>p_request THEN RAISE EXCEPTION 'Scheduling operation reused' USING ERRCODE='TS002'; END IF;
 SELECT * INTO c FROM tnm_private.scheduling_candidates WHERE request_id=p_request;
 IF FOUND THEN
  IF c.actor_id<>p_actor OR c.operation_id<>p_operation THEN RAISE EXCEPTION 'Scheduling request already enqueued with another operation' USING ERRCODE='TS002'; END IF;
  RETURN tnm_private.scheduling_receipt(p_request);
 END IF;
 IF r.status<>'pending' THEN RAISE EXCEPTION 'Only pending requests enter scheduling' USING ERRCODE='TS003'; END IF;
 PERFORM tnm_private.assert_request_tuition_reserved(p_request);
 IF NOT EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=p_request)
  OR EXISTS(SELECT 1 FROM public.request_schedule_slots WHERE request_id=p_request AND (status<>'proposed' OR starts_at<=clock_timestamp()))
  THEN RAISE EXCEPTION 'Future proposed schedule required' USING ERRCODE='TS003'; END IF;
 -- The tuition lock above holds the tutor row, serializing admissions across processes.
 v_now:=clock_timestamp();
 SELECT * INTO b FROM tnm_private.scheduling_batches WHERE tutor_id=r.tutor_id AND status='queued'
  AND opened_at<=v_now AND v_now<closes_at ORDER BY opened_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO tnm_private.scheduling_batches(tutor_id,opened_at,closes_at)
   VALUES(r.tutor_id,v_now,v_now+interval '1 second') RETURNING * INTO b;
 END IF;
 INSERT INTO tnm_private.scheduling_candidates(request_id,batch_id,actor_id,operation_id,arrived_at)
  VALUES(p_request,b.id,p_actor,p_operation,v_now);
 RETURN tnm_private.scheduling_receipt(p_request);
END $$;

CREATE FUNCTION tnm_private.scheduling_candidate_status(p_actor uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_actor IS NULL OR current_setting('tnm.actor_user_id',true) IS DISTINCT FROM p_actor::text
  OR NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates WHERE request_id=p_request AND actor_id=p_actor)
  THEN RAISE EXCEPTION 'Scheduling candidate not found' USING ERRCODE='TS001'; END IF;
 RETURN tnm_private.scheduling_receipt(p_request);
END $$;

CREATE FUNCTION tnm_private.claim_scheduling_batch() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b tnm_private.scheduling_batches%ROWTYPE;v_now timestamptz:=clock_timestamp();
BEGIN
 -- A crashed third attempt is terminal; its failure never authorizes a booking.
 UPDATE tnm_private.scheduling_batches SET status='failed',lease_token=NULL,lease_until=NULL,error_code='WORKER_LEASE_EXPIRED'
  WHERE status='processing' AND lease_until<=v_now AND attempts>=3;
 SELECT * INTO b FROM tnm_private.scheduling_batches q
  WHERE q.closes_at<=v_now AND q.retry_after<=v_now AND q.attempts<3
   AND (q.status='queued' OR (q.status='processing' AND q.lease_until<=v_now))
   AND NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_batches older WHERE older.tutor_id=q.tutor_id
    AND older.status IN ('queued','processing') AND (older.opened_at,older.id)<(q.opened_at,q.id))
  ORDER BY q.opened_at,q.id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE tnm_private.scheduling_batches SET status='processing',attempts=attempts+1,lease_token=gen_random_uuid(),
  lease_until=v_now+interval '30 seconds' WHERE id=b.id RETURNING * INTO b;
 RETURN jsonb_build_object('id',b.id,'tutorId',b.tutor_id,'leaseToken',b.lease_token,'attempt',b.attempts,
  'members',(SELECT jsonb_agg(jsonb_build_object('requestId',request_id,'actorId',actor_id,'operationId',operation_id)
   ORDER BY arrived_at,request_id) FROM tnm_private.scheduling_candidates WHERE batch_id=b.id));
END $$;

CREATE FUNCTION tnm_private.assert_scheduling_lease(p_batch uuid,p_lease uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b tnm_private.scheduling_batches%ROWTYPE;
BEGIN
 SELECT * INTO b FROM tnm_private.scheduling_batches WHERE id=p_batch FOR UPDATE;
 IF NOT FOUND OR b.status<>'processing' OR b.lease_token IS DISTINCT FROM p_lease OR b.lease_until<=clock_timestamp()
  THEN RAISE EXCEPTION 'Scheduling lease stale' USING ERRCODE='TS004'; END IF;
 IF EXISTS(SELECT 1 FROM tnm_private.scheduling_batches older WHERE older.tutor_id=b.tutor_id
  AND older.status IN ('queued','processing') AND (older.opened_at,older.id)<(b.opened_at,b.id))
  THEN RAISE EXCEPTION 'Earlier scheduling batch unfinished' USING ERRCODE='TS004'; END IF;
END $$;

CREATE FUNCTION tnm_private.complete_scheduling_batch(p_batch uuid,p_lease uuid,p_result jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM tnm_private.assert_scheduling_lease(p_batch,p_lease);
 IF p_result->>'provenOptimal' IS DISTINCT FROM 'true' OR jsonb_typeof(p_result->'winnerIds') IS DISTINCT FROM 'array'
  OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_result->'winnerIds') w(id)
   WHERE NOT EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates c JOIN public.tutoring_requests r ON r.id=c.request_id
    WHERE c.batch_id=p_batch AND c.request_id::text=w.id AND r.status='accepted'))
  OR EXISTS(SELECT 1 FROM tnm_private.scheduling_candidates c JOIN public.tutoring_requests r ON r.id=c.request_id
   WHERE c.batch_id=p_batch AND r.status='accepted' AND NOT (p_result->'winnerIds' ? c.request_id::text))
  THEN RAISE EXCEPTION 'Proven fully committed batch result required' USING ERRCODE='TS005'; END IF;
 UPDATE tnm_private.scheduling_batches SET status='completed',result=p_result,error_code=NULL,lease_token=NULL,lease_until=NULL WHERE id=p_batch;
END $$;

CREATE FUNCTION tnm_private.retry_scheduling_batch(p_batch uuid,p_lease uuid,p_error text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE tnm_private.scheduling_batches SET status=CASE WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,
  error_code=left(p_error,80),lease_token=NULL,lease_until=NULL,retry_after=clock_timestamp()+interval '1 second'
  WHERE id=p_batch AND status='processing' AND lease_token=p_lease;
END $$;

REVOKE ALL ON FUNCTION tnm_private.scheduling_receipt(uuid),tnm_private.enqueue_scheduling_candidate(uuid,uuid,uuid),
 tnm_private.scheduling_candidate_status(uuid,uuid),tnm_private.claim_scheduling_batch(),tnm_private.assert_scheduling_lease(uuid,uuid),
 tnm_private.complete_scheduling_batch(uuid,uuid,jsonb),tnm_private.retry_scheduling_batch(uuid,uuid,text) FROM PUBLIC,anon,authenticated,tnm_backend;
GRANT EXECUTE ON FUNCTION tnm_private.enqueue_scheduling_candidate(uuid,uuid,uuid),tnm_private.scheduling_candidate_status(uuid,uuid),
 tnm_private.claim_scheduling_batch(),tnm_private.assert_scheduling_lease(uuid,uuid),tnm_private.complete_scheduling_batch(uuid,uuid,jsonb),
 tnm_private.retry_scheduling_batch(uuid,uuid,text) TO tnm_backend;
