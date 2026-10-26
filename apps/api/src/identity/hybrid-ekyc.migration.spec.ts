import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const sql = readFileSync(new URL('../../../../supabase/migrations/20261025120451_hybrid_ekyc_independent_nfc.sql', import.meta.url), 'utf8');

describe('Hybrid migration source safeguards (not executed SQL or DB evidence)', () => {
  it('denies direct access to encrypted NFC bundles and binds the owner/session', () => {
    expect(sql).toContain('FOREIGN KEY(session_id,user_id)');
    expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON tnm_private.ekyc_nfc_captures FROM PUBLIC,anon,authenticated,tnm_backend');
    expect(sql).toContain('SECURITY DEFINER SET search_path=pg_catalog');
    expect(sql).not.toMatch(/GRANT (?:ALL|SELECT|INSERT|UPDATE).*ekyc_nfc_captures/i);
  });
  it('keeps one-use challenges, stable receipts and server-clock expiry under row locks', () => {
    expect(sql).toContain('UNIQUE(user_id,operation_id)');
    expect(sql).toContain('n.operation_id=p_op AND n.input_digest=p_digest');
    expect(sql).toContain('n.expires_at<=clock_timestamp()');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('Chip evidence replacement forbidden');
  });
  it('blocks direct/manual verification without PA and an independently verified AA or CA', () => {
    expect(sql).toContain("NEW.status IN('verified','pending_review')");
    expect(sql).toContain("coalesce(proof->>'pa','')<>'passed'");
    expect(sql).toContain("coalesce(proof->>'aa','')='passed' OR coalesce(proof->>'ca','')='passed'");
    expect(sql).toContain('Independent anti-cloning proof required');
    expect(sql).toContain("THEN ''RETRY_REQUIRED'' WHEN v_score>=v_policy.auto_threshold");
  });
  it('records Face consent and deletes expired ciphertext without deleting audit/history', () => {
    expect(sql).toContain('ekyc.face.consent.recorded');
    expect(sql).toContain('face_consent_at IS NOT NULL');
    expect(sql).toContain('SET sealed=NULL,purged_at=clock_timestamp()');
    expect(sql).not.toMatch(/DELETE FROM|TRUNCATE|DROP SCHEMA/i);
  });
});
