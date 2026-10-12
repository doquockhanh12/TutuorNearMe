import type { Request } from 'express';

export interface ProvisioningPrincipal {
  authUserId: string;
  sessionId: string;
  expiresAt: number;
  authTransport: 'bearer' | 'cookie';
  accessToken: string;
}

export type ProvisioningRequest = Request & {
  provisioningAuth?: ProvisioningPrincipal;
};

export type ProvisioningRole = 'learner' | 'tutor';

export interface ProvisioningResult {
  user: { id: string; role: ProvisioningRole };
  identityVerificationRequired: boolean;
}
