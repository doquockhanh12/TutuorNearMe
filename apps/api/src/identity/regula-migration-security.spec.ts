import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = readFileSync(
  resolve(process.cwd(), '../../supabase/migrations/20261023170000_regula_ekyc_provider_finalization.sql'),
  'utf8',
);

describe('Regula finalization migration security contract (offline)', () => {
  it('uses one global transaction namespace across phases, users and sessions', () => {
    expect(migration).toMatch(/transaction_id uuid PRIMARY KEY/i);
    expect(migration).toMatch(/UNIQUE\(session_id,phase\)/i);
    expect(migration).toMatch(/evidence_digest text UNIQUE/i);
  });
  it('locks the owner and session before making changes', () => {
    expect(migration).toMatch(/FROM public\.users[\s\S]*?FOR UPDATE/i);
    expect(migration).toMatch(/FROM public\.identity_verification_sessions[\s\S]*?FOR UPDATE/i);
    expect(migration).toMatch(/expires_at\s*<=\s*clock_timestamp\(\)/i);
  });
  it('does not expose transaction evidence to ordinary roles', () => {
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/i);
    expect(migration).toMatch(/FORCE ROW LEVEL SECURITY/i);
    expect(migration).toMatch(/REVOKE ALL ON tnm_private\.%I/i);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION tnm_private\.complete_regula_ekyc/i);
  });
  it('keeps legacy finalization closed and provisions encrypted documents through the new atomic workflow', () => {
    expect(migration).toContain("RAISE EXCEPTION 'KYC_DOCUMENT_PROVISIONING_REQUIRED'");
    expect(migration).toMatch(/complete_regula_ekyc\(uuid,uuid,uuid,uuid,text\) FROM PUBLIC,anon,authenticated,service_role,tnm_backend/);
    expect(migration).toMatch(/INSERT INTO public\.user_identity_documents\(user_id,document_type,storage_key,document_number_ciphertext,document_number_hash/);
    expect(migration).toMatch(/INSERT INTO tnm_private\.ekyc_decisions/);
    expect(migration).not.toMatch(/DROP TRIGGER/i);
  });
  it('bounds expired object work and keeps original evidence metadata after purge', () => {
    expect(migration).toContain("p_limit NOT BETWEEN 1 AND 20");
    expect(migration).toContain("WHERE purged_at IS NULL AND retention_until<=clock_timestamp()");
    expect(migration).toContain("(to_jsonb(NEW)-'purged_at')=(to_jsonb(OLD)-'purged_at')");
    expect(migration).toContain("'ekyc.evidence.purged'");
    expect(migration).not.toMatch(/DELETE FROM (?:public\.user_identity_documents|tnm_private\.ekyc_review_evidence)/i);
  });
});
