/** Server-only contract. Never implement this interface by trusting client JSON or scan images. */
export type EvidenceCheck = 'passed' | 'failed' | 'unverified';

export interface ProviderEvidenceBinding {
  ownerId: string;
  verificationId: string;
  challengeNonce: string;
  expiresAt: Date;
}

/** Produced only after cryptographic/provider authentication; policy validation cannot authenticate it. */
export interface AuthenticatedProviderEvidence extends ProviderEvidenceBinding {
  provider: 'regula';
  providerEventId: string;
  issuedAt: Date;
  evidenceSha256: string;
  checks: {
    vietnameseCccd: EvidenceCheck;
    documentAuthenticity: EvidenceCheck;
    nfcSignatureAndTrustChain: EvidenceCheck;
    faceMatch: EvidenceCheck;
    liveness: EvidenceCheck;
  };
}

export interface ProviderEvidenceVerifier {
  /**
   * Authenticate a server-to-server event or fetch authoritative results with server credentials.
   * Validate signature/issuer/audience, exact binding, freshness, provider ID and digest.
   * Reject missing/unknown checks; never include document numbers, images or biometrics in the output.
   * A TypeScript cast is not authentication. No client endpoint accepts this output.
   */
  verify(rawEvent: Uint8Array, headers: Readonly<Record<string, string>>, expected: ProviderEvidenceBinding): Promise<AuthenticatedProviderEvidence>;
}
