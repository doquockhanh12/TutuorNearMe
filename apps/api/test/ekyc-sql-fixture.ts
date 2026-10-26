import { readFileSync } from 'node:fs';
const migration = (name: string) => readFileSync(new URL(`../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

// Empty test databases only. Reuse the actual document/account/audit integrity triggers.
export function ekycFixtureSql() {
  const privacy = migration('20261007180000_database_v3_identity_privacy');
  const schema = migration('20261006043000_tutornearme_schema');
  return [
    `DO $$BEGIN FOR i IN 1..4 LOOP
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=(ARRAY['anon','authenticated','service_role','tnm_backend'])[i]) THEN
        EXECUTE format('CREATE ROLE %I', (ARRAY['anon','authenticated','service_role','tnm_backend'])[i]);
      END IF; END LOOP; END$$;
      CREATE SCHEMA tnm_private; GRANT USAGE ON SCHEMA tnm_private TO tnm_backend;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,phone text,phone_confirmed_at timestamptz);
      CREATE TABLE public.users(id uuid PRIMARY KEY,auth_user_id uuid,role varchar(20),status text DEFAULT 'active',
        email text,email_verified_at timestamptz,phone_e164 text,phone_verified_at timestamptz,
        legal_name text,date_of_birth date,identity_verification_status varchar(20) NOT NULL DEFAULT 'unverified',identity_verified_at timestamptz,
        created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
        CHECK(identity_verification_status IN('unverified','pending','verified','rejected')),
        CHECK((identity_verification_status='verified')=(identity_verified_at IS NOT NULL)));
      CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.updated_at:=clock_timestamp(); RETURN NEW; END$$;`,
    privacy.slice(privacy.indexOf('create table public.user_identity_documents ('), privacy.indexOf('-- Move any legacy tutor')),
    privacy.slice(privacy.indexOf('create or replace function public.validate_user_profile_identity_v3()'), privacy.indexOf('-- =========================================================\n-- 2.')),
    schema.slice(schema.indexOf('create table public.audit_logs ('), schema.indexOf('-- =========================================================\n-- 12.')),
    schema.slice(schema.indexOf('create or replace function public.prevent_audit_log_mutation()'), schema.indexOf('-- =========================================================\n-- 13.')),
    migration('20261011150938_idv01_identity_sessions'),
    migration('20261011154226_idv01_backend_integration'),
    migration('20261023170000_regula_ekyc_provider_finalization'),
  ].join('\n');
}
