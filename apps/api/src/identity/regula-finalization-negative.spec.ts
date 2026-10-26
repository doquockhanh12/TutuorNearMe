import { describe, expect, it } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ekycFixture, owner, verification, docId, faceId } from '../../test/ekyc-service-fixture.js';
describe('Regula negative orchestration, no real provider/database integration claim', () => {
  it('does not call providers when owner/session lookup is missing', async () => {
    const f = await ekycFixture(); f.run.mockRejectedValueOnce(new NotFoundException());
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toMatchObject({ status: 404 });
    expect(f.document.verify).not.toHaveBeenCalled();
  });
  it.each(['expired','cancelled','submitted'])('preserves SQL rejection of an unavailable %s session', async () => {
    const f = await ekycFixture(); f.run.mockRejectedValueOnce(new ConflictException());
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toMatchObject({ status: 409 });
    expect(f.document.verify).not.toHaveBeenCalled();
  });
  it.each(['document','face'] as const)('does not classify %s provider failure as a low face score', async provider => {
    const f = await ekycFixture(), original = new Error('provider unavailable');
    f[provider].verify.mockRejectedValueOnce(original);
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toBe(original);
    expect(f.evidence.prepare).not.toHaveBeenCalled();
    expect(f.query.mock.calls.some(call => call[0].join('').includes('ekyc_finalize'))).toBe(false);
  });
  it('high similarity cannot override an invalid NFC or liveness proof', async () => {
    const f = await ekycFixture(); f.face.verify.mockResolvedValueOnce({ similarity: 100, livenessPassed: false, bindingPassed: true, chipPortraitBase64: 'synthetic-fixture', evidenceSha256: 'b'.repeat(64) });
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toMatchObject({ status: 422 });
    expect(f.evidence.prepare).not.toHaveBeenCalled();
  });
  it('cleanup failure never masks an uncertain finalization outcome', async () => {
    const f = await ekycFixture(); f.state.failFinalize = true; f.state.failRelease = true;
    await expect(f.service.submit(owner, verification, docId, faceId)).rejects.toThrow('database outcome unknown');
  });
  it('cannot mark complete or bind a reference when provider verification fails', async () => {
    const f = await ekycFixture(); f.document.verify.mockRejectedValueOnce(new Error('unverified'));
    await expect(f.service.completeCapture(owner, verification, 'document', docId)).rejects.toThrow();
    expect(f.query).toHaveBeenCalledTimes(1);
  });
});
