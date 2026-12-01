import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SecurityScanGateService } from './security-scan-gate.service.js';

@Module({ imports: [PrismaModule], providers: [SecurityScanGateService], exports: [SecurityScanGateService] })
export class SecurityScanModule {}
