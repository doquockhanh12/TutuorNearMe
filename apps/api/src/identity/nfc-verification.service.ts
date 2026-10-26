import { ConflictException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { EkycDbService } from './ekyc-db.service.js';
import { EkycEvidenceService } from './ekyc-evidence.service.js';
import { NfcCryptoService, type ChipChecks } from './nfc-crypto.service.js';
import { CompleteNfcDto } from './nfc-evidence.dto.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { identityName } from './nfc-identity.js';
import { invalidNfc } from './nfc-der.js';
import { RegulaDocumentService } from './regula-document.service.js';

interface NfcRecord {
  challenge: string; challengeNonce: string; expiresAt: string; operationId?: string; inputDigest?: string;
  sealed?: string; sha256?: string; keyVersion?: number; checks?: ChipChecks;
  docTransactionId?: string;
}

@Injectable()
export class NfcVerificationService {
  private readonly logger = new Logger('NfcVerification');
  constructor(private readonly db: EkycDbService, private readonly crypto: NfcCryptoService,
    private readonly evidence: EkycEvidenceService, private readonly document: RegulaDocumentService) {}

  async start(userId: string, verificationId: string) {
    const randomChallenge = randomBytes(8).toString('hex');
    const capture = await this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: NfcRecord }>>`SELECT tnm_private.ekyc_nfc_challenge(${userId}::uuid,${verificationId}::uuid,${randomChallenge}::text) AS data`;
      if (!row?.data) throw new ServiceUnavailableException('Chip capture is unavailable');
      return row.data;
    });
    return { verificationId, challenge: capture.challenge, expiresAt: capture.expiresAt,
      completed: !!capture.operationId, checks: capture.checks,
      aaChallengeInjectionRequired: true, clientStatusIsNotProof: true };
  }

  private record(userId: string, verificationId: string) {
    return this.db.run(userId, async tx => {
      const [row] = await tx.$queryRaw<Array<{ data: NfcRecord }>>`SELECT tnm_private.ekyc_nfc_read(${userId}::uuid,${verificationId}::uuid) AS data`;
      if (!row?.data) invalidNfc('KYC_NFC_EVIDENCE_REQUIRED');
      return row.data;
    });
  }

  async complete(userId: string, input: CompleteNfcDto) {
    input.verificationId = input.verificationId.toLowerCase(); input.operationId = input.operationId.toLowerCase();
    const current = await this.record(userId, input.verificationId);
    const inputDigest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    if (current.operationId) {
      if (current.operationId !== input.operationId || current.inputDigest !== inputDigest) {
        throw new ConflictException({ code: 'KYC_NFC_OPERATION_CONFLICT', message: 'Chip evidence cannot be replaced; restart verification' });
      }
      return this.receipt(input.verificationId, current.checks!);
    }
    let result: Awaited<ReturnType<NfcCryptoService['verify']>>;
    try {
      result = await this.crypto.verify(input, current.challenge);
      if (!current.docTransactionId) invalidNfc('KYC_NFC_OPTICAL_REQUIRED');
      const optical = await this.document.verify(current.docTransactionId, current.challengeNonce);
      this.assertConsistent(optical, result);
    } catch (error) {
      const response = error instanceof HttpException ? error.getResponse() : null;
      const code = response && typeof response === 'object' && 'code' in response && typeof response.code === 'string'
        && /^KYC_[A-Z0-9_]{1,60}$/.test(response.code) ? response.code : 'KYC_NFC_EVIDENCE_UNVERIFIED';
      try {
        await this.db.run(userId, tx => tx.$executeRaw`SELECT tnm_private.ekyc_nfc_rejected(${userId}::uuid,${input.verificationId}::uuid,${code}::text)`);
      } catch { this.logger.warn(JSON.stringify({ code: 'KYC_NFC_AUDIT_UNCONFIRMED' })); }
      throw error;
    }
    const sealed = this.evidence.sealNfc(userId, input.verificationId, input);
    await this.db.run(userId, tx => tx.$executeRaw`SELECT tnm_private.ekyc_nfc_complete(${userId}::uuid,${input.verificationId}::uuid,
      ${input.operationId}::uuid,${inputDigest}::text,${sealed.sealed}::text,${sealed.sha256}::text,${sealed.keyVersion}::integer,
      ${JSON.stringify(result.checks)}::jsonb)`);
    return this.receipt(input.verificationId, result.checks);
  }

  async authenticatedDocument(userId: string, verificationId: string, expectedDocumentId?: string) {
    const record = await this.record(userId, verificationId);
    if (!record.docTransactionId || (expectedDocumentId && record.docTransactionId !== expectedDocumentId)) invalidNfc('KYC_NFC_OPTICAL_REQUIRED');
    const chip = await this.verifiedEvidence(userId, verificationId);
    const document = await this.document.verify(record.docTransactionId, record.challengeNonce);
    this.assertConsistent(document, chip);
    return { ...document, portraitBase64: chip.portraitBase64, nfcAuthenticated: chip.authenticated,
      documentDataConsistent: true, chipChecks: chip.checks,
      evidenceSha256: createHash('sha256').update(document.evidenceSha256).update(chip.evidenceSha256).digest('hex') };
  }

  private receipt(verificationId: string, checks: ChipChecks) {
    return { verificationId, captured: true, completed: true, verified: false, checks,
      antiCloningVerified: checks.aa === 'passed' || checks.ca === 'passed' };
  }

  async verifiedEvidence(userId: string, verificationId: string) {
    const record = await this.record(userId, verificationId);
    if (!record.sealed || !record.sha256 || !record.keyVersion) invalidNfc('KYC_NFC_EVIDENCE_REQUIRED');
    const raw = this.evidence.openNfc(userId, verificationId, { sealed: record.sealed, sha256: record.sha256, keyVersion: record.keyVersion });
    const input = plainToInstance(CompleteNfcDto, raw);
    if (!input || input.verificationId !== verificationId || (await validate(input, { whitelist: true, forbidNonWhitelisted: true })).length) {
      invalidNfc('KYC_NFC_STORAGE_INTEGRITY');
    }
    return this.crypto.verify(input, record.challenge);
  }

  assertConsistent(document: { documentNumber: string; legalName: string; dateOfBirth: string },
    chip: Awaited<ReturnType<NfcCryptoService['verify']>>) {
    const date = document.dateOfBirth.replaceAll('-', '').slice(2);
    if (document.documentNumber !== chip.identity.documentNumber || identityName(document.legalName) !== chip.identity.name
      || date !== chip.identity.birthDateYYMMDD) invalidNfc('KYC_DOCUMENT_CONSISTENCY_EVIDENCE_UNVERIFIED');
  }
}
