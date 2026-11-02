-- Embedded PostgreSQL dependency fixture only. Never apply to Cloud/local application DB.
-- Combined with the real credential predecessor migrations, it exercises the media SQL.
-- It does not represent a complete production schema or establish Storage behavior.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE tnm_backend;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE SCHEMA tnm_private;
GRANT USAGE ON SCHEMA public,tnm_private TO tnm_backend;
CREATE TABLE auth.users(id uuid PRIMARY KEY,aud text,role text,email text,raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz,updated_at timestamptz);
CREATE TABLE public.users(id uuid PRIMARY KEY,auth_user_id uuid,full_name text,display_name text,role text,status text DEFAULT 'active',identity_verification_status text DEFAULT 'unverified',legal_name text,date_of_birth date,identity_verified_at timestamptz);
CREATE TABLE public.user_identity_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES public.users(id),document_type text,storage_key text,document_number_ciphertext bytea,document_number_hash bytea,encryption_key_version integer,extracted_legal_name text,extracted_date_of_birth date,mime_type text,size_bytes bigint,sha256 text,verification_status text,verification_method text,verified_by uuid,verified_at timestamptz);
CREATE TABLE public.tutor_profiles(id uuid PRIMARY KEY,user_id uuid REFERENCES public.users(id),moderation_status text DEFAULT 'pending');
CREATE TABLE public.tutor_verification_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tutor_id uuid REFERENCES public.tutor_profiles(id),document_type varchar(40),storage_key text,issuer text,mime_type text,size_bytes bigint,sha256 text,status text DEFAULT 'pending',created_at timestamptz DEFAULT now());
CREATE TABLE public.audit_logs(actor_user_id uuid,action text,entity_type text,entity_id uuid,correlation_id uuid,metadata jsonb);
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipient_id uuid,type text,title text,body text);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid,bucket_id text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.guard_tutor_credential_mutation_v3() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER tutor_verification_documents_guard_v3_trg BEFORE UPDATE OR DELETE ON public.tutor_verification_documents FOR EACH ROW EXECUTE FUNCTION public.guard_tutor_credential_mutation_v3();
