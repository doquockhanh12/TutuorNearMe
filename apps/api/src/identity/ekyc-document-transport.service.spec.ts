import { describe, expect, it, vi } from 'vitest';
import { EkycDocumentTransportService } from './ekyc-document-transport.service.js';
const verificationId = '44444444-4444-4444-8444-444444444444';
const challengeNonce = '55555555-5555-4555-8555-555555555555';

describe('Document handshake uses private verification and a separate grant service', () => {
  it('creates/renews only transport rights, not a new identity session', async () => {
    const principal = { userId: '11111111-1111-4111-8111-111111111111' };
    const verification = { captureIntent: vi.fn().mockResolvedValue({ verificationId, challengeNonce,
      expiresAt: new Date(Date.now() + 300000).toISOString() }) };
    const grant = { issue: vi.fn().mockResolvedValue({ serviceUrl: 'https://document-upload.example.test',
      httpHeaders: { Authorization: 'Bearer scoped' } }) };
    const service = new EkycDocumentTransportService(verification as never, grant as never);
    expect(await service.start(principal as never, verificationId)).toMatchObject({ serviceUrl: 'https://document-upload.example.test' });
    await service.renew(principal as never, verificationId);
    expect(verification.captureIntent).toHaveBeenCalledTimes(2);
    expect(grant.issue).toHaveBeenCalledTimes(2);
  });
});
