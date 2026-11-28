import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { assertScopedSession } from '../auth/auth-scope.js';
import { databaseErrorCode } from '../common/database-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { UpdateTutorOccupationDto } from './dto/update-tutor-occupation.dto.js';

export const tutorOccupationKinds = ['student', 'university_lecturer', 'school_teacher', 'other'] as const;
export type TutorOccupationKind = (typeof tutorOccupationKinds)[number];

export type TutorOccupation = {
  kind: TutorOccupationKind;
  revision: number;
  source: 'catalog' | 'self_declared';
  schoolId?: string;
  schoolName?: string;
  schoolCatalogRevision?: number;
  schoolType?: 'PUBLIC' | 'PRIVATE';
  major?: string;
  expertise?: string;
  assignedSubjects?: string[];
  occupationName?: string;
  workplaceName?: string;
};

export async function readTutorOccupation(tx: Prisma.TransactionClient, actorId: string, tutorId: string) {
  await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${actorId}, true)`;
  const [row] = await tx.$queryRaw<Array<{ occupation: TutorOccupation | null }>>`
    SELECT tnm_private.tutor_occupation_for_owner(${actorId}::uuid, ${tutorId}::uuid) AS occupation`;
  return row?.occupation ?? null;
}

export async function updateTutorOccupation(tx: Prisma.TransactionClient, actorId: string, tutorId: string,
  input: UpdateTutorOccupationDto) {
  await assertScopedSession(tx, actorId);
  try {
    await tx.$executeRaw`SELECT set_config('tnm.actor_user_id', ${actorId}, true)`;
    await tx.$executeRaw`SELECT tnm_private.tutor_occupation_patch(${actorId}::uuid, ${tutorId}::uuid,
      ${JSON.stringify(input)}::jsonb)`;
    return await readTutorOccupation(tx, actorId, tutorId);
  } catch (error) {
    const code = databaseErrorCode(error);
    if (code === '22023') throw new BadRequestException({
      code: 'INVALID_TUTOR_OCCUPATION', message: 'Occupation fields are invalid for the chosen branch',
    });
    if (code === '42501') throw new ForbiddenException('Tutor profile access denied');
    throw error;
  }
}
