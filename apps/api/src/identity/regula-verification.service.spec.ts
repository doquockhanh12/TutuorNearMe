import { describe, expect, it } from 'vitest';
import { ekycFixture, owner, verification, docId, faceId, nonce } from '../../test/ekyc-service-fixture.js';
describe('Regula orchestration with explicit provider/DB doubles, offline only', () => {
  it('refuses finalization unless enabled', async () => {
    const f = await ekycFixture(false);
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toMatchObject({ status: 503 });
    expect(f.query).not.toHaveBeenCalled();
  });
  it('rejects malformed references before database/provider access', async () => {
    const f = await ekycFixture();
    await expect(f.service.submit(owner, verification, 'fake', faceId)).rejects.toMatchObject({ status: 400 });
    expect(f.query).not.toHaveBeenCalled();
  });
  it.each([[94,'verified','AUTO_APPROVED'],[82,'pending_review','MANUAL_REVIEW_REQUIRED'],[74.99,'retry_required','RETRY_REQUIRED']] as const)('routes server score%s through decision and atomic finalizer', async (similarity, status, decision) => {
    const f = await ekycFixture(); f.face.verify.mockResolvedValueOnce({ similarity, livenessPassed: true, bindingPassed: true, chipPortraitBase64: 'synthetic-fixture', evidenceSha256: 'b'.repeat(64) });
    await expect(f.service.submit(owner, verification, docId, faceId)).resolves.toMatchObject({ status, decision });
    expect(f.document.verify).toHaveBeenCalledWith(docId, nonce);
    expect(f.face.verify).toHaveBeenCalledWith(faceId, nonce, 'synthetic-fixture');
    const finalize = f.query.mock.calls.find(call => call[0].join('').includes('ekyc_finalize'))!;
    const payload = JSON.parse(String(finalize[4]));
    expect(payload).toMatchObject({ decision, similarityPercent: similarity, checks: { nfc: true, liveness: true, binding: true } });
    expect(payload.evidenceDigest).toMatch(/^[a-f0-9]{64}$/);
  });
  it('replays a committed result without provider calls or uploading evidence twice', async () => {
    const f = await ekycFixture(); f.state.replay = true;
    await expect(f.service.submit(owner, verification, docId, faceId)).resolves.toMatchObject({ status: 'verified' });
    expect(f.document.verify).not.toHaveBeenCalled(); expect(f.evidence.prepare).not.toHaveBeenCalled();
  });
  it('canonicalizes UUID spelling before encrypted storage and the finalization RPC', async () => {
    const f = await ekycFixture(); const id = 'ABCDEFAB-1234-4123-8123-ABCDEFABCDEF';
    await f.service.submit(owner, id, docId, faceId);
    expect(f.evidence.prepare.mock.calls[0][1]).toBe(id.toLowerCase());
    const finalize = f.query.mock.calls.find(call => call[0].join('').includes('ekyc_finalize'))!;
    expect(finalize[2]).toBe(id.toLowerCase());
  });
  it('requires valid current server proof before marking capture complete', async () => {
    const f = await ekycFixture();
    await expect(f.service.completeCapture(owner, verification, 'document', docId)).resolves.toMatchObject({ completed: true, verified: false });
    const calls = f.query.mock.calls.map(call => call[0].join(''));
    expect(calls[0]).toContain('ekyc_capture_read'); expect(calls[1]).toContain('ekyc_bind_transaction'); expect(calls[2]).toContain('ekyc_capture_complete');
  });
  it('returns only HTTPS application gateway configuration, never provider credentials', async () => {
    const f = await ekycFixture();
    // Document grant is issued by EkycDocumentTransportService, not the Face verification path.
    expect(f.service.faceGatewayOrigin()).toBe('https://app.example.test');
  });
  it('does not auto-approve or queue manual approval when independent anti-cloning proof is missing', async () => {
    const f = await ekycFixture();
    f.nfc.authenticatedDocument.mockResolvedValueOnce({ portraitBase64: 'PA-verified-fixture', documentChecksPassed: true,
      nfcAuthenticated: false, documentDataConsistent: true, evidenceSha256: 'a'.repeat(64) });
    await expect(f.service.submit(owner, verification, docId, faceId)).resolves.toMatchObject({ status: 'retry_required' });
    const call = f.query.mock.calls.find(call => call[0].join('').includes('ekyc_finalize'))!;
    expect(JSON.parse(String(call[4])).checks.nfc).toBe(false);
  });
  it('requires explicit Face consent before processing the authenticated chip portrait', async () => {
    const f = await ekycFixture();
    await expect(f.service.startFaceCapture(owner, verification, false)).rejects.toMatchObject({ status: 400 });
    expect(f.nfc.authenticatedDocument).not.toHaveBeenCalled();
  });
});
