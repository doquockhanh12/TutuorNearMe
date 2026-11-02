-- Admin-connection DB constraint test only; not Auth, runtime-role or Storage proof.
-- Synthetic professional review state, never KYC. Every fixture rolls back.
BEGIN;
SET LOCAL statement_timeout='15s';
DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
  reviewer uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); rejected_doc uuid:=gen_random_uuid();
  denied boolean; checks integer:=0;
BEGIN
  INSERT INTO auth.users(id,aud,role,email) VALUES
    (a,'authenticated','authenticated',a||'@credential-immutability.invalid'),
    (b,'authenticated','authenticated',b||'@credential-immutability.invalid');
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,role) VALUES
    (u,a,'Synthetic Tutor','Synthetic Tutor','tutor'),
    (reviewer,b,'Synthetic Reviewer','Synthetic Reviewer','admin');
  INSERT INTO public.tutor_profiles(id,user_id) VALUES(t,u);
  INSERT INTO public.tutor_verification_documents(id,tutor_id,document_type,storage_key,mime_type,size_bytes,sha256)
    VALUES(d,t,'certificate','synthetic-review-only/'||d,'application/pdf',128,repeat('a',64));
  UPDATE public.tutor_verification_documents SET status='verified',reviewed_by=reviewer,
    reviewed_at=clock_timestamp(),verified_at=clock_timestamp(),verification_method='synthetic_professional_review' WHERE id=d;
  denied:=false;
  BEGIN UPDATE public.tutor_verification_documents SET issuer='changed' WHERE id=d;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Verified credential mutation accepted'; END IF; checks:=checks+1;
  denied:=false;
  BEGIN DELETE FROM public.tutor_verification_documents WHERE id=d;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Direct verified credential delete accepted'; END IF; checks:=checks+1;
  PERFORM set_config('tnm.actor_user_id',u::text,true);
  IF tnm_private.tutor_credential_command('remove',d,gen_random_uuid(),'{}')->>'status'<>'deletion_requested' THEN
    RAISE EXCEPTION 'Verified controlled removal not accepted'; END IF; checks:=checks+1;
  denied:=false;
  BEGIN PERFORM tnm_private.tutor_credential_command('intent',NULL,gen_random_uuid(),
    jsonb_build_object('documentType','degree','fileName','synthetic.pdf','mimeType','application/pdf','sizeBytes',128,'replacesDocumentId',d));
  EXCEPTION WHEN SQLSTATE 'TC004' THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Verified replacement accepted'; END IF; checks:=checks+1;
  INSERT INTO public.tutor_verification_documents(id,tutor_id,document_type,storage_key,mime_type,size_bytes,sha256)
    VALUES(rejected_doc,t,'certificate','synthetic-rejected-only/'||rejected_doc,'application/pdf',128,repeat('b',64));
  UPDATE public.tutor_verification_documents SET status='rejected',rejection_reason='Synthetic rollback fixture' WHERE id=rejected_doc;
  IF tnm_private.tutor_credential_command('remove',rejected_doc,gen_random_uuid(),'{}')->>'status'<>'deletion_requested' THEN
    RAISE EXCEPTION 'Rejected credential removal not accepted'; END IF; checks:=checks+1;
  IF EXISTS(SELECT 1 FROM public.users WHERE id IN(u,reviewer) AND identity_verification_status<>'unverified') THEN
    RAISE EXCEPTION 'KYC fixture unexpectedly modified'; END IF;
  PERFORM set_config('credential_immutability.passed',checks::text,true);
END $$;
SELECT current_setting('credential_immutability.passed')::integer AS passed_checks;
ROLLBACK;
