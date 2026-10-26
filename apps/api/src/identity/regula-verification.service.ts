import { BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';
import { EkycDbService } from './ekyc-db.service.js';
import { EkycDecisionService, type EkycPolicy } from './ekyc-decision.service.js';
import { EkycEvidenceService } from './ekyc-evidence.service.js';
import { RegulaDocumentService } from './regula-document.service.js';
import { RegulaFaceService } from './regula-face.service.js';
import { NfcVerificationService } from './nfc-verification.service.js';

type Phase = 'document' | 'face';
interface Capture { verificationId: string; challengeNonce: string; expiresAt: string; docTransactionId?: string; faceTransactionId?: string }
interface Submission extends Capture { leaseToken: string; policy: EkycPolicy; result?: Record<string, unknown> }

@Injectable()
export class RegulaVerificationService {
  private readonly logger = new Logger('RegulaVerification');
  constructor(private readonly db: EkycDbService, private readonly document: RegulaDocumentService,
    private readonly face: RegulaFaceService, private readonly decision: EkycDecisionService,
    private readonly evidence: EkycEvidenceService, private readonly config: ConfigService,
    private readonly nfc: NfcVerificationService) {}

  faceGatewayOrigin() {
    let url: URL;
    try { url = new URL(this.config.get<string>('EKYC_PUBLIC_GATEWAY_URL') ?? ''); } catch { throw new ServiceUnavailableException({ code: 'KYC_MOBILE_GATEWAY_NOT_CONFIGURED', message: 'Secure mobile verification gateway is not configured' }); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new ServiceUnavailableException({ code: 'KYC_MOBILE_GATEWAY_NOT_CONFIGURED', message: 'Secure mobile verification gateway is not configured' });
    }
    return url.origin;
  }

  async startFaceCapture(userId: string, verificationId: string, consentAcknowledged: boolean) {
    verificationId = verificationId.toLowerCase();
    if (consentAcknowledged !== true) {
      throw new BadRequestException({ code: 'FACE_CONSENT_REQUIRED', message: 'Face processing consent is required' });
    }
    await this.nfc.authenticatedDocument(userId, verificationId);
    await this.db.run(userId, tx => tx.$executeRaw`SELECT tnm_private.ekyc_face_consent(${userId}::uuid,${verificationId}::uuid)`);
    const capture = await this.captureIntent(userId, verificationId, 'face');
    return { ...capture, serviceUrl: this.faceGatewayOrigin(), httpHeaders: { 'X-Kyc-Verification-Id': verificationId } };
  }

  async captureIntent(userId: string, verificationId: string, phase: Phase) {
    return this.db.run(userId, async tx => {
      if (phase === 'face') await tx.$executeRaw`SELECT tnm_private.ekyc_nfc_face_ready(${userId}::uuid,${verificationId}::uuid)`;
      const [row] = await tx.$queryRaw<Array<{ data: Capture }>>`SELECT tnm_private.ekyc_capture_start(${userId}::uuid,${verificationId}::uuid,${phase}::text) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification capture is unavailable');
      return row.data;
    });
  }

  async bindTransaction(userId: string, verificationId: string, phase: Phase, transactionId: string) {
    return this.db.run(userId, tx => tx.$queryRaw`SELECT tnm_private.ekyc_bind_transaction(${userId}::uuid,${verificationId}::uuid,${phase}::text,${transactionId}::uuid)`);
  }

  async completeCapture(userId: string, verificationId: string, phase: Phase, transactionId: string) {
    if (![verificationId, transactionId].every(value => isUUID(value))) throw new BadRequestException('Valid verification transaction references required');
    verificationId = verificationId.toLowerCase(); transactionId = transactionId.toLowerCase();
    const capture = await this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: Capture }>>`SELECT tnm_private.ekyc_capture_read(${userId}::uuid,${verificationId}::uuid,${phase}::text,${transactionId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification capture is unavailable');
      return row.data;
    });
    if (phase === 'document') await this.document.verify(transactionId, capture.challengeNonce);
    else {
      await this.db.run(userId, tx => tx.$executeRaw`SELECT tnm_private.ekyc_nfc_face_ready(${userId}::uuid,${verificationId}::uuid)`);
      if (!capture.docTransactionId) throw new ConflictException({ code: 'KYC_DOCUMENT_REQUIRED', message: 'Complete document verification first' });
      const document = await this.nfc.authenticatedDocument(userId, verificationId, capture.docTransactionId);
      await this.face.verify(transactionId, capture.challengeNonce, document.portraitBase64);
    }
    // A reference is bound only after server-side evidence authenticates the challenge.
    await this.bindTransaction(userId, verificationId, phase, transactionId);
    await this.db.run(userId, tx => tx.$queryRaw`SELECT tnm_private.ekyc_capture_complete(${userId}::uuid,${verificationId}::uuid,${phase}::text,${transactionId}::uuid)`);
    return { verificationId, captured: true, completed: true, verified: false };
  }

  async submit(userId: string, verificationId: string, docTransactionId: string, faceTransactionId: string, requestId?: string) {
    if (![verificationId, docTransactionId, faceTransactionId].every(value => isUUID(value))) {
      throw new BadRequestException({ code: 'KYC_TRANSACTION_ID_INVALID', message: 'Valid provider transaction references are required' });
    }
    // UUID spelling must not change encrypted object paths or authenticated AAD.
    verificationId = verificationId.toLowerCase(); docTransactionId = docTransactionId.toLowerCase(); faceTransactionId = faceTransactionId.toLowerCase();
    if (this.config.get('REGULA_EKYC_ENABLE_FINALIZATION') !== 'true') {
      throw new ServiceUnavailableException({ code: 'KYC_FINALIZATION_DISABLED', message: 'Verification finalization is not enabled' });
    }
    const submission = await this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: Submission }>>`SELECT tnm_private.ekyc_submission_begin(${userId}::uuid,${verificationId}::uuid,${docTransactionId}::uuid,${faceTransactionId}::uuid) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Verification submission is unavailable');
      return row.data;
    });
    if (submission.result) return submission.result;
    try {
      await this.evidence.assertReady();
      const document = await this.nfc.authenticatedDocument(userId, verificationId, docTransactionId);
      const face = await this.face.verify(faceTransactionId, submission.challengeNonce, document.portraitBase64);
      const checks = { documentAuthenticity: document.documentChecksPassed === true, nfc: document.nfcAuthenticated === true,
        documentDataConsistency: document.documentDataConsistent === true, liveness: face.livenessPassed === true,
        binding: face.bindingPassed === true, ownership: true, noReplay: true };
      const decision = this.decision.decide(face.similarity, checks, submission.policy);
      const stored = await this.evidence.prepare(userId, verificationId, { ...document, portraitBase64: face.chipPortraitBase64 }, face);
      const evidenceDigest = createHash('sha256').update(JSON.stringify([
        userId, verificationId, submission.challengeNonce, docTransactionId, faceTransactionId,
        document.evidenceSha256, face.evidenceSha256, stored.evidence.map(image => [image.kind, image.sha256]),
      ])).digest('hex');
      const payload = { decision, similarityPercent: face.similarity, policyVersion: submission.policy.version,
        checks, evidenceDigest, ...stored };
      const finalized = await this.db.run(userId, async tx => {
        const [row] = await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>`SELECT tnm_private.ekyc_finalize(${userId}::uuid,${verificationId}::uuid,${submission.leaseToken}::uuid,${JSON.stringify(payload)}::jsonb,${requestId ?? null}::text) AS data`;
        if (!row?.data || !['verified','pending_review','retry_required'].includes(String(row.data.status))) throw new ServiceUnavailableException('Verification outcome could not be confirmed');
        return row.data;
      });
      return finalized;
    } catch (error) {
      try {
        await this.db.run(userId, tx => tx.$executeRaw`SELECT tnm_private.ekyc_submission_release(${userId}::uuid,${verificationId}::uuid,${submission.leaseToken}::uuid)`);
      } catch {
        // Lease expiry permits recovery; never let cleanup hide an unknown finalization outcome.
        this.logger.warn(JSON.stringify({ code: 'KYC_PROCESSING_RELEASE_UNCONFIRMED' }));
      }
      throw error;
    }
  }
}
