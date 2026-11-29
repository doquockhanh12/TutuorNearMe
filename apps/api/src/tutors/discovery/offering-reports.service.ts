import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthPrincipal } from '../../auth/supabase-auth.guard.js';
import { databaseErrorCode } from '../../common/database-error.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { OfferingReportDto } from './offering-report.dto.js';

export interface OfferingReportReceipt {
  offeringId: string;
  revision: string;
  state: 'queued' | 'hidden';
}

@Injectable()
export class OfferingReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async report(user: AuthPrincipal, tutorId: string, offeringId: string, input: OfferingReportDto): Promise<OfferingReportReceipt> {
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('tnm.actor_user_id',${user.userId},true)`;
        const [row] = await tx.$queryRaw<Array<{ result: OfferingReportReceipt }>>`
          SELECT tnm_private.report_offering_revision(
            ${user.userId}::uuid,${user.sessionId}::uuid,${tutorId}::uuid,${offeringId}::uuid,
            ${input.expectedRevision}::text,${input.operationId}::uuid
          ) AS result`;
        return row.result;
      });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === 'RP001') throw new BadRequestException('Dữ liệu báo cáo không hợp lệ.');
      if (code === 'RP002') throw new ForbiddenException('Tài khoản không được báo cáo lớp gia sư này.');
      if (code === 'RP004') throw new NotFoundException('Không tìm thấy lớp gia sư.');
      if (code === 'RP009') throw new ConflictException('Phiên bản lớp gia sư hoặc mã thao tác không còn hợp lệ.');
      throw error;
    }
  }
}
