import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AdminDataService } from '../admin/admin-data.service.js';
import type { AuthPrincipal } from '../auth/supabase-auth.guard.js';
import { lockActiveActor } from '../common/active-actor.js';
import { databaseErrorCode } from '../common/database-error.js';
import { withMutationReceipt } from '../common/mutation-receipt.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AdminSchoolCatalogQueryDto, ArchiveSchoolCatalogDto, CreateSchoolCatalogDto, EditSchoolCatalogDto } from './admin-school-catalog.dto.js';
import { schoolCatalogProjection, SchoolCatalogService, type SchoolCatalogRow } from './school-catalog.service.js';

@Injectable()
export class AdminSchoolCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admins: AdminDataService,
    private readonly schools: SchoolCatalogService,
  ) {}

  list(actor: AuthPrincipal, query: AdminSchoolCatalogQueryDto) {
    return this.admins.run(actor, tx => this.schools.listForAdmin(tx, query));
  }

  create(actor: AuthPrincipal, input: CreateSchoolCatalogDto) {
    return this.mutate(actor, 'admin.catalog.schools.create', input, async tx => {
      const [school] = await tx.$queryRaw<SchoolCatalogRow[]>`
        SELECT ${schoolCatalogProjection} FROM tnm_private.school_catalog_create(
          ${actor.userId}::uuid, ${input.operationId}::uuid, ${input.reason}::text,
          ${input.schoolCode ?? null}::text, ${input.schoolName}::text, ${input.schoolLevels}::text[],
          ${input.schoolType}::text, ${input.administrativeArea}::text, ${input.sourceRef}::text)`;
      return school;
    });
  }

  update(actor: AuthPrincipal, id: string, input: EditSchoolCatalogDto) {
    const schoolId = id.toLowerCase();
    return this.mutate(actor, 'admin.catalog.schools.update', { ...input, schoolId }, async tx => {
      const [school] = await tx.$queryRaw<SchoolCatalogRow[]>`
        SELECT ${schoolCatalogProjection} FROM tnm_private.school_catalog_update(
          ${actor.userId}::uuid, ${input.operationId}::uuid, ${input.reason}::text, ${schoolId}::uuid,
          ${input.expectedRevision}::int, ${input.schoolCode !== undefined}::boolean, ${input.schoolCode ?? null}::text,
          ${input.schoolName ?? null}::text, ${input.schoolLevels ?? null}::text[], ${input.schoolType ?? null}::text,
          ${input.administrativeArea ?? null}::text, ${input.sourceRef ?? null}::text)`;
      return school;
    });
  }

  archive(actor: AuthPrincipal, id: string, input: ArchiveSchoolCatalogDto) {
    const schoolId = id.toLowerCase();
    const successorId = input.successorId?.toLowerCase();
    return this.mutate(actor, 'admin.catalog.schools.archive', { ...input, schoolId, successorId }, async tx => {
      const [school] = await tx.$queryRaw<SchoolCatalogRow[]>`
        SELECT ${schoolCatalogProjection} FROM tnm_private.school_catalog_archive(
          ${actor.userId}::uuid, ${input.operationId}::uuid, ${input.reason}::text, ${schoolId}::uuid,
          ${input.expectedRevision}::int, ${successorId ?? null}::uuid, ${input.sourceRef ?? null}::text)`;
      return school;
    });
  }

  private async mutate<T, Input extends { operationId: string; reason: string }>(
    actor: AuthPrincipal,
    kind: string,
    input: Input,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    if (actor.role !== 'admin') throw new ForbiddenException('Admin authorization required');
    try {
      return await this.prisma.$transaction(async tx => {
        await lockActiveActor(tx, actor);
        return withMutationReceipt(tx, { userId: actor.userId, kind, input }, async () => {}, () => work(tx));
      }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 10000 });
    } catch (error) {
      const code = databaseErrorCode(error);
      if (code === '22023') throw new BadRequestException('Invalid school catalog operation');
      if (code === '42501') throw new ForbiddenException('Admin authorization required');
      if (code === 'P0002') throw new NotFoundException('School not found');
      if (code === '40001') throw new ConflictException('School catalog revision or status changed');
      throw error;
    }
  }
}
