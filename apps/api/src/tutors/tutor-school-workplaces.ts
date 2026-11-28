import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { assertScopedSession } from '../auth/auth-scope.js';
import { databaseErrorCode } from '../common/database-error.js';
import type { Prisma } from '../generated/prisma/client.js';

type TutorSchoolWorkplace = {
  schoolId: string;
  schoolName: string;
  schoolCatalogRevision: number;
  source: 'self_declared';
};

export async function readTutorSchoolWorkplaces(tx: Prisma.TransactionClient, actorId: string, tutorId: string) {
  const [row] = await tx.$queryRaw<Array<{ workplaces: TutorSchoolWorkplace[] }>>`
    SELECT tnm_private.tutor_school_workplaces_for_owner(${actorId}::uuid, ${tutorId}::uuid) AS workplaces`;
  return row?.workplaces ?? [];
}

export async function updateTutorSchoolWorkplaces(tx: Prisma.TransactionClient, actorId: string, tutorId: string,
  schoolIds: string[], occupationSchoolId?: string | null) {
  await assertScopedSession(tx, actorId);
  try {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${actorId}, true)`;
    const [row] = await tx.$queryRaw<Array<{ workplaces: TutorSchoolWorkplace[] }>>`
      SELECT tnm_private.tutor_school_workplaces_patch(${actorId}::uuid, ${tutorId}::uuid,
        ${schoolIds}::uuid[], ${occupationSchoolId ?? null}::uuid) AS workplaces`;
    return row.workplaces;
  } catch (error) {
    const code = databaseErrorCode(error);
    if (code === '22023') throw new BadRequestException({
      code: 'INVALID_TUTOR_SCHOOL_WORKPLACE', message: 'Select active schools for new school workplaces',
    });
    if (code === '42501') throw new ForbiddenException('Tutor profile access denied');
    throw error;
  }
}
