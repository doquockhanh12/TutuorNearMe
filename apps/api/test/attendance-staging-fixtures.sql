-- Authorized synthetic trusted states only; this is not evidence of real KYC.
-- Execute only on gxplhjprdiomwdrmjwge. Never disables any constraint/trigger.
BEGIN;
DO $$
DECLARE fixture jsonb; u uuid; role_name text; run text:='attendance-1794052973223-0d6c8ea3';
BEGIN
 FOR fixture IN SELECT value FROM jsonb_array_elements('[{"id":"1baac0d2-a9e4-43fe-9198-38357c27a7dd","auth":"d7639bd4-1391-48f5-8507-40a2d6eee8b8","role":"tutor"},{"id":"02550408-ce9f-4647-8def-a4e610537e6f","auth":"5cd01005-d067-44d2-a147-e353dd4bb6df","role":"learner"},{"id":"bb984c01-35e5-4665-b9dd-6096754d8101","auth":"3af140b7-4d1b-4464-a6b5-43b2b0008fae","role":"admin"},{"id":"173f6bf0-4f54-4071-ab64-30982cf200a7","auth":"1f990436-8946-4162-83cb-f8214312c559","role":"outsider"}]') LOOP
  u:=(fixture->>'id')::uuid;role_name:=CASE WHEN fixture->>'role'='outsider' THEN 'tutor' ELSE fixture->>'role' END;
  INSERT INTO public.users(id,auth_user_id,full_name,display_name,email,role,metadata)
   VALUES(u,(fixture->>'auth')::uuid,'Synthetic Attendance '||(fixture->>'role'),'Synthetic Attendance '||(fixture->>'role'),
   'tnm-'||run||'-'||(fixture->>'role')||'@example.test',role_name,jsonb_build_object('fixture_namespace',run,'synthetic',true)) ON CONFLICT(id) DO NOTHING;
  IF role_name='tutor' THEN INSERT INTO public.tutor_profiles(user_id,moderation_status) VALUES(u,'approved') ON CONFLICT(user_id) DO NOTHING;
  ELSIF role_name='learner' THEN INSERT INTO public.learner_profiles(user_id) VALUES(u) ON CONFLICT(user_id) DO NOTHING; END IF;
 END LOOP;
 INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,document_number_hash,encryption_key_version,
  extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_by,verified_at)
 SELECT id,'other','synthetic-no-physical-document/'||run||'/'||id,convert_to('SYNTHETIC TRUSTED STATE NOT AN IDENTITY DOCUMENT','UTF8'),sha256(convert_to(id::text,'UTF8')),1,
  full_name,'1995-01-01','application/octet-stream',1,repeat('0',64),'verified','admin','bb984c01-35e5-4665-b9dd-6096754d8101',clock_timestamp()
 FROM public.users WHERE metadata->>'fixture_namespace'=run AND role IN('learner','tutor') AND identity_verification_status<>'verified';
 INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT id FROM public.users WHERE metadata->>'fixture_namespace'=run AND role IN('learner','tutor') ON CONFLICT DO NOTHING;
 INSERT INTO public.audit_logs(action,entity_type,entity_id,metadata) SELECT 'sandbox.fixture.trusted_authorization','users',id,
  jsonb_build_object('namespace',run,'synthetic',true,'real_kyc_proven',false) FROM public.users WHERE metadata->>'fixture_namespace'=run;
END $$;
COMMIT;
SELECT count(*) n FROM public.users WHERE metadata->>'fixture_namespace'='attendance-1794052973223-0d6c8ea3';
