-- Auth V5 read-only inventory (not a pgTAP suite). Run only on gxplhjprdiomwdrmjwge via the
-- explicitly selected Staging SQL connection. Emits schema/counts/digests,
-- never credential values, contact values, tokens or personal identity data.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
WITH account_fks AS (
  SELECT ns.nspname AS schema_name,c.relname AS table_name,k.conname AS constraint_name,
         pg_get_constraintdef(k.oid) AS definition,k.convalidated AS validated
  FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
  JOIN pg_namespace ns ON ns.oid=c.relnamespace
  WHERE k.contype='f' AND k.confrelid='public.users'::regclass
), identity_functions AS (
  SELECT ns.nspname AS schema_name,p.oid::regprocedure::text AS signature
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
  WHERE ns.nspname IN('public','tnm_private') AND p.prokind='f'
    AND (p.prosrc LIKE '%auth_user_id%' OR p.prosrc LIKE '%auth.users%'
      OR p.prosrc LIKE '%auth.identities%' OR p.prosrc LIKE '%auth.uid()%')
), account_policies AS (
  SELECT schemaname,tablename,policyname,roles,cmd,qual,with_check
  FROM pg_policies
  WHERE schemaname IN('public','tnm_private','storage')
    AND (tablename IN('users','app_session_bindings','app_session_generation',
      'app_session_user_barriers','user_identity_documents','objects')
      OR coalesce(qual,'')||coalesce(with_check,'') SIMILAR TO '%(auth.uid|auth_user_id|auth.jwt)%')
), unbalanced AS (
  SELECT t.id FROM public.ledger_transactions t
  LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
  WHERE t.status='posted' GROUP BY t.id
  HAVING count(e.id)<2 OR sum(e.amount_minor)<>0
)
SELECT jsonb_build_object(
  'schemaVersion',1,
  'capturedAt',clock_timestamp(),
  'databaseVersion',version(),
  'latestMigration',(SELECT max(version) FROM supabase_migrations.schema_migrations),
  'accounts',(SELECT jsonb_build_object(
    'count',count(*),'authUidCount',count(DISTINCT auth_user_id),
    'missingAuthOwner',count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM auth.users a WHERE a.id=u.auth_user_id)),
    'mappingDigest',encode(sha256(convert_to(coalesce(string_agg(id::text||auth_user_id::text||role||status,'|' ORDER BY id),''),'UTF8')),'hex')
  ) FROM public.users u),
  'roleCounts',(SELECT jsonb_object_agg(role,n) FROM(SELECT role,count(*) n FROM public.users GROUP BY role)x),
  'credentialReadiness',(SELECT jsonb_build_object(
    'learnerTutorAccounts',count(*),
    'confirmedEmail',count(*) FILTER(WHERE a.email_confirmed_at IS NOT NULL),
    'confirmedPhone',count(*) FILTER(WHERE a.phone_confirmed_at IS NOT NULL),
    'passwordPresent',count(*) FILTER(WHERE a.encrypted_password IS NOT NULL AND a.encrypted_password<>''),
    'accountEmailNotPrimary',count(*) FILTER(WHERE u.email IS NOT NULL AND lower(u.email) IS DISTINCT FROM lower(a.email)),
    'accountPhoneNotPrimary',count(*) FILTER(WHERE u.phone_e164 IS NOT NULL AND u.phone_e164 IS DISTINCT FROM '+'||ltrim(a.phone,'+'))
  ) FROM public.users u JOIN auth.users a ON a.id=u.auth_user_id WHERE u.role IN('learner','tutor')),
  'providers',(SELECT jsonb_object_agg(provider,n) FROM(SELECT provider,count(*) n FROM auth.identities GROUP BY provider)x),
  'facebookUidDuplicates',(SELECT count(*) FROM(SELECT user_id FROM auth.identities WHERE provider='facebook' GROUP BY user_id HAVING count(*)>1)x),
  'foreignKeys',(SELECT coalesce(jsonb_agg(to_jsonb(account_fks) ORDER BY schema_name,table_name,constraint_name),'[]') FROM account_fks),
  'policies',(SELECT coalesce(jsonb_agg(to_jsonb(account_policies) ORDER BY schemaname,tablename,policyname),'[]') FROM account_policies),
  'identityDependentFunctions',(SELECT coalesce(jsonb_agg(to_jsonb(identity_functions) ORDER BY schema_name,signature),'[]') FROM identity_functions),
  'accountIndexes',(SELECT jsonb_agg(jsonb_build_object('name',indexname,'definition',indexdef) ORDER BY indexname) FROM pg_indexes WHERE schemaname='public' AND tablename='users'),
  'sessionBindingColumns',(SELECT jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='app_session_bindings'),
  'ledger',jsonb_build_object(
    'transactions',(SELECT count(*) FROM public.ledger_transactions),
    'entries',(SELECT count(*) FROM public.ledger_entries),
    'entriesDigest',(SELECT encode(sha256(convert_to(coalesce(string_agg(to_jsonb(e)::text,'|' ORDER BY id),''),'UTF8')),'hex') FROM public.ledger_entries e),
    'unbalancedPosted',(SELECT count(*) FROM unbalanced)),
  'lessonOwnershipDigest',(SELECT encode(sha256(convert_to(coalesce(string_agg(id::text||tutor_id::text||learner_id::text||starts_at::text||ends_at::text||fee_per_session_minor::text,'|' ORDER BY id),''),'UTF8')),'hex') FROM public.lessons),
  'identityOwnershipDigest',(SELECT encode(sha256(convert_to(coalesce(string_agg(id::text||user_id::text||storage_key||verification_status,'|' ORDER BY id),''),'UTF8')),'hex') FROM public.user_identity_documents),
  'auditCount',(SELECT count(*) FROM public.audit_logs)
) AS auth_v5_preflight;
COMMIT;
