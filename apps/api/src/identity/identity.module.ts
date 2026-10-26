import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UsersModule } from '../users/users.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { RegulaTransportService } from './regula-transport.service.js';
import { RegulaDocumentService } from './regula-document.service.js';
import { RegulaFaceService } from './regula-face.service.js';
import { RegulaVerificationService } from './regula-verification.service.js';
import { EkycDbService } from './ekyc-db.service.js';
import { EkycDecisionService } from './ekyc-decision.service.js';
import { EkycEvidenceService } from './ekyc-evidence.service.js';
import { EkycUploadGrantService } from './ekyc-upload-grant.service.js';
import { EkycUploadAuthController } from './ekyc-upload-auth.controller.js';
import { EkycDocumentTransportService } from './ekyc-document-transport.service.js';
import { NfcCryptoService } from './nfc-crypto.service.js';
import { NfcVerificationService } from './nfc-verification.service.js';

@Module({
  imports: [PrismaModule, AuthModule, UsersModule],
  controllers: [IdentityController, EkycUploadAuthController],
  providers: [IdentityService, EkycDbService, EkycDecisionService, EkycEvidenceService, RegulaTransportService,
    RegulaDocumentService, RegulaFaceService, RegulaVerificationService,
    EkycUploadGrantService, EkycDocumentTransportService, NfcCryptoService, NfcVerificationService],
  exports: [IdentityService, EkycEvidenceService],
})
export class IdentityModule {}
